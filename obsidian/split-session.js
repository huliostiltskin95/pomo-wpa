import {formatTime,localDateString,sessionBounds} from '../core/tempo-core.js';
import {measuredFocus} from '../core/tempo-simple.js';
import {unifiedAllocationRow} from './daily-allocations.js';
import {preciseClock} from './plain-syntax.js';

export function intervalRow(start,end,single,nextDay,notes=[]){
 const links=notes.map(n=>'[['+n.path+(n.label&&n.label!==n.path?'|'+n.label:'')+']]');
 return [start+'-'+end,single?'x1':'',nextDay?'+1d':'',...links].filter(Boolean).join(' ');
}

export function splitRows(session,day,clock,scoped,single=false){
 const {start,end}=sessionBounds(session);
 if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clock))throw Error('Indica un orario valido.');
 const cut=new Date(start);
 const [hour,minute]=clock.split(':').map(Number);
 cut.setHours(hour,minute,single?0:start.getSeconds(),start.getMilliseconds());
 if(cut<=start)cut.setDate(cut.getDate()+1);
 if(cut>=end)throw Error('Scegli un orario interno alla fascia.');
 const rows=[[start,cut],[cut,end]].map(([from,to],index)=>{
   const minutes=(to-from)/60000;
   const note=index===0?session.linkedNotes?.[0]:null;
   const nextDay=localDateString(from)!==day;
   if(scoped&&!from.getMilliseconds()&&!to.getMilliseconds()&&preciseClock(from)!==preciseClock(to)){
     return intervalRow(preciseClock(from),preciseClock(to),single,nextDay,note?[note]:[]);
   }
   return unifiedAllocationRow({area:session.area,minutes,start:formatTime(from),dayOffset:nextDay,
     offsetMs:from.getSeconds()*1000+from.getMilliseconds(),note},!scoped);
 });
 return {rows,cut};
}

export function preserveSplitTimer(original,first,second,now=Date.now()){
 const {start,end}=sessionBounds(original);
 const schedule=original.phaseSchedule||{timerStartedAt:start.toISOString(),timerEndsAt:end.toISOString(),
   workMinutes:original.workMinutes,cycleMinutes:original.cycleMinutes,breakEnabled:original.breakEnabled,
   customBreakMinutes:original.customBreakMinutes,registerMinutes:original.registerMinutes,registerPlanned:original.registerPlanned};
 const seconds=original.actualSeconds||0;
 // Only a cumulative counter is available. Attribute it to eligible focus time in order.
 const capacity=measuredFocus({...original,paused:false,finished:false},+start,Math.min(+sessionBounds(first).end,now),Infinity);
 first.actualSeconds=Math.min(seconds,capacity);
 second.actualSeconds=seconds-first.actualSeconds;
 for(const session of [first,second]){
   session.phaseSchedule=schedule;
   session.paused=original.paused;
   session.finished=original.finished;
 }
}

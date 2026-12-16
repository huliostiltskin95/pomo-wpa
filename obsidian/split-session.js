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
 return preserveSplitTimerParts(original,[first,second],now);
}

export function preserveSplitTimerParts(original,parts,now=Date.now()){
 const {start,end}=sessionBounds(original);
 const schedule=original.phaseSchedule||{timerStartedAt:start.toISOString(),timerEndsAt:end.toISOString(),
   workMinutes:original.workMinutes,cycleMinutes:original.cycleMinutes,breakEnabled:original.breakEnabled,
   customBreakMinutes:original.customBreakMinutes,registerMinutes:original.registerMinutes,registerPlanned:original.registerPlanned};
 let remaining=original.actualSeconds||0;
 for(const [i,session] of parts.entries()){
   const bounds=sessionBounds(session);
   const capacity=measuredFocus({...original,paused:false,finished:false},+bounds.start,Math.min(+bounds.end,now),Infinity);
   session.actualSeconds=i===parts.length-1?remaining:Math.min(remaining,capacity);
   remaining-=session.actualSeconds;
   session.phaseSchedule=session.continuous&&!session.cycleAttributions?undefined:schedule;
   session.observedCycles=Object.fromEntries(Object.entries(original.observedCycles||{}).filter(([end])=>Number(end)>+bounds.start&&Number(end)<=+bounds.end));
   session.paused=original.paused;
   session.finished=original.finished;
   if(original.actualSource!==undefined&&session.actualSeconds>0)session.actualSource=original.actualSource;
 }
 // noteWork is measured credit, not a fresh estimate. Retain the total for
 // every estimate ID; divide it only across the portions with measured work.
 if(original.noteWork){
  const measured=parts.filter(s=>s.actualSeconds>0);
  const recipients=measured.length?measured:parts.slice(0,1);
  const total=recipients.reduce((n,s)=>n+s.actualSeconds,0);
  for(const s of parts)s.noteWork={};
  for(const [key,seconds] of Object.entries(original.noteWork)){
   let left=seconds;
   for(const [i,s] of recipients.entries()){
    const credit=i===recipients.length-1?left:total>0?seconds*s.actualSeconds/total:0;
    s.noteWork[key]=credit;left-=credit;
   }
  }
 }
}

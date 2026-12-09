import {decorateRow} from './shared-sessions.js';
// @ts-check
import {formatTime,localDateString,sessionBounds} from '../core/tempo-core.js';
import {matchBudgetHeading} from './area-register.js';
import {unifiedAllocationRow} from './daily-allocations.js';
import {parseDailySource} from './daily-plan.js';
import {intervalRow} from './split-session.js';
import {preciseClock} from './plain-syntax.js';
import {canonicalSessionLine} from './canonical-session.js';

export function reorderTimes(sessions,selected,target,now=Date.now()){
 const ordered=sessions.map(s=>({s,...sessionBounds(s)})).sort((a,b)=>a.start-b.start);
 const chosen=ordered.filter(x=>selected.has(x.s.id)),position=ordered.findIndex(x=>x.s.id===target);
 if(chosen.length!==selected.size||!chosen.length||position<0)throw Error('La selezione è cambiata.');
 if(selected.has(target))return new Map();
 const rest=ordered.filter(x=>!selected.has(x.s.id));
 const dest=rest.findIndex(x=>x.s.id===target)+(position>ordered.indexOf(chosen[0])?1:0);
 const next=[...rest.slice(0,dest),...chosen,...rest.slice(dest)];
 const changes=new Map();
 let start=+ordered[0].start;
 for(const [i,item] of next.entries()){
  const original=ordered[i],end=start+(item.end-item.start);
  if(+item.start!==start){
   if(start<=now||item.s.finished||item.s.actualSeconds>0||+item.start<=now||item.s.registerMinutes||item.s.locked)throw Error('Una sessione già svolta o in corso occupa la fascia.');
   changes.set(item.s.id,start);
  }
  const following=ordered[i+1];
  if(!following||+following.start>+original.end){
   if(end!==+original.end)throw Error('Le durate non entrano nella fascia senza spostare un intervallo libero.');
   start=following&&+following.start;
  }else start=end;
 }
 return changes;
}
// Project pre-register daily rows onto the same task and agenda views.
export function legacyRecords(binding,areas,sessions){
 const requests=parseDailySource(binding.source,areas);
 const tomorrow=new Date(binding.date+'T12:00');tomorrow.setDate(tomorrow.getDate()+1);
 return requests.map(request=>{
  const date=request.dayOffset?localDateString(tomorrow):binding.date;
  const s=sessions.find(s=>!s.dailyRetired&&!s.manualSuperseded&&s.date===date&&s.area===request.area&&s.start===request.start);
  if(!s)throw Error('La sessione precedente è cambiata. Riapri la daily.');
  return {...request,date,registerDay:binding.date,sessionId:s.id,registerBlock:s.noteBlockId,planned:true,legacy:true};
 });
}
export function legacyRow(area,minutes,start,dayOffset,links,cycle,focus,pause){
 const wiki=links.map(n=>'[['+n.path+(n.label&&n.label!==n.path?'|'+n.label:'')+']]').join(' ');
 return [area,'@'+minutes+'m','+'+start,cycle?'-'+cycle+'m':focus?'~'+focus+'m':'',
  pause!=null?'!'+pause+'m':'',wiki,dayOffset?'+1d':''].filter(Boolean).join(' ');
}
export function rewriteTimes(binding,history,sessions,changes,now=Date.now()){
 const records=new Map(history.map(r=>[r.sessionId,r]));
 const byId=new Map(sessions.map(s=>[s.id,s])),rows=new Set();
 for(const [id,instant] of changes){
  const s=byId.get(id),r=records.get(id);
  if(!s||!r?.planned||r.locked||!Number.isInteger(r.sourceRow)||s.finished||s.actualSeconds>0||+sessionBounds(s).start<=now||instant<=now)throw Error('Puoi spostare soltanto sessioni future della stessa daily.');
  rows.add(r.sourceRow);
 }
 const lines=binding.source.split(/\r?\n/);
 for(const index of [...rows].sort((a,b)=>b-a)){
  const group=history.filter(r=>r.sourceRow===index);
  if(group.some(r=>r.sessionNumber))throw Error('La riga usa sottorighe numerate. Modifica gli orari delle sottorighe nella daily.');
  const scope=lines.slice(0,index).reverse().map(l=>matchBudgetHeading(l,sessions.map(s=>({name:s.area})))).find(Boolean);
  lines[index]=group.map(r=>{
   const s=byId.get(r.sessionId);
   if(r.canonical&&r.planned){
    const from=s?new Date(changes.get(s.id)??+sessionBounds(s).start):null;
    return canonicalSessionLine(r,s,binding.date,from);
   }
   if(!s||!r.planned)throw Error('La riga contiene anche assegnazioni senza orario.');
   const bounds=sessionBounds(s),start=new Date(changes.get(s.id)??+bounds.start),end=new Date(+start+(+bounds.end-+bounds.start));
   const day=localDateString(start),tomorrow=new Date(binding.date+'T12:00');tomorrow.setDate(tomorrow.getDate()+1);
   if(day!==binding.date&&day!==localDateString(tomorrow))throw Error('L’orario non appartiene alla giornata.');
   if(r.legacy)return legacyRow(s.area,r.minutes,formatTime(start),day!==binding.date,r.linkedNotes,r.cycleMinutes,r.focusMinutes,r.customBreakMinutes);
   if(!Number.isInteger(r.minutes)){
    if(scope?.name!==r.area||s.cycleMinutes!==r.minutes||start.getMilliseconds())throw Error('La fascia al secondo richiede una sezione di area.');
    return decorateRow(intervalRow(preciseClock(start),preciseClock(end),true,day!==binding.date,r.linkedNotes)+' <!-- tempvs-allocation:slot-'+s.id+' -->',r);
   }
   const row=unifiedAllocationRow({id:'slot-'+s.id,area:r.area,minutes:r.minutes,start:formatTime(start),dayOffset:day!==binding.date,
    offsetMs:start.getSeconds()*1000+start.getMilliseconds(),cycleMinutes:s.cycleMinutes,
    focusMinutes:s.cycleMinutes?undefined:s.workMinutes,customBreakMinutes:s.customBreakMinutes,note:r.linkedNotes?.[0]});
   if(r.linkedNotes?.length>1)throw Error('La riga contiene più risorse. Modifica l’orario nella daily.');
   return decorateRow(row,r);
  }).join('\n');
 }
 return lines.join('\n');
}

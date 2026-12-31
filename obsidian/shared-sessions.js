import {resourceSequenceTotals} from './resource-sequence.js';
import {encodeResourceOrder,decodeResourceOrder} from './resource-task-order.js';
import {resourceCredits} from './resource-credits.js';
import {headingTiming,decodeCycles,encodeCycles,cycleShares,cycleFileCredits,validateCycles} from './cycle-attribution.js';
// The daily keeps the source links, their order and the explicit seconds.
// Computed shares are derived from that snapshot, including after a restart.
import {taskTarget,taskGrossMinutes,taskSlotMinutes} from './task-syntax.js';

const marker=/\s+<!-- tempvs-tasks:([\s\S]*?) -->/;
const identity=/\s+<!-- tempvs-allocation:[\w-]+ -->\s*$/;
import {runMarker} from './native-routine.js';
export const bareSessionRow=line=>line.replace(runMarker,'').replace(marker,'');
export const primaryNote=row=>taskTarget(row.linkedNotes?.[0])&&row.members!==undefined?null:row.linkedNotes?.[0];
export function membersOf(row){
 if(row.members!==undefined)return row.members;
 const note=row.linkedNotes?.[0];
 return taskTarget(note)?[{...note,seconds:null}]:[];
}
// The standard TEMPVS estimate is a work duration inside a composite session.
export function taskUnitSeconds(task){
 if(task.unestimated)return null;
 const n=task.seconds??taskSlotMinutes(task,0)*60;
 return Number.isSafeInteger(n)&&n>0?n:null;
}
export function taskWorkSeconds(task){
 if(task.unestimated)return null;
 const n=task.seconds==null?taskGrossMinutes(task)*60:task.count*task.seconds;
 return Number.isSafeInteger(n)&&n>0?n:null;
}
// Sequence structure and pause policy are independent. Empty/mixed selections
// never imply an exemption; a user override is scoped to the individual row.
export function pausePolicy(row){
 if(row.pauseMode==='off')return false;
 if(row.pauseMode==='on')return true;
 const members=membersOf(row);
 return members.length&&members.every(m=>m.noBreak===true)?false:undefined;
}
export function sequenceCapacity(row,gross,defaults={workMinutes:25,breakEnabled:true}){
 if(!row.continuous)return gross;
 const policy=pausePolicy(row);
 if(policy===false)return gross;
 if(row.customBreakMinutes!=null&&(policy!==true||row.customBreakMinutes>0))return Math.max(0,gross-Math.round(row.customBreakMinutes*60));
 if(row.singleCycle||row.canonical&&!row.cycleMinutes)return Math.round(gross*5/6);
 const cycle=row.cycleMinutes;
 if(cycle!=null){
  const period=Math.round(cycle*60),focus=Math.round(period*5/6);
  return Math.floor(gross/period)*focus+Math.min(gross%period,focus);
 }
 if(policy!==true&&defaults.breakEnabled===false)return gross;
 const focus=Math.round((row.focusMinutes??defaults.workMinutes??25)*60),period=Math.round(focus*6/5);
 return Math.floor(gross/period)*focus+Math.min(gross%period,focus);
}
// A resource routine is an ordered estimate snapshot, not a division of
// the enclosing reservation. Its full estimates can exceed that reservation.
export function isResourceRoutine(row){
 return Boolean(row?.continuous&&row.linkedNotes?.length===1&&!taskTarget(row.linkedNotes[0])&&
  row.members?.length&&row.members.every(m=>m.noBreak===true)&&row.pauseMode!=='on');
}
export function reservationShares(row,gross){
 if(!isResourceRoutine(row))return splitCredit(gross,membersOf(row));
 if(!Number.isSafeInteger(gross)||gross<0)throw Error('Durata della routine non valida.');
 const seen=new Set();let seconds=0;
 const shares=row.members.map(m=>{
  if(seen.has(m.path)||!Number.isSafeInteger(m.seconds)||m.seconds<=0)throw Error('Stima o identità della routine non valida.');
  seen.add(m.path);seconds+=m.seconds;
  if(!Number.isSafeInteger(seconds))throw Error('Stima complessiva non valida.');
  return {...m,share:m.seconds};
 });
 return {shares,residual:Math.max(0,gross-seconds),capacity:Math.max(0,gross-seconds),overrun:Math.max(0,seconds-gross)};
}
export function validateSequence(row,gross,defaults){
 if(row.cycleAttributions!==undefined)validateCycles(row.cycleAttributions,gross);
 if(row.actualWorkSeconds!==undefined){const {shares,residual}=recordedShares(row,gross);return {shares,residual,capacity:residual};}
 return reservationShares(row,row.completed?gross:sequenceCapacity(row,gross,defaults));
}
export function splitCredit(gross,members){
 if(!Number.isSafeInteger(gross)||gross<0)throw Error('Durata della sessione non valida.');
 let explicit=0,automatic=0;
 const seen=new Set();
 for(const m of members){
  if(seen.has(m.path))throw Error('Task già associata a questa sessione.');
  seen.add(m.path);
  if(m.seconds==null)automatic++;
  else if(Number.isSafeInteger(m.seconds)&&m.seconds>=0)explicit+=m.seconds;
  else throw Error('Usa una durata individuale in secondi interi.');
 }
 const free=gross-explicit;
 if(free<0)throw Error('Capacità insufficiente. Mancano '+(-free)+' s. Scegli una sessione compatibile più capiente o aggiungine una.');
 let extra=automatic?free%automatic:0;
 const perTask=automatic?Math.floor(free/automatic):0;
 const shares=members.map(m=>{
  if(m.seconds!=null)return {...m,share:m.seconds};
  const share=perTask+Number(extra>0);
  if(extra>0)extra--;
  return {...m,share};
 });
 return {shares,residual:automatic?0:free,capacity:free};
}
export function fileCredits(row,gross,resolve){
 if(row.nativeRoutine){
  if(!row.completed)return [];
  const path=row.nativeRoutine.path;
  const seconds=Math.round(row.nativeRoutine.results.reduce((n,r)=>n+r.ms,0)/1000);
  return seconds?[{path,seconds}]:[];
 }
 if(row.resourceSequence)return resourceSequenceTotals(row.resourceSequence).resources.filter(r=>r.seconds>0).map(r=>({path:r.note.path,seconds:r.seconds}));
 if(row.cycleAttributions!==undefined)return row.completed?cycleFileCredits(row,row.completedSeconds??gross):[];
 if(!row.members?.length&&!row.continuous&&row.actualWorkSeconds===undefined&&!(row.linkedNotes||[]).some(taskTarget))return resourceCredits(row.linkedNotes,gross,resolve);
 if(row.members===undefined)return [{path:row.linkedNotes?.[0]?.path,seconds:gross}];
 if(isResourceRoutine(row)&&!row.completed)return [];
 const {shares,residual}=(row.continuous||row.actualWorkSeconds!==undefined)&&row.completed?recordedShares(row,row.completedSeconds??gross):splitCredit(gross,row.members);
 return [...shares.map(m=>({path:m.path.split('#')[0],seconds:m.share})),{path:primaryNote(row)?.path,seconds:residual}];
}
export function readMembers(line){
 const match=marker.exec(line);
 if(!match)return {};
 const members=[];let rest=match[1].trim();
 const locked=rest==='!'||rest.startsWith('! ');
 if(locked)rest=rest.slice(1).trim();
 const continuous=rest==='seq'||rest.startsWith('seq ');
 if(continuous)rest=rest.slice(3).trim();
 const pause=/^pause=(on|off)(?:\s|$)/.exec(rest);
 if(pause)rest=rest.slice(pause[0].length).trim();
 const work=/^work=(\d+)s(?:\s|$)/.exec(rest);
 if(work)rest=rest.slice(work[0].length).trim();
 const cycleToken=/^cycles=(\S+)(?:\s|$)/.exec(rest);
 const cycleAttributions=cycleToken?decodeCycles(cycleToken[1]):undefined;
 if(cycleToken)rest=rest.slice(cycleToken[0].length).trim();
 const orderToken=/^order=(\S+)(?:\s|$)/.exec(rest);
 const resourceOrder=orderToken?decodeResourceOrder(orderToken[1]):undefined;
 if(orderToken)rest=rest.slice(orderToken[0].length).trim();
 while(rest){
  const item=/^\[\[([^\[\]|\n]+#\^[\w-]+)\|([^\[\]|\n]+)\]\](?:=(\d+)s(~)?)?(?:\/(\d+)s)?(!)?(?=\s|$)/.exec(rest);
  if(!item)throw Error('Riferimento a task non valido nella daily.');
  members.push({path:item[1],label:item[2],seconds:item[3]===undefined?null:Number(item[3]),...(item[4]?{portion:true}:{}),...(item[5]!==undefined?{actualSeconds:Number(item[5])}:{}),...(item[6]?{noBreak:true}:{})});
  rest=rest.slice(item[0].length).trim();
 }
 if(continuous&&members.some(m=>m.seconds==null)||!continuous&&!work&&members.some(m=>m.actualSeconds!==undefined))throw Error('Metadati della sequenza non validi.');
 if(work&&!Number.isSafeInteger(Number(work[1])))throw Error('Consuntivo di lavoro non valido.');
 return {members,locked,...(continuous?{continuous:true}:{}),...(pause?{pauseMode:pause[1]}:{}),...(work?{actualWorkSeconds:Number(work[1])}:{}),...(cycleAttributions!==undefined?{cycleAttributions}:{}),...(resourceOrder!==undefined?{resourceOrder}:{})};
}
export function withMembers(line,id,members,locked=false,continuous=false,pauseMode,actualWorkSeconds,cycleAttributions,resourceOrder){
 // The visible suffix owns the policy; do not duplicate it in hidden metadata.
 if(/^\s*\+(?:\d{2}:\d{2})?\s+\S+!(?=\s|$)/.test(bareSessionRow(line)))pauseMode=undefined;
 const links=members.map(m=>{
  if(/[\[\]|\r\n]/.test(m.path))throw Error('Percorso della task non rappresentabile in un wikilink.');
  return '[['+m.path+'|'+m.label.replace(/[\[\]|\r\n]/g,' ').replace(/-->/g,'→')+']]'+(m.seconds==null?'':'='+m.seconds+'s'+(m.portion?'~':''))+((continuous||actualWorkSeconds!==undefined)&&m.actualSeconds!==undefined?'/'+m.actualSeconds+'s':'')+(m.noBreak?'!':'');
 });
 return bareSessionRow(line).replace(identity,'')+' <!-- tempvs-tasks:'+['',...(locked?['!']:[]),...(continuous?['seq']:[]),...(pauseMode?['pause='+pauseMode]:[]),...(actualWorkSeconds!==undefined?['work='+actualWorkSeconds+'s']:[]),...(cycleAttributions!==undefined?['cycles='+encodeCycles(cycleAttributions)]:[]),...(resourceOrder?.length?['order='+encodeResourceOrder(resourceOrder)]:[]),...links].join(' ')+' --> <!-- tempvs-allocation:slot-'+id+' -->';
}
export function decorateRow(line,row){
 return row.members===undefined?line:withMembers(line,row.sessionId||row.id,row.members,row.locked,row.continuous,row.pauseMode,row.actualWorkSeconds,row.cycleAttributions,row.resourceOrder);
}
export function distributeParts(row,lengths){
 const {shares}=splitCredit(lengths.reduce((a,b)=>a+b,0),membersOf(row));
 // Partition integer seconds cumulatively, keeping exactly the same per-task totals.
 let consumed=0;
 return lengths.map(length=>{
  const from=consumed;consumed+=length;
  let cursor=0;
  return shares.flatMap(({share,...m})=>{
   const begin=cursor;cursor+=share;
   const overlap=Math.min(consumed,cursor)-Math.max(from,begin);
   return overlap>0?[{...m,seconds:overlap,portion:true}]:[];
  });
 });
}

// Scale the established planned shares to a recorded gross duration, including
// unassigned residual, without exceeding it or inventing credited seconds.
// Individual statistics must not credit ordinary heading observations.
export function individualTaskShares(row,gross){
 if(row.resourceSequence)return resourceSequenceTotals(row.resourceSequence).individual.filter(t=>t.seconds>0).map(t=>({path:t.path,label:t.path,share:t.seconds}));
 const result=row.completed?recordedShares(row,gross):reservationShares(row,gross);
 const timing=headingTiming(row.cycleAttributions);
 if(!timing)return result.shares;
 const legacyRoutine=isResourceRoutine(row);
 return result.shares.filter(m=>{
  const segments=timing.segments.filter(s=>s.path===m.path);
  return segments.length>0&&segments.every(s=>
   s.mode==='routine'||s.mode===undefined&&legacyRoutine);
 });
}

export function recordedShares(row,gross){
 const planned=Math.round(row.minutes*60),members=membersOf(row);
 if(!Number.isSafeInteger(gross)||gross<0||gross>planned&&!headingTiming(row.cycleAttributions))throw Error('Consuntivo non valido.');
 if(row.cycleAttributions!==undefined)return cycleShares(row,gross);
 if(row.continuous||row.actualWorkSeconds!==undefined){
  let residual=row.actualWorkSeconds??gross;
  if(!Number.isSafeInteger(residual)||residual<0||residual>gross)throw Error('Consuntivo di lavoro superiore alla durata registrata.');
  const shares=members.map(m=>{
   const share=m.actualSeconds??0;
   if(!Number.isSafeInteger(share)||share<0||share>residual)throw Error('Consuntivo delle task superiore al lavoro registrato.');
   residual-=share;return {...m,share};
  });
  return {shares,residual};
 }
 const {shares,residual}=splitCredit(planned,members);
 let cumulative=0,credited=0;
 const actual=shares.map(m=>{
  cumulative+=m.share;
  const next=planned?Math.round(gross*cumulative/planned):0;
  const share=next-credited;credited=next;return {...m,share};
 });
 return {shares:actual,residual:gross-credited};
}

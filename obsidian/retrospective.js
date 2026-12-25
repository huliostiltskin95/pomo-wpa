import {readResourceSequenceRow,resourceSequenceRow} from './resource-sequence-syntax.js';
import {completeResource,activeResource,resourceSequenceTotals} from './resource-sequence.js';
import {resourceCredits} from './resource-credits.js';
import {finalizeCycles,headingTiming} from './cycle-attribution.js';
import {withMembers,recordedShares,fileCredits} from './shared-sessions.js';
import {sequenceSnapshot} from './task-sequence.js';
import {noteLinks} from './notes-integration.js';
import {canonicalDuration,formatCanonicalRow,isCanonicalDaily} from './canonical-daily.js';
import {localDateString,sessionBounds,formatTime} from '../core/tempo-core.js';

const metadata=/\s+<!-- tempvs-(?:start|allocation|tasks|run):[^]*? -->/g;
export function completionSuffix(text){
 const m=/\s+done(?:=(\d+)s)?(?=\s|$)(.*)$/i.exec(text);
 if(!m)return null;
 const links=m[2].trim();
 if(links&&!/^(?:\[\[[^\[\]\n]+\]\](?:\s+|$))+$/.test(links))throw Error('Dopo done inserisci soltanto wikilink.');
 const seconds=m[1]===undefined?null:Number(m[1]);
 if(seconds!==null&&!Number.isSafeInteger(seconds))throw Error('Durata consuntiva non valida.');
 return {base:text.slice(0,m.index).trim(),linkedNotes:noteLinks(links),seconds};
}
export function completionOfLine(line){
 if(!/^\s*[+-]/.test(line))return null;
 const sequence=/^\s*\+/.test(line)?readResourceSequenceRow(line):null;
 return completionSuffix((sequence?.planning??line).replace(metadata,'').trim());
}
export function completedSlot(slot,completion){
 if(!slot.start)throw Error('Una sessione conclusa richiede un orario.');
 const gross=Math.round(slot.minutes*60),seconds=completion.seconds??gross;
 if(slot.resourceSequence&&resourceSequenceTotals(slot.resourceSequence).work>seconds)throw Error('Crediti superiori al consuntivo globale.');
 if(seconds<0||seconds>gross&&!headingTiming(slot.cycleAttributions))throw Error('Il consuntivo non può superare la durata della sessione.');
 return {...slot,planned:false,completed:true,completedSeconds:seconds,linkedNotes:completion.linkedNotes.length?completion.linkedNotes:slot.linkedNotes||[]};
}
export function decorateCompletion(line,row){
 if(!row.completed)return line;
 const marker=line.indexOf(' <!--');
 const base=marker<0?line:line.slice(0,marker),suffix=marker<0?'':line.slice(marker);
 const done=row.completedSeconds==null||row.completedSeconds===Math.round(row.minutes*60)?'done':'done='+row.completedSeconds+'s';
 const links=(row.linkedNotes||[]).map(n=>' [['+n.path+(n.label&&n.label!==n.path?'|'+n.label:'')+']]').join('');
 return base+' '+done+links+suffix;
}
function clockOf(session,date){
 if(!session)return {start:null};
 const start=sessionBounds(session).start;
 return {start:formatTime(start),dayOffset:localDateString(start)!==date,
  offsetMs:start.getSeconds()*1000+start.getMilliseconds()};
}
function compactLine(r,clock,count=1){
 if(clock.offsetMs)throw Error('Per orari al secondo usa la sintassi canonica.');
 const at=clock.start&&(clock.dayOffset?String(Number(clock.start.slice(0,2))+24)+clock.start.slice(2):clock.start);
 return '- '+canonicalDuration(r.minutes)+(count===1?'':' = '+count)+(at?' +'+at:'')+' @'+r.area;
}
function individual(r,s,date,canonical,seconds,dailyAuthority=false){
 const clock=clockOf(s,date);
 if(r.resourceSequence){
  let sequence=s?.resourceSequence??r.resourceSequence;
  const completed=seconds!==undefined||r.completed;
  if(completed&&activeResource(sequence))sequence=completeResource(sequence,{manual:true});
  const base=formatCanonicalRow({minutes:r.minutes,cycleMinutes:r.minutes,visibleNoBreak:r.visibleNoBreak,...clock,id:'slot-'+r.sessionId});
  return resourceSequenceRow(base,sequence,{completed,completedSeconds:seconds??r.completedSeconds??null});
 }
 const plain=canonical&&dailyAuthority&&!r.locked&&r.members===undefined&&!r.continuous&&r.actualWorkSeconds===undefined&&r.cycleAttributions===undefined;
 const line=canonical?formatCanonicalRow({minutes:r.minutes,cycleMinutes:r.minutes,visibleNoBreak:r.visibleNoBreak,linkedNotes:seconds===undefined&&!r.completed?r.linkedNotes:[],...clock,id:plain?undefined:'slot-'+r.sessionId},{candidate:plain}):
  compactLine(r,clock)+' <!-- tempvs-allocation:slot-'+r.sessionId+' -->';
 const decorated=decorateCompletion(line,{...r,completed:seconds!==undefined||r.completed,completedSeconds:seconds??r.completedSeconds});
 if(s?.headingTimer&&seconds!==undefined){
  const timer=s.headingTimer;
  const {cycles,work}=finalizeCycles(r,s,seconds);
  if(!cycles.length)cycles.push({end:timer.doneAt,work:0,tasks:[],note:null});
  const segments=[...(timer.history||[])];
  if(timer.current)segments.push({...timer.current,elapsed:timer.elapsed,actual:timer.actual});
  cycles[0].headingTiming={wallMs:timer.doneAt-+sessionBounds(s).start,suspendedMs:timer.suspendedMs,waitingMs:timer.waitingMs,
   breakMs:timer.breakMs,budget:timer.budget,segments:segments.map(({label,path,seconds,elapsed,actual,mode})=>({label,path,seconds,elapsed,actual,mode}))};
  return withMembers(decorated,r.sessionId,r.members||[],r.locked,r.continuous,r.pauseMode,work,cycles,r.resourceOrder);
 }
 if(r.cycleAttributions!==undefined){const result=seconds===undefined?{cycles:r.cycleAttributions,work:r.actualWorkSeconds}:finalizeCycles(r,s,seconds);return withMembers(decorated,r.sessionId,r.members||[],r.locked,r.continuous,r.pauseMode,result.work,result.cycles);}
 const work=r.actualWorkSeconds??(r.continuous&&seconds!==undefined?Math.min(seconds,Math.max(0,Math.floor(s?.actualSeconds||0))):undefined);
 const members=r.actualWorkSeconds===undefined&&r.continuous&&seconds!==undefined?sequenceSnapshot(s,r.members||[],work):r.members;
 return members===undefined&&!r.locked?decorated:withMembers(decorated,r.sessionId,members||[],r.locked,r.continuous,r.pauseMode,work);
}
export function expandCompletedRows(binding,records,sessions,completed,{dailyAuthority=false}={}){
 const lines=binding.source.split(/\r?\n/),byId=new Map(sessions.map(s=>[s.id,s])),groups=new Map();
 const canonical=isCanonicalDaily(binding.source);
 for(const r of records){if(!groups.has(r.sourceRow))groups.set(r.sourceRow,[]);groups.get(r.sourceRow).push(r);}
 for(const [index,group] of [...groups].sort((a,b)=>b[0]-a[0])){
  if(!group.some(r=>completed.has(r.sessionId)))continue;
  if(!Number.isInteger(index)||group.some(r=>r.conflict||r.sessionNumber))throw Error('Riga non compatibile con l’espansione automatica.');
  const core=lines[index].replace(metadata,'').trim();
  const compact=/^-\s*[\d.,]+[hm](?:\s*=\s*\d+)?(?:\s+\+\d{2}:\d{2})*\s+@[^@\[\]+]+$/i.test(core);
  // Timers started from the panel in an empty daily use the pre-canonical
  // explicit @duration row, including exact start seconds and custom pause.
  // Keep the entire original row and its options instead of lossy conversion.
  if(!canonical&&!compact&&group.length===1&&/^-\s*@\d/.test(core)){
   const r=group[0],seconds=completed.get(r.sessionId);
   if(seconds===undefined)continue;
   const line=lines[index].replace(/\s+<!-- tempvs-allocation:[\w-]+ -->\s*$/,'');
   const decorated=decorateCompletion(line+' <!-- tempvs-allocation:slot-'+r.sessionId+' -->',{...r,completed:true,completedSeconds:seconds});
   const s=byId.get(r.sessionId),work=r.actualWorkSeconds??Math.min(seconds,Math.max(0,Math.floor(s?.actualSeconds||0)));
   if(r.cycleAttributions!==undefined){const result=finalizeCycles(r,s,seconds);lines.splice(index,1,withMembers(decorated,r.sessionId,r.members||[],r.locked,r.continuous,r.pauseMode,result.work,result.cycles));continue;}
   lines.splice(index,1,r.actualWorkSeconds!==undefined?withMembers(decorated,r.sessionId,r.members||[],r.locked,r.continuous,r.pauseMode,work):r.continuous?withMembers(decorated,r.sessionId,sequenceSnapshot(s,r.members||[],work),r.locked,true,r.pauseMode,work):r.members!==undefined?withMembers(decorated,r.sessionId,r.members,r.locked,false,r.pauseMode):decorated);continue;
  }
  if(!compact&&(!canonical||!core.startsWith('+')))throw Error('Per la registrazione automatica usa la sintassi canonica, compatta o il timer avviato dal pannello.');
  const output=[];
  for(let i=0;i<group.length;){
   const r=group[i],s=byId.get(r.sessionId);
   if(completed.has(r.sessionId)||r.completed||r.locked||r.members!==undefined){output.push(individual(r,s,binding.date,canonical,completed.get(r.sessionId),dailyAuthority));i++;continue;}
   let j=i+1;
   while(j<group.length){
    const p=group[j-1],n=group[j],a=byId.get(p.sessionId),b=byId.get(n.sessionId);
    if(completed.has(n.sessionId)||n.completed||n.members!==undefined||n.locked||Boolean(n.visibleNoBreak)!==Boolean(r.visibleNoBreak)||n.linkedNotes?.length||r.linkedNotes?.length||n.minutes>r.minutes||p.minutes!==r.minutes||Boolean(a)!==Boolean(b)||a&&+sessionBounds(a).end!==+sessionBounds(b).start)break;
    j++;
   }
   const rest=group.slice(i,j),clock=clockOf(s,binding.date);
   if(rest.length===1)output.push(individual(r,s,binding.date,canonical,undefined,dailyAuthority));
   else if(canonical)output.push(formatCanonicalRow({minutes:rest.reduce((n,x)=>n+x.minutes,0),cycleMinutes:r.minutes,visibleNoBreak:r.visibleNoBreak,...clock}));
   else if(!clock.offsetMs&&rest.every(x=>x.minutes===r.minutes))output.push(compactLine(r,clock,rest.length));
   else for(const item of rest)output.push(individual(item,byId.get(item.sessionId),binding.date,canonical,undefined,dailyAuthority));
   i=j;
  }
  lines.splice(index,1,...output);
 }
 return lines.join('\n');
}
// Only explicit completed daily rows contribute to this derived ledger.
export function retrospectiveTotals(state,bindingPath,resolve,{includeHeadingTimers=true}={}){
 const totals=new Map();
 for(const r of state.history){
  if(!r.completed||!r.registerBlock||!bindingPath(r.registerBlock))continue;
  if(!includeHeadingTimers&&headingTiming(r.cycleAttributions))continue;
  const source=bindingPath(r.registerBlock),gross=r.completedSeconds??Math.round(r.minutes*60);
  if(r.resourceSequence||r.cycleAttributions!==undefined){for(const c of fileCredits(r,gross)){if(!c.path||!c.seconds)continue;const target=c.path.split('#')[0],key=resolve(target,source)||target.replace(/\.md$/i,'')+'.md';const a=totals.get(key)||new Map();a.set(r.area,(a.get(r.area)||0)+c.seconds);totals.set(key,a);}continue;}
  // Unresolved destinations still occupy their share; never credit it to another note.
  if(r.members!==undefined&&(r.members.length||r.continuous||r.actualWorkSeconds!==undefined)){
   const {shares,residual}=recordedShares(r,gross);
   const add=(path,seconds)=>{if(!path||!seconds)return;const target=path.split('#')[0],key=resolve(target,source)||target.replace(/\.md$/i,'')+'.md';
    const a=totals.get(key)||new Map();a.set(r.area,(a.get(r.area)||0)+seconds);totals.set(key,a);};
   for(const m of shares)add(m.path,m.share);
   const notes=r.linkedNotes||[];if(notes.length===1)add(notes[0].path,residual);
   continue;
  }
  for(const c of resourceCredits(r.linkedNotes,gross,path=>resolve(path,source))){
   const key=c.path.split('#')[0],a=totals.get(key)||new Map();a.set(r.area,(a.get(r.area)||0)+c.seconds);totals.set(key,a);
  }
 }
 return totals;
}

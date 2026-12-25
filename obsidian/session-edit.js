import {formatTime,localDateString,sessionBounds} from '../core/tempo-core.js';
import {taskTarget} from './task-syntax.js';
import {withMembers,membersOf,splitCredit,distributeParts,taskWorkSeconds,validateSequence} from './shared-sessions.js';
import {unifiedAllocationRow} from './daily-allocations.js';
import {isRegister,prepareDailyPlan,replayKey} from './daily-plan.js';
import {legacyRecords} from './session-order.js';
import {canonicalSessionLine} from './canonical-session.js';
import {elasticChanges} from './elastic-timer.js';

export function dayRecords(plugin,id){
 const binding=plugin.daily.bindings[id];
 if(!binding)return [];
 return isRegister(binding.source,plugin.config.areas)?plugin.state.history.filter(r=>r.registerBlock===id):
  legacyRecords(binding,plugin.config.areas,plugin.state.sessions.filter(s=>s.noteBlockId===id));
}
export function editable(row,session,now=Date.now()){
 return row.planned&&!row.conflict&&!session?.finished&&!session?.actualSeconds&&(!row.start||session&&+sessionBounds(session).start>now);
}
export function sessionLine(row,session,date){
 if(row.canonical)return canonicalSessionLine(row,session,date);
 const start=session?sessionBounds(session).start:null;
 const notes=row.linkedNotes||[];
 const text=unifiedAllocationRow({area:row.area,minutes:row.minutes,id:'slot-'+row.sessionId,
  start:start&&formatTime(start),dayOffset:start&&localDateString(start)!==date,
  offsetMs:start&&start.getSeconds()*1000+start.getMilliseconds(),cycleMinutes:session?.cycleMinutes??row.cycleMinutes,
  focusMinutes:session?.cycleMinutes||row.cycleMinutes?undefined:session?.workMinutes??row.focusMinutes,
  customBreakMinutes:session?.customBreakMinutes??row.customBreakMinutes});
 const wiki=notes.map(n=>'[['+n.path+(n.label&&n.path!==n.label?'|'+n.label:'')+']]').join(' ');
 const line=wiki?text.replace(/^- /,()=>'- '+wiki+' '):text;
 return row.members===undefined?line:withMembers(line,row.sessionId,row.members,row.locked,row.continuous,row.pauseMode,row.actualWorkSeconds,row.cycleAttributions,row.resourceOrder);
}
// Materialize only affected shorthand groups. A legacy quick-plan is promoted as
// a unit because mixing its historical grammar with register rows changes meaning.
export function replaceSessionRows(binding,records,sessions,replacements){
 const lines=binding.source.split(/\r?\n/),byId=new Map(sessions.map(s=>[s.id,s]));
 const groups=new Map();
 for(const row of records){
  if(!groups.has(row.sourceRow))groups.set(row.sourceRow,[]);
  groups.get(row.sourceRow).push(row);
 }
 const legacy=records.some(r=>r.legacy);
 for(const [index,group] of [...groups].reverse()){
  if(!legacy&&!group.some(r=>replacements.has(r.sessionId)))continue;
  if(!Number.isInteger(index)||group.some(r=>!r.planned||r.conflict))throw Error('La riga contiene una registrazione o un conflitto da risolvere nella daily.');
  let count=1;
  if(group.some(r=>r.sessionNumber))while(/^\s+-\s*\d/.test(lines[index+count]||''))count++;
  lines.splice(index,count,...group.flatMap(r=>replacements.get(r.sessionId)??[sessionLine(r,byId.get(r.sessionId),binding.date)]));
 }
 return lines.join('\n');
}
export function liveTask(plugin,note){
 const t=plugin.taskSync?.resolve(note);
 return t&&plugin.taskSync.files.get(t.path)?.find(task=>task.id===t.id&&!task.error);
}
export function assertCompatible(plugin,row,members,task){
 const norm=s=>s?.trim().toLowerCase();
 const sameFile=members.some(m=>taskTarget(m)?.path===task.path)||row.linkedNotes?.[0]?.path?.split('#')[0]?.replace(/(?:\.md)?$/i,'.md')===task.path;
 const explicit=norm(task.area),area=norm(row.area);
 if(explicit&&explicit!==area||members.some(m=>{const other=liveTask(plugin,m);return other?.area&&norm(other.area)!==area;}))
  throw Error('Conflitto di area. Verifica le aree esplicite delle task e della sessione.');
 if(!sameFile&&!plugin.taskSync.areas(task).some(a=>norm(a.name)===area))
  throw Error('Le task devono condividere l’area o il file.');
}
export function memberEdit(daily,id,expected,mutate,guard=()=>{}){
 return daily.queue(async()=>{
  guard();
  const b=daily.bindings[id],p=daily.plugin;
  if(!b||expected!==undefined&&b.source!==expected)throw Error('La daily è cambiata. Riapri la sessione.');
  const ctx=await daily.context(b.path);
  if(ctx?.block.source!==b.source)throw Error('La daily è cambiata.');
  const records=dayRecords(p,id),sessions=p.state.sessions,byId=new Map(sessions.map(s=>[s.id,s]));
  const edits=new Map();
  const update=(key,fn)=>{
   const row=records.find(r=>r.sessionId===key),s=byId.get(key);
   if(!row||!editable(row,s))throw Error('La sessione è iniziata o non è più disponibile.');
   const draft={...row,members:membersOf(row).map(m=>({...m})),linkedNotes:[...(row.linkedNotes||[])]};
   if(taskTarget(draft.linkedNotes[0]))draft.linkedNotes.shift();
   fn(draft);
   // New/edited multi-task sessions use individual work estimates, not Pomodoro shares.
   // Preserve the established grammar and old completed rows.
   if(draft.continuous||draft.members.length>1||draft.members.some(m=>m.noBreak)){
    for(const m of draft.members){if(m.seconds==null){const t=liveTask(p,m);if(t){m.seconds=taskWorkSeconds(t);m.noBreak=t.noBreak===true;}}}
    draft.continuous=(draft.members.length>1||draft.members.some(m=>m.noBreak))&&draft.members.every(m=>m.seconds!=null);
   }
   validateSequence(draft,Math.round(row.minutes*60),p.state.defaults);
   edits.set(key,[sessionLine(draft,s,b.date)]);
  };
  mutate(update);
  const source=replaceSessionRows(b,records,sessions,edits);
  if(source===b.source)return;
  const plan=prepareDailyPlan({source,date:b.date,blockId:id,state:p.state,previousSource:b.source,protectedBlockIds:daily.protectedBlocks(id),protectRegisterReplay:true,preserveRegisterHistory:true});
  if(plan.records.length!==records.length)throw Error('Numero di sessioni cambiato durante l’associazione.');
  guard();await daily.commit({...ctx,...plan,originalSource:b.source,preserveSource:true});
 });
}

// Atomically split a running interval into past/current and prospective pieces.
// No timer restart: DailyBlocks preserves the original cadence and actual seconds.
export function prospectiveParts(row,session,from,to){
 const {start,end}=sessionBounds(session);
 if(!(from>+start&&to>from&&to<=+end))throw Error('Limiti della prossima sessione non validi.');
 const bounds=[+start,from,to,...(to<+end?[+end]:[])];
 const lengths=bounds.slice(1).map((b,i)=>(b-bounds[i])/1000);
 if(lengths.some(n=>!Number.isSafeInteger(n)||n<=0||row.canonical&&n%60!==0))
  throw Error('La fascia non è divisibile con la precisione della daily.');
 const portions=distributeParts(row,lengths);
 const links=(row.linkedNotes||[]).filter(n=>!taskTarget(n));
 return lengths.map((seconds,i)=>({from:bounds[i],to:bounds[i+1],minutes:seconds/60,members:portions[i],linkedNotes:links}));
}
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
export function editProspectiveMembers(daily,id,expected,key,from,to,mutate,guard=()=>{}){
 return daily.queue(async()=>{
  guard();
  const p=daily.plugin,b=daily.bindings[id];
  if(!b||b.source!==expected)throw Error('La daily è cambiata.');
  const ctx=await daily.context(b.path);
  if(ctx?.block.source!==b.source)throw Error('La daily è cambiata.');
  const records=dayRecords(p,id),sessions=p.state.sessions;
  const row=records.find(r=>r.sessionId===key),session=sessions.find(s=>s.id===key);
  if(!row?.planned||row.locked||row.conflict||!session||session.finished||session.paused||from<=Date.now())
   throw Error('La parte successiva non è più modificabile.');
  const parts=prospectiveParts(row,session,from,to);
  const ids=parts.map((_,i)=>i?uid():key);
  const replacements=parts.map((part,i)=>{
   const draft={...row,resourceOrder:i?undefined:row.resourceOrder,sessionId:ids[i],minutes:part.minutes,members:part.members,linkedNotes:part.linkedNotes,...(i?{cycleAttributions:undefined,actualWorkSeconds:undefined}:{})};
   if(i===1){mutate(draft);if((draft.members.length>1||draft.members.some(m=>m.noBreak))&&draft.members.every(m=>m.seconds!=null))draft.continuous=true;}
   validateSequence(draft,Math.round(part.minutes*60),p.state.defaults);
   const timing={...session,timerStartedAt:new Date(part.from).toISOString(),timerEndsAt:new Date(part.to).toISOString(),
    cycleMinutes:part.minutes,workMinutes:part.minutes*5/6,customBreakMinutes:undefined};
   return sessionLine(draft,timing,b.date);
  });
  const source=replaceSessionRows(b,records,sessions,new Map([[key,replacements]]));
  const plan=prepareDailyPlan({source,date:b.date,blockId:id,state:p.state,previousSource:b.source,protectedBlockIds:daily.protectedBlocks(id),deferRegisterProtection:true});
  if(plan.records.length!==records.length+parts.length-1)throw Error('La divisione modificherebbe il numero di sessioni.');
  guard();
  await daily.commit({...ctx,...plan,protectRegisterReplay:true,preserveRegisterHistory:true,registerEdit:{kind:'split',id:key,parts:ids,before:replayKey(row)},originalSource:b.source,preserveSource:true,split:{id:key,partIds:ids}});
 });
}


// Replan precisely one existing canonical row, never consuming another budget
// slot or mutating the active clock. The same guard protects immersive edits.
export function replanSession(daily,id,expected,key,{start,minutes,immediate=false}={},guard=()=>{}){
 return daily.queue(async()=>{
  guard();
  const p=daily.plugin,b=daily.bindings[id];
  if(!b||b.source!==expected)throw Error('La daily è cambiata. Riapri la sessione.');
  const ctx=await daily.context(b.path);
  if(ctx?.block.source!==b.source)throw Error('La daily è cambiata.');
  const records=dayRecords(p,id),sessions=p.state.sessions,session=sessions.find(s=>s.id===key),row=records.find(r=>r.sessionId===key);
  if(!row?.canonical||row.locked||!editable(row,session))throw Error('Scegli una sessione canonica futura o senza orario.');
  if(immediate&&(p.active?.()||b.date!==localDateString()))throw Error('Puoi avviare subito soltanto una sessione libera di oggi, senza altri timer in corso.');
  const at=immediate?new Date():start===null?null:new Date(start);
  if(at&&(!Number.isFinite(+at)||!immediate&&+at<=Date.now()))throw Error('Indica un orario futuro valido.');
  const duration=minutes??row.minutes;
  const seconds=Math.round(duration*60);
  if(!Number.isSafeInteger(seconds)||seconds<1||seconds>86400||duration!==seconds/60||(!Number.isSafeInteger(duration)&&duration!==row.minutes))throw Error('Mantieni la durata esatta esistente oppure indica minuti interi positivi.');
  if(row.nativeRoutine?.at)throw Error('Routine già avviata: usa i controlli del timer.');
  const draft={...row,minutes:duration,cycleMinutes:duration};
  validateSequence(draft,seconds,p.state.defaults);
  const line=canonicalSessionLine(draft,null,b.date,at);
  const source=replaceSessionRows(b,records,sessions,new Map([[key,[line]]]));
  const plan=prepareDailyPlan({source,date:b.date,blockId:id,state:p.state,previousSource:b.source,protectedBlockIds:daily.protectedBlocks(id),protectRegisterReplay:true,preserveRegisterHistory:true});
  if(plan.records.length!==records.length)throw Error('La modifica cambierebbe il numero delle sessioni.');
  const budget=plan.budgets?.find(x=>x.areaId===row.areaId),old=b.budgets?.find(x=>x.areaId===row.areaId);
  if(budget&&budget.assigned>budget.seconds&&budget.assigned>(old?.assigned??0))throw Error('Budget dell’area insufficiente.');
  guard();await daily.commit({...ctx,...plan,originalSource:b.source,preserveSource:true});
 });
}

// All changes in one protected daily transaction; no cross-file writes.
export function extendTaskSession(daily,key,seconds=60){
 return daily.queue(async()=>{
  const p=daily.plugin,session=p.state.sessions.find(s=>s.id===key);
  const id=session?.noteBlockId,b=daily.bindings[id],at=Date.now();
  if(!b)throw Error('Daily della sessione non disponibile.');
  const ctx=await daily.context(b.path);
  if(ctx?.block.source!==b.source)throw Error('La daily è cambiata. Sincronizzala prima di estendere.');
  const records=dayRecords(p,id),row=records.find(r=>r.sessionId===key);
  if(!row)throw Error('Sessione non disponibile.');
  const changes=elasticChanges(p.state,id,key,seconds,at);
  const replacements=new Map();
  for(const [id,change] of changes){
   const r=records.find(r=>r.sessionId===id);
   replacements.set(id,[canonicalSessionLine({...r,minutes:change.minutes},null,b.date,new Date(change.start))]);
  }
  const source=replaceSessionRows(b,records,p.state.sessions,replacements);
  const plan=prepareDailyPlan({source,date:b.date,blockId:id,state:p.state,previousSource:b.source,protectedBlockIds:daily.protectedBlocks(id),protectRegisterReplay:true,preserveRegisterHistory:true,registerEdit:{kind:'elastic',id:key,seconds,at,before:replayKey(row)},now:new Date(at)});
  await daily.commit({...ctx,...plan,originalSource:b.source,preserveSource:true});
 });
}

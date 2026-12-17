import {sessionBounds} from '../core/tempo-core.js';
import {taskNote,taskTarget} from './task-syntax.js';
import {orderedResourceNodes} from './resource-task-order.js';
import {canonicalSessionLine} from './canonical-session.js';
import {dayRecords,replaceSessionRows} from './session-edit.js';
import {prepareDailyPlan,replayKey} from './daily-plan.js';

export function routineCandidate(row){
 return Boolean(row?.canonical&&row.planned&&!row.completed&&!row.locked&&!row.conflict&&!row.continuous&&!row.members?.length&&
  row.actualWorkSeconds===undefined&&row.cycleAttributions===undefined&&row.linkedNotes?.length===1&&!taskTarget(row.linkedNotes[0]));
}
export function routineDraft(model,order=[]){
 if(model?.mode!=='routine')return null;
 const walk=nodes=>orderedResourceNodes(nodes,order,true).flatMap(n=>n.workUnit?[n]:walk(n.children));
 const units=walk(model.roots).filter(n=>!n.task.done&&n.task.availability!=='future');
 const ready=units.filter(n=>n.task.availability==='ready'),blocked=units.filter(n=>n.task.availability==='blocked');
 return {ready,blocked,unknown:units.filter(n=>!['ready','blocked'].includes(n.task.availability)),seconds:units.reduce((sum,n)=>sum+(n.seconds||0),0),issues:model.issues};
}
// Acquire only at the actual start, before any work observation. Reuse the
// protected register writer and sequence engine, not a second time ledger.
export function activateResourceRoutine(p,key,at=Date.now()){
 const daily=p.daily;
 return daily.queue(async()=>{
  const live=p.state.sessions.find(s=>s.id===key),id=live?.noteBlockId,b=daily.bindings[id];
  const row=p.state.history.find(r=>r.sessionId===key&&r.registerBlock===id);
  if(!b||!routineCandidate(row)||!live)return false;
  const bounds=sessionBounds(live);
  const guard=()=>{
   const current=p.state.sessions.find(s=>s.id===key),now=Date.now();
   if(!current||current.finished||current.paused||current.actualSeconds>0||p.breakOverlay?.visible||p.clockStopped||
      +sessionBounds(current).start!==+bounds.start||+sessionBounds(current).end!==+bounds.end||
      now<+bounds.start||now-+bounds.start>15000||now>=+bounds.end||daily.bindings[id]?.source!==b.source)
    throw Error('Avvio della routine non più verificabile; la fascia resta invariata.');
  };
  guard();
  const ctx=await daily.context(b.path);
  if(ctx?.block.source!==b.source)throw Error('La daily è cambiata prima dell’avvio della routine.');
  const sync=p.taskSync,note=row.linkedNotes[0],initial=sync.resourceTasks(note,b.path);
  if(initial?.mode!=='routine')return false;
  const file=p.app.vault.getAbstractFileByPath(initial.path);
  if(!file)throw Error('Risorsa della routine non disponibile.');
  sync.index(file.path,await daily.readMarkdown(file));
  const model=sync.resourceTasks(note,b.path,row.date||b.date),draft=routineDraft(model,row.resourceOrder);
  if(!draft)return false;
  if(draft.issues.length||draft.unknown.length)throw Error('Obsidian Tasks non conferma tutte le occorrenze della routine.');
  // Until deferred sequence support is available, never bypass a blocked task.
  if(draft.blocked.length)throw Error('La routine contiene task bloccate: scansione automatica non avviata.');
  if(!draft.ready.length)return false;
  const gross=Math.round(row.minutes*60);
  if(draft.seconds>gross)throw Error('Durata della routine insufficiente: adegua la fascia alla stima, senza ridurre le task.');
  const members=[];
  for(const n of draft.ready){
   guard();
   const current=(await sync.refreshTask(n.task)).task;
   if(current.line!==n.task.line)throw Error('Una task della routine è cambiata durante l’acquisizione.');
   const identified=await sync.identify(current);
   members.push({...taskNote(identified),seconds:n.seconds,noBreak:true});
  }
  guard();
  const records=dayRecords(p,id),sessions=p.state.sessions;
  const current=records.find(r=>r.sessionId===key);
  if(!current||replayKey(current)!==replayKey(row))throw Error('La fascia della routine è cambiata.');
  const line=canonicalSessionLine({...current,continuous:true,members,pauseMode:'off'},live,b.date);
  const source=replaceSessionRows(b,records,sessions,new Map([[key,[line]]]));
  const plan=prepareDailyPlan({source,date:b.date,blockId:id,state:p.state,previousSource:b.source,
   protectedBlockIds:daily.protectedBlocks(id),protectRegisterReplay:true,preserveRegisterHistory:true,
   registerEdit:{kind:'routine-start',id:key,parts:[key],before:replayKey(row),at},now:new Date(at)});
  guard();
  await daily.commit({...ctx,...plan,originalSource:b.source,preserveSource:true});
  return true;
 });
}

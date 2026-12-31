import {getPhase,sessionBounds} from '../core/tempo-core.js';
import {validateSequence} from './shared-sessions.js';
import {parseTask,taskPrefix} from './task-syntax.js';

// Project the existing allocation, without changing its order, clock or credits.
// Composite allocations consume only work phases; regular allocations use gross time.
export function taskWindows(row,session,defaults){
 const {start,end}=sessionBounds(session);
 const gross=Math.round((+end-+start)/1000);
 const {shares}=validateSequence(row,gross,defaults);
 let cursor=+start;
 return shares.map(member=>{
  let remaining=member.share*1000;
  const intervals=[];
  while(remaining>0&&cursor<+end){
   const phase=row.continuous?getPhase(session,new Date(cursor)):null;
   const limit=phase?Math.min(+end,+phase.end):+end;
   if(!Number.isFinite(limit)||limit<=cursor)break;
   if(phase?.kind==='break'){cursor=limit;continue;}
   const to=Math.min(limit,cursor+remaining);
   const last=intervals.at(-1);
   if(last&&last.end===cursor)last.end=to;
   else intervals.push({start:cursor,end:to});
   remaining-=to-cursor;cursor=to;
  }
  return {...member,intervals};
 });
}

// Tasks owns recurrence and status transitions. Keep the completed occurrence's
// identity for the daily ledger; never copy TEMPVS's timing or identity forward.
export function completedOccurrence(task,output,candidate,allowUnidentified=false){
 if(typeof output!=='string'||!task.id&&!allowUnidentified)throw Error('Risposta di Obsidian Tasks non valida.');
 const lines=output.split(/\r?\n/);
 const status=line=>taskPrefix.exec(line)?.[1];
 const completed=lines.filter(line=>/^[xX]$/.test(status(line)||''));
 const open=lines.filter(line=>status(line)===' ');
 if(completed.length!==1||open.length!==lines.length-1||open.length>1)
  throw Error('Obsidian Tasks non ha prodotto un completamento riconoscibile. Nessuna modifica salvata.');
 const id=/\s+\^([a-zA-Z0-9-]+)\s*$/;
 return lines.map(line=>{
  if(line===completed[0]){
   const existing=id.exec(line)?.[1];
   if(existing&&task.id&&existing!==task.id)throw Error('Identificatore della task completata cambiato.');
   return existing||!task.id?line:line.trimEnd()+' ^'+task.id;
  }
  // An unrelated identity supplied by Tasks must not be discarded silently.
  const existing=id.exec(line)?.[1];
  if(task.id&&existing===task.id)line=line.replace(id,'');
  line=line.replace(/\s*<!--tempvs:\d{4}-\d\d-\d\d\|[\d:xm,+-]+-->|\s*<!--tempvs:\d{4}-\d\d-\d\d\|pending-->/g,'');
  const parsed=parseTask(line,{candidate});
  if(parsed?.error)throw Error('La nuova occorrenza ha una sintassi TEMPVS non valida.');
  if(parsed?.times.length){
   const estimate=line.slice(parsed.start,parsed.end).replace(/[ \t]+\+(?:[01]\d|2[0-3]):[0-5]\d/g,'');
   line=line.slice(0,parsed.start)+estimate+line.slice(parsed.end);
  }
  return line;
 });
}

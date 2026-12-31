import {estimatedSeconds,parseNoteEstimate} from '../core/tempo-estimates.js';
// The daily owns the schedule. The linked heading supplies an ordered list,
// independent of Obsidian Tasks, checkboxes and block identifiers.
import {canonicalMinutes} from './canonical-daily.js';
import {sessionBounds,localDateString} from '../core/tempo-core.js';

export function routineSteps(source){
 const steps=[];
 let total=0;
 for(const [index,line] of source.split(/\r?\n/).entries()){
  if(!line.trim())continue;
  const match=/^(\S+)\s+(.+)$/.exec(line.trim());
  if(!match)throw Error('Routine, riga '+(index+1)+': indica durata e attività.');
  const seconds=/^\d+s$/i.test(match[1])?Number(match[1].slice(0,-1)):canonicalMinutes(match[1])*60;
  if(!Number.isSafeInteger(seconds)||seconds<=0)throw Error('Indica una durata positiva alla riga '+(index+1)+'.');
  total+=seconds;
  if(total>86400)throw Error('Routine oltre le 24 ore.');
  steps.push({seconds,label:match[2]});
 }
 if(!steps.length)throw Error('Routine vuota.');
 return steps;
}

export function headingRoutine(markdown,heading){
 let fence=null,inside=false,hits=0,steps=null;
 const body=[];
 for(const line of markdown.split(/\r?\n/)){
  if(fence){
   if(fence.close.test(line)){
    if(fence.capture)steps=routineSteps(body.join('\n'));
    fence=null;
   }else if(fence.capture)body.push(line);
   continue;
  }
  const open=/^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
  if(open){
   const capture=inside&&open[2].trim().toLowerCase()==='tempvs-routine';
   if(capture&&steps)throw Error('Più routine sotto lo stesso titolo: '+heading);
   fence={capture,close:new RegExp('^ {0,3}'+open[1][0]+'{'+open[1].length+',}\\s*$')};
   continue;
  }
  const title=/^ {0,3}#{1,6}\s+(.*)$/.exec(line);
  if(title){
   inside=title[1].replace(/\s+#+\s*$/,'').trim()===heading;
   if(inside)hits++;
  }
 }
 if(fence?.capture)throw Error('Chiudi il blocco tempvs-routine di '+heading);
 if(steps&&hits!==1)throw Error('Titolo della routine ambiguo: '+heading);
 return steps;
}

export const runMarker=/\s+<!-- tempvs-run:([^\s]+) -->/;
export function readRun(line){
 if(!line.includes('<!-- tempvs-run:'))return null;
 const match=runMarker.exec(line);
 if(!match)throw Error('Metadati della routine incompleti.');
 const run=JSON.parse(decodeURIComponent(match[1]));
 if(run?.version!==1)throw Error('Versione della routine non riconosciuta.');
 if(run.seconds>86400||
    !Number.isSafeInteger(run.extended??0)||(run.extended??0)<0||
    (run.at!==undefined&&!Number.isSafeInteger(run.at))||(run.end!==undefined&&!Number.isSafeInteger(run.end))||
    (run.paused!==undefined&&typeof run.paused!=='boolean'))throw Error('Stato del timer routine non valido.');
 if(typeof run.path!=='string'||!Number.isSafeInteger(run.seconds)||run.seconds<=0||
    !Array.isArray(run.results)||run.results.some(r=>!r||!Number.isSafeInteger(r.seconds)||r.seconds<1||r.ms>r.seconds*1000||!Number.isSafeInteger(r.ms)||r.ms<0||typeof r.label!=='string'||
     !['interrotta','completata','completata in anticipo'].includes(r.outcome))||
    !Number.isSafeInteger(run.elapsed)||run.elapsed<0||!Number.isSafeInteger(run.pause)||run.pause<0||
    (line.match(/<!-- tempvs-run:/g)||[]).length!==1)throw Error('Consuntivo routine non valido.');
 if(run.pendingSteps!==undefined&&(!run.end||!Array.isArray(run.pendingSteps)||
    run.pendingSteps.some(step=>!step||typeof step.label!=='string'||!Number.isSafeInteger(step.seconds)||step.seconds<=0)||
    sum(run.results)+sum(run.pendingSteps)!==run.seconds))throw Error('Attività residue della routine non valide.');
 if(measuredMs(run)>run.seconds*1000||run.results.reduce((n,r)=>n+r.seconds,0)>run.seconds)
  throw Error('Consuntivo superiore alla durata delle attività.');
 return run;
}
export function runSuffix(run){
 return ' <!-- tempvs-run:'+encodeURIComponent(JSON.stringify(run)).replace(/-/g,'%2D')+' -->';
}
const sum=steps=>steps.reduce((n,x)=>n+x.seconds,0);
const duration=seconds=>seconds%60?seconds+'s':seconds/60+'m';
const ordinary=/^\s*(?:\+(\d\d:\d\d)?\s+)?(\[\[([^\[\]#|\n]+)(?:\|[^\[\]]+)?\]\])\s*$/;
const direct=/^\s*(?:\+(\d\d:\d\d)?\s+)?(\[\[([^\[\]|\n]+#[^\[\]|\n]+)(?:\|[^\[\]]+)?\]\])\s*$/;
// Preview is scoped to the daily because relative links can resolve differently.
const previewKey=(source,path)=>JSON.stringify([source,path]);
export function routinePreview(daily,source,path){
 return daily.routinePreviews?.get(previewKey(source,path));
}
export async function resolveRoutine(daily,path,source){
 const key=previewKey(source,path);
 (daily.routinePreviews??=new Map()).delete(key);
 const at=path.indexOf('#');
 if(at<0||path[at+1]==='^')return null;
 const raw=path.slice(0,at),heading=path.slice(at+1);
 const {vault,metadataCache}=daily.plugin.app;
 const file=metadataCache?.getFirstLinkpathDest?.(raw,source)||
  vault.getAbstractFileByPath(raw.replace(/(?:\.md)?$/i,'.md'));
 if(!file||file.extension!=='md')return null;
 const steps=headingRoutine(await daily.readMarkdown(file),heading);
 if(!steps)return null;
 (daily.routineSources??=new Map()).set(file.path,true);
 daily.routinePreviews.set(key,steps);
 return {steps,seconds:sum(steps),file:file.path};
}

export async function expandRoutines(daily,source,path){
 if(!source.includes('[[')&&!source.includes('<!-- tempvs-run:'))return source;
 const lines=source.split(/\r?\n/);
 let area=false;
 for(const [i,line] of lines.entries()){
  if(/^\s*@[^=]+=\s*\S+/.test(line))area=true;
  if(!area)continue;
  const saved=readRun(line);
  if(saved){
   // An offline or edited source must never make saved credits unreadable.
   if(!saved.end||(!saved.pendingSteps&&sum(saved.results)<saved.seconds)){
    try{await resolveRoutine(daily,saved.path,path);}
    catch(error){daily.plugin.routines?.warn(path+':'+i,error.message);}
   }
   continue;
  }
  const link=direct.exec(line)||ordinary.exec(line);
  if(!link)continue;
  const [,start,wiki,target]=link;
  const model=await resolveRoutine(daily,target,path);
  if(!model){
   // A parent heading cannot borrow a child's sequence. Plan ordinary
   // sessions only from the file's own estimate, never from checkboxes.
   const raw=target.split('#')[0],{vault,metadataCache}=daily.plugin.app;
   const file=metadataCache?.getFirstLinkpathDest?.(raw,path)||vault.getAbstractFileByPath(raw.replace(/(?:\.md)?$/i,'.md'));
   if(!file)throw Error('Nota non trovata: '+wiki);
   const context=await daily.context(file.path);
   if(context?.kind!=='estimate')throw Error('Indica la stima nel blocco tempvs di '+wiki+' oppure la durata nella daily.');
   const {entries}=parseNoteEstimate(context.block.source,daily.plugin.config.areas);
   const span=duration(estimatedSeconds({entries}));
   lines[i]='+'+(start||'')+' '+span+' ('+span+') '+wiki;
   continue;
  }
  const span=duration(model.seconds);
  const run={version:1,path:target,seconds:model.seconds,results:[],elapsed:0,pause:0};
  lines[i]='+'+(start||'')+' '+span+'! ('+span+') '+wiki+runSuffix(run);
 }
 return lines.join(source.includes('\r\n')?'\r\n':'\n');
}

// Work is measured in milliseconds. One delayed tick can cross several
// boundaries. A click at expiry must never close the following activity.
export function advanceRoutine(run,steps,at,action='tick'){
 const next={...run,results:[...run.results]};
 if(!Number.isSafeInteger(at)||!Number.isSafeInteger(run.at))throw Error('Istante della routine non valido.');
 const index=next.results.length;
 if(index>=steps.length||at<next.at||run.end)return next;
 let delta=at-next.at;
 next.at=at;
 // Early termination keeps the rest of the sequence as a read-only snapshot.
 if(action==='finish'&&index+1<steps.length)next.pendingSteps=steps.slice(index+1);
 if(next.paused){
  next.pause+=delta;
  if(action==='finish'){
   next.results.push({...steps[index],ms:next.elapsed,outcome:'interrotta'});
   next.elapsed=0;next.end=at;next.paused=false;
  }
  if(action==='resume')next.paused=false;
  return next;
 }
 while(next.results.length<steps.length){
  const step=steps[next.results.length];
  const remaining=step.seconds*1000-next.elapsed;
  if(remaining<=0)throw Error('Durata della routine cambiata durante la sessione.');
  const measured=Math.min(delta,remaining);
  next.elapsed+=measured;
  delta-=measured;
  const expired=measured===remaining;
  const manual=next.results.length===index&&['next','complete','finish'].includes(action);
  if(!expired&&!manual)break;
  const outcome=expired?'completata':action==='complete'?'completata in anticipo':'interrotta';
  next.results.push({...step,ms:next.elapsed,outcome});
  next.elapsed=0;
  if(action==='finish'||!delta)break;
 }
 if(next.results.length===steps.length||action==='finish')next.end=at-delta;
 else if(action==='pause')next.paused=true;
 return next;
}
export const measuredMs=run=>run.results.reduce((n,r)=>n+r.ms,run.elapsed);

export function shiftedRows(sessions,current,extension){
 const changes=new Map();
 if(!extension)return changes;
 const end=+sessionBounds(current).end;
 let cursor=end+extension;
 changes.set(current.id,{start:+sessionBounds(current).start,end:cursor});
 const others=sessions.filter(s=>s.id!==current.id&&!s.dailyRetired&&!s.manualSuperseded&&+sessionBounds(s).start>=end)
  .sort((a,b)=>+sessionBounds(a).start-+sessionBounds(b).start);
 for(const s of others){
  const bounds=sessionBounds(s);
  if(+bounds.start>=cursor)break;
  if(s.noteBlockId!==current.noteBlockId||s.finished||s.actualSeconds>0||s.locked||s.phaseSchedule||s.resourceSequence||
     s.nativeRoutine?.at)throw Error('Posticipo bloccato: verifica la fascia '+s.start+' nella daily.');
  const start=cursor;
  cursor+=+bounds.end-+bounds.start;
  changes.set(s.id,{start,end:cursor});
 }
 return changes;
}

function clock(at,date){
 const time=new Date(at);
 const hours=time.getHours()+(localDateString(time)===date?0:24);
 return String(hours).padStart(2,'0')+':'+String(time.getMinutes()).padStart(2,'0');
}
export function routineSource(binding,records,sessions,session,run){
 const lines=binding.source.split(/\r?\n/);
 const active=records.find(r=>r.sessionId===session.id);
 if(!active||!active.nativeRoutine)throw Error('Routine non disponibile nella daily.');
 // Closing frees the timer; it never requires rescheduling unrelated rows.
 // Already-applied extensions stay part of the historical reservation.
 const extension=run.end?0:Math.max(0,Math.ceil(run.pause/1000)-(run.extended||0));
 const changes=shiftedRows(sessions,session,extension*1000);
 const updated={...run,extended:(run.extended||0)+extension};
 for(const [id,change] of changes){
  const row=records.find(r=>r.sessionId===id);
  if(!row?.canonical||!row.planned||row.locked||row.conflict||row.sessionNumber||row.members||row.cycleAttributions||
     records.filter(r=>r.sourceRow===row.sourceRow).length!==1)
   throw Error('Posticipo non sicuro: verifica le righe della daily.');
  const raw=lines[row.sourceRow];
  if(!/^\s*\+\d\d:\d\d\s/.test(raw))throw Error('Serve una riga con orario esplicito.');
  const seconds=(change.end-change.start)/1000;
  if(!Number.isSafeInteger(seconds)||change.end<=change.start)throw Error('Precisione temporale non rappresentabile.');
  const offset=new Date(change.start).getSeconds()*1000+new Date(change.start).getMilliseconds();
  let line=raw.replace(/^\s*\+\d\d:\d\d/,'+'+clock(change.start,binding.date)).replace(/\s+<!-- tempvs-start:\d+ -->/,'');
  if(id===session.id){
   if(seconds>86400)throw Error('Durata massima della routine superata.');
   const prefix=/^\+\S+\s+\S+(?:\s+\([^()\s]+\))?(?=\s+\[\[)/;
   if(!prefix.test(line))throw Error('Controlla la durata della routine nella daily.');
   line=line.replace(prefix,'+'+clock(change.start,binding.date)+' '+duration(seconds)+'! ('+duration(seconds)+')');
  }
  if(offset)line=line.replace(/(?= <!-- tempvs-allocation:|$)/,' <!-- tempvs-start:'+offset+' -->');
  lines[row.sourceRow]=line;
 }
 const index=active.sourceRow;
 if(readRun(lines[index])?.path!==run.path)throw Error('Collegamento alla routine cambiato.');
 const done=run.end?' done='+Math.round(measuredMs(run)/1000)+'s':'';
 lines[index]=lines[index].replace(runMarker,()=>runSuffix(updated)).replace(/(?=\s+\[\[)/,()=>done);
 return lines.join(binding.source.includes('\r\n')?'\r\n':'\n');
}

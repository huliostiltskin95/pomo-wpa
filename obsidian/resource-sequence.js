// UI-I014.D08.4: domain contract, version 1. No Obsidian or I/O dependencies.
// Durations in the live observation journal are integer milliseconds. Only
// derived display/ledger projections round to seconds, once, cumulatively.
const check=(condition,message)=>{if(!condition)throw Error(message);};
const natural=n=>Number.isSafeInteger(n)&&n>=0;
const ref=n=>n&&typeof n.path==='string'&&n.path.length>0&&
 !/[\[\]|\r\n]/.test(n.path)&&!/#\^/.test(n.path)&&typeof n.label==='string'&&n.label.length>0&&!/[\[\]|\r\n]/.test(n.label);
const key=n=>n.path;
const copy=n=>JSON.parse(JSON.stringify(n));
export function createResourceSequence(note){
 check(ref(note),'Risorsa non valida.');
 return {version:1,resources:[{note:copy(note),completed:false}],observations:[]};
}
export function validateResourceSequence(sequence){
 check(sequence?.version===1&&Array.isArray(sequence.resources)&&sequence.resources.length>0&&
  Array.isArray(sequence.observations),'Sequenza risorse non valida.');
 if(sequence.clock!==undefined){
  const c=sequence.clock;
  const fields=['budgetMs','focusMs','breakMs','lastAt','remainingMs','cadenceMs','waitingMs','suspendedMs',
   'ordinaryBreakMs','unmeasuredMs','budgetExhaustedMs','cycle','serial'];
  check(c?.version===1&&fields.every(k=>natural(c[k]))&&c.focusMs>0&&c.budgetMs>0&&
   c.remainingMs<=c.budgetMs&&c.cadenceMs<c.focusMs+c.breakMs,'Snapshot del timer non valido.');
  const taskPath=path=>typeof path==='string'&&/#\^[\w-]+$/.test(path);
  const t=c.task;
  check(!t||taskPath(t.path)&&typeof t.label==='string'&&natural(t.estimateMs)&&t.estimateMs>0&&
   natural(t.elapsedMs)&&typeof t.hold==='boolean','Cursore della task non valido.');
  check(c.visited===undefined||Array.isArray(c.visited)&&c.visited.every(taskPath)&&
   new Set(c.visited).size===c.visited.length,'Sequenza delle task già visitate non valida.');
 }
 if(sequence.legacyResolution!==undefined){
  const r=sequence.legacyResolution;
  check(r?.version===1&&['unique','user'].includes(r.method)&&typeof r.resource==='string'&&
   sequence.resources[0]?.note.path===r.resource&&Array.isArray(r.sourceLinks)&&r.sourceLinks.length>0&&
   r.sourceLinks.every(path=>typeof path==='string'&&path.length>0)&&
   (r.method==='unique'||typeof r.reason==='string'&&r.reason.trim().length>=8),
   'Provenienza dell’adeguamento legacy non valida.');
 }
 const paths=new Set();let open=false;
 for(const r of sequence.resources){
  check(ref(r.note)&&!paths.has(key(r.note))&&typeof r.completed==='boolean'&&!open,'Ordine delle risorse non valido.');
  paths.add(key(r.note));open=!r.completed;
 }
 const ids=new Set();let prior=-1;
 for(const o of sequence.observations){
  check(typeof o.id==='string'&&o.id.length&&!ids.has(o.id)&&paths.has(o.resource)&&
   natural(o.cycle)&&natural(o.ms)&&o.ms>0&&['ordinary','routine'].includes(o.mode)&&
   (o.task===null||typeof o.task==='string'&&/#\^[\w-]+$/.test(o.task)),'Osservazione non valida.');
  const index=sequence.resources.findIndex(r=>r.note.path===o.resource);
  check(index>=prior,'Ordine delle osservazioni non valido.');prior=index;ids.add(o.id);
 }
 return sequence;
}
export function activeResource(sequence){
 validateResourceSequence(sequence);
 return sequence.resources.find(r=>!r.completed)?.note??null;
}
export function addResource(sequence,note){
 check(!activeResource(sequence),'Completa prima la risorsa attiva.');
 check(ref(note),'Risorsa non valida.');
 return validateResourceSequence({...copy(sequence),resources:[...copy(sequence.resources),{note:copy(note),completed:false}]});
}
export function recordResourceObservation(sequence,observation){
 const active=activeResource(sequence);
 const existing=sequence.observations.find(o=>o.id===observation.id);
 if(existing){
  check(['id','resource','cycle','ms','mode','task'].every(k=>existing[k]===observation[k]),'Conflitto di replay osservazione.');
  return copy(sequence);
 }
 check(active?.path===observation.resource,'Risorsa non attiva.');
 return validateResourceSequence({...copy(sequence),observations:[...copy(sequence.observations),copy(observation)]});
}
// Unknown/blocked/future tasks are never evidence of completion. Empty models
// require explicit manual completion. An invalid/unreadable model cannot auto-close.
export function resourceTasksComplete(model,area){
 if(!model||model.issues?.length||!Array.isArray(model.units))return false;
 const relevant=model.units.filter(({task})=>!task.area||task.area.toLowerCase()===area?.toLowerCase());
 return relevant.length>0&&relevant.every(({task})=>task.done===true);
}
export function completeResource(sequence,{manual=false,model,area}={}){
 const active=activeResource(sequence);
 check(active,'Nessuna risorsa attiva.');
 check(manual||resourceTasksComplete(model,area),'Task pertinenti non tutte concluse.');
 const next=copy(sequence);next.resources.at(-1).completed=true;
 return next;
}
// Each observation contributes to exactly one resource. Routine task credits
// are a separate view of that same work, not additional work.
export function resourceSequenceTotals(sequence){
 validateResourceSequence(sequence);
 const resources=sequence.resources.map(r=>({...r,seconds:0}));
 const tasks=new Map(),cycles=new Map();
 let milliseconds=0;
 for(const o of sequence.observations){
  const before=Math.floor(milliseconds/1000);milliseconds+=o.ms;
  check(Number.isSafeInteger(milliseconds),'Consuntivo aggregato fuori limite.');
  const seconds=Math.floor(milliseconds/1000)-before;
  resources.find(r=>r.note.path===o.resource).seconds+=seconds;
  if(o.mode==='routine'&&o.task)tasks.set(o.task,(tasks.get(o.task)||0)+seconds);
  cycles.set(o.cycle,(cycles.get(o.cycle)||0)+seconds);
 }
 return {resources,individual:[...tasks].map(([path,seconds])=>({path,seconds})),cycles:[...cycles].map(([end,work])=>({end,work})),work:Math.floor(milliseconds/1000),milliseconds};
}
// The stable identity excludes links, while the integrity signature includes
// their full configuration and the resource completion state.
export function resourceSessionIdentity(blockId,sessionId){
 check(typeof blockId==='string'&&blockId&&typeof sessionId==='string'&&sessionId,'Identità sessione mancante.');
 return JSON.stringify([1,blockId,sessionId]);
}
export function resourceSessionSignature(config,sequence){
 validateResourceSequence(sequence);
 const fields=['date','area','start','end','timerStartedAt','timerEndsAt','minutes','cycleMinutes','workMinutes','breakEnabled','customBreakMinutes','pauseMode'];
 return JSON.stringify([1,fields.map(k=>config[k]??null),sequence.resources.map(r=>[r.note.path,r.note.label,r.completed])]);
}
// Journal protocol: exact old/new source and old/new state, immutable operation
// id. Recovery compares source, never assumes a two-file atomic write.
export function createResourceTransition({id,identity,beforeSource,afterSource,beforeState,afterState}){
 check(typeof id==='string'&&id&&typeof identity==='string'&&identity&&typeof beforeSource==='string'&&typeof afterSource==='string'&&beforeSource!==afterSource,'Transizione non valida.');
 validateResourceSequence(beforeState);validateResourceSequence(afterState);
 check(JSON.stringify(beforeState.observations)===JSON.stringify(afterState.observations),'La transizione non può alterare i crediti acquisiti.');
 const expected=copy(beforeState.resources),actual=afterState.resources;
 if(expected.at(-1).completed){
  check(actual.length===expected.length+1&&JSON.stringify(actual.slice(0,-1))===JSON.stringify(expected)&&!actual.at(-1).completed,'Aggiunta risorsa non valida.');
 }else{
  expected.at(-1).completed=true;
  check(JSON.stringify(actual)===JSON.stringify(expected),'Completamento risorsa non valido.');
 }
 return {version:1,id,identity,beforeSource,afterSource,beforeState:copy(beforeState),afterState:copy(afterState)};
}
export function reconcileResourceTransition(journal,source,state){
 check(journal?.version===1,'Journal non valido.');
 createResourceTransition(journal);
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const before=same(state,journal.beforeState),after=same(state,journal.afterState);
 check(before||after,'Conflitto stato della transizione.');
 if(source===journal.afterSource)return {action:after?'close':'apply-state',state:copy(journal.afterState)};
 if(source===journal.beforeSource&&before)return {action:'write-source',state:copy(journal.beforeState)};
 throw Error('Conflitto sorgente della transizione.');
}

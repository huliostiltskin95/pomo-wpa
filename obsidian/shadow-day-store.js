// R011 experimental persistence protocol, not imported by the plugin.
// A caller supplies a trusted expected head, an isolated adapter and SHA-256.
// Adapter: list(dir) -> names (missing dir may return []), read(path) -> text,
// create(path,text) -> exclusive immutable creation, never overwrite.
// No distributed lock, automatic merge, actual vault I/O or migration here.
import {isCalendarDate} from '../core/tempo-core.js';

const schema=1, hash=/^[a-f0-9]{64}$/, uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const fail=(code,message)=>{throw Object.assign(Error('R011 '+message),{code});};
const id=x=>typeof x==='string'&&x.length>0;
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const validHash=x=>typeof x==='string'&&hash.test(x);
function canonical(x){
 if(x===null||typeof x==='boolean'||typeof x==='string'||(typeof x==='number'&&Number.isFinite(x)&&!Object.is(x,-0)))return JSON.stringify(x);
 if(Array.isArray(x)){
  if(Object.keys(x).length!==x.length)fail('invalid','non-JSON array');
  return '['+Array.from(x,canonical).join(',')+']';
 }
 if(object(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x))&&Object.getOwnPropertySymbols(x).length===0)
  return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
 fail('invalid','value cannot be preserved as JSON');
}
// Shared by the global transaction ledger: identical bytes imply identical revision IDs.
export {canonical as canonicalShadowJSON};
function exactKeys(x,keys){
 return object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
}
function recordCheck(record,session,sessionId,seen){
 if(!id(sessionId)||seen.has(sessionId))fail('invalid','duplicate or invalid session ID');
 seen.add(sessionId);
 if(record!==null){
  if(!object(record)||record.sessionId!==sessionId||typeof record.minutes!=='number'||!Number.isSafeInteger(record.minutes*60)||record.minutes<=0)fail('invalid','invalid record binding');
  if(record.completed&&(record.planned||!Number.isSafeInteger(record.completedSeconds)||record.completedSeconds<0||record.completedSeconds>record.minutes*60))fail('invalid','invalid completed fact');
  if(!record.completed&&record.completedSeconds!==undefined&&record.completedSeconds!==0)fail('invalid','uncompleted record with completion credit');
 }
 if(session!==null&&(!object(session)||record===null||session.id!==sessionId||session.areaId!==record.areaId))fail('invalid','invalid live binding');
 if(session!==null&&session.actualSeconds!==undefined&&(!Number.isSafeInteger(session.actualSeconds)||session.actualSeconds<0))fail('invalid','invalid measured seconds');
}
// Previous slot snapshots are binding evidence only, not a second plan.
// Completed records live exactly once, either in a group or detachedFacts.
// No credit calculation, deletion policy or record-field migration here.
function validateBody(body,date){
 if(!exactKeys(body,['schema','date','parent','groups','detachedFacts']))fail('invalid','invalid envelope');
 if(body.schema!==schema)fail('unsupported','unknown schema');
 if(body.date!==date||!isCalendarDate(date)||!(body.parent===null||validHash(body.parent))||!Array.isArray(body.groups)||!Array.isArray(body.detachedFacts))fail('invalid','invalid day or parent');
 const groups=new Set(),sessions=new Set();
 for(const group of body.groups){
  if(!exactKeys(group,['id','entries'])||typeof group.id!=='string'||!uuid.test(group.id)||groups.has(group.id)||!Array.isArray(group.entries))fail('invalid','invalid group inventory');
  groups.add(group.id);
  for(const entry of group.entries){
   if(!exactKeys(entry,['id','groupId','slot','record','session'])||entry.groupId!==group.id||!object(entry.slot)||!entry.slot.planned||entry.slot.completed)fail('invalid','invalid slot inventory');
   if(entry.record!==null&&(entry.record?.areaId!==entry.slot.areaId||entry.record?.minutes!==entry.slot.minutes))fail('invalid','record differs from slot binding');
   recordCheck(entry.record,entry.session,entry.id,sessions);
  }
 }
 for(const fact of body.detachedFacts){
  if(!exactKeys(fact,['record','session'])||!fact.record?.completed)fail('invalid','detached record must be a completed fact');
  recordCheck(fact.record,fact.session,fact.record.sessionId,sessions);
 }
 canonical(body);
}
function facts(body){
 const entries=[...body.groups.flatMap(g=>g.entries),...body.detachedFacts];
 return new Map(entries.filter(e=>e.record?.completed).map(e=>[e.record.sessionId,canonical({record:e.record,session:e.session})]));
}
function preserveFacts(previous,next){
 if(!previous)return;
 const after=facts(next);
 for(const [id,value] of facts(previous))if(after.get(id)!==value)fail('conflict','completed fact would change or disappear: '+id);
}
export function shadowDayStore(adapter,digest,date){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!isCalendarDate(date))fail('invalid','invalid date');
 const dir='.tempvs/'+date, path=(prefix,h)=>dir+'/'+prefix+'-'+h+'.json';
 const sum=async text=>{const h=await digest(text);if(!validHash(h))fail('invalid','invalid digest');return h;};
 async function decode(h){
  const raw=await adapter.read(path('r',h));
  if(typeof raw!=='string')fail('missing','revision not available');
  if(await sum(raw)!==h)fail('corrupt','revision checksum mismatch');
  let body;try{body=JSON.parse(raw);}catch{fail('corrupt','invalid revision JSON');}
  if(body?.schema!==schema)fail('unsupported','unknown schema');
  validateBody(body,date);
  if(canonical(body)!==raw)fail('corrupt','noncanonical revision');
  return body;
 }
 // No mutation on read. Every filename and every referenced parent is checked.
 // Explicit null + allowCreate are required for an empty inventory.
 async function inspect({expectedHead,allowCreate=false}={}){
  if(!(expectedHead===null||validHash(expectedHead)))fail('invalid','trusted head required');
  const names=await adapter.list(dir);
  if(!Array.isArray(names)||new Set(names).size!==names.length)fail('conflict','invalid inventory');
  const revisions=new Map(),committed=new Set();
  for(const name of names){
   const m=typeof name==='string'&&/^([rc])-([a-f0-9]{64})\.json$/.exec(name);
   if(!m)fail('conflict','unrecognized file in day inventory');
   if(m[1]==='r')revisions.set(m[2],await decode(m[2]));
   else {
    if(await adapter.read(path('c',m[2]))!==m[2])fail('corrupt','invalid commit marker');
    committed.add(m[2]);
   }
  }
  for(const h of committed)if(!revisions.has(h))fail('missing','committed revision not synchronized');
  for(const b of revisions.values())if(b.parent!==null&&!committed.has(b.parent))fail('missing','parent revision not synchronized');
  for(const b of revisions.values())if(b.parent!==null)preserveFacts(revisions.get(b.parent),b);
  if(expectedHead!==null&&!committed.has(expectedHead))fail('missing','expected revision not synchronized');
  const parentIds=new Set([...committed].map(h=>revisions.get(h).parent));
  const roots=[...committed].filter(h=>revisions.get(h).parent===null);
  const tips=[...committed].filter(h=>!parentIds.has(h));
  if(committed.size&&(roots.length!==1||tips.length!==1))fail('conflict','divergent committed revisions');
  const head=tips[0]??null;
  const visited=new Set();
  for(let h=head;h!==null;h=revisions.get(h).parent){
   if(visited.has(h))fail('conflict','cyclic revision chain');
   visited.add(h);
  }
  if(visited.size!==committed.size)fail('conflict','disconnected revision chain');
  if(head!==expectedHead)fail('conflict','head changed; explicit reconciliation required');
  const pending=[...revisions.keys()].filter(h=>!committed.has(h));
  if(pending.length>1||pending.some(h=>revisions.get(h).parent!==head))fail('conflict','divergent or stale pending revisions');
  if(head===null&&!allowCreate)fail('missing','initialization not authorized');
  return {status:pending.length?'pending':head===null?'new':'ready',head,pending:pending[0]??null,body:head===null?null:revisions.get(head)};
 }
 async function stage({expectedHead,allowCreate=false,groups,detachedFacts}){
  const body={schema,date,parent:expectedHead,groups,detachedFacts};
  validateBody(body,date);
  const raw=canonical(body),revision=await sum(raw);
  const state=await inspect({expectedHead,allowCreate});
  preserveFacts(state.body,body);
  if(state.pending&&state.pending!==revision)fail('conflict','another pending revision');
  if(!state.pending)await adapter.create(path('r',revision),raw);
  const after=await inspect({expectedHead,allowCreate});
  if(after.pending!==revision)fail('conflict','staged revision not uniquely visible');
  return revision;
 }
 // Recovery is explicit: the caller must identify the exact intended revision.
 // A retry after a marker was written checks its parent and exact current head.
 // This is NOT a transaction with the Markdown file or a distributed CAS.
 async function publish({expectedHead,revision,allowCreate=false}){
  if(!validHash(revision)||!(expectedHead===null||validHash(expectedHead)))fail('invalid','invalid publication intent');
  const body=await decode(revision);
  if(body.parent!==expectedHead)fail('conflict','publication parent mismatch');
  let state;
  try{state=await inspect({expectedHead,allowCreate});}
  catch(e){
   if(e.code!=='conflict')throw e;
   const already=await inspect({expectedHead:revision});
   if(already.status!=='ready')throw e;
   return already;
  }
  if(state.pending!==revision)fail('conflict','revision is not the unique pending intent');
  await adapter.create(path('c',revision),revision);
  return inspect({expectedHead:revision});
 }
 return {inspect,stage,publish};
}

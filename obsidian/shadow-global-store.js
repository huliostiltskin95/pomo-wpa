// R011 global publication boundary, experimental only. Readers MUST use read().
 // No Markdown writes, distributed CAS, merge, or runtime integration.
import {shadowDayStore,canonicalShadowJSON as canonical} from './shadow-day-store.js';
import {inspectShadowInventory,reconcileShadowInventory} from './shadow-global-reconciliation.js';
import {inspectGroupRows} from './group-identity.js';
import {proposeShadowCompletion,captureShadowTimer} from './shadow-completion.js';
import {materializeNewShadowSlots} from './shadow-materialization.js';
import {isCalendarDate} from '../core/tempo-core.js';

const fail=m=>{throw Error('R011 transaction: '+m);};
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const dateOK=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&isCalendarDate(x);
const id=x=>typeof x==='string'&&x.length>0;
const sorted=xs=>[...xs].sort();
const unique=(xs,check)=>Array.isArray(xs)&&xs.every(check)&&new Set(xs).size===xs.length;
const same=(a,b)=>canonical(a)===canonical(b);
const queues=new WeakMap();
// Serialize instances sharing one adapter in this process only.
function exclusive(adapter,fn){
 const prior=queues.get(adapter)||Promise.resolve();
 const next=prior.then(fn,fn),tail=next.catch(()=>{});
 queues.set(adapter,tail);
 return next.finally(()=>{if(queues.get(adapter)===tail)queues.delete(adapter);});
}
function headsOK(heads){
 return Array.isArray(heads)&&heads.every(x=>x&&dateOK(x.date)&&hash(x.head))&&unique(heads.map(x=>x.date),dateOK);
}
function slotsKey(slots){return canonical(JSON.parse(JSON.stringify(slots.map(s=>Object.fromEntries(Object.entries(s).filter(([k])=>k!=='sourceRow'))))));}
const entries=days=>days.flatMap(d=>[...d.body.groups.flatMap(g=>g.entries.map(e=>e.id)),...d.body.detachedFacts.map(f=>f.record.sessionId)]);
function checkReserved(days,reserved,retired){
 if(!unique(reserved,id)||!unique(retired,id))fail('invalid reserved inventory');
 const all=[...entries(days),...reserved,...retired];
 if(!unique(all,id))fail('global session identity collision');
}
export function shadowGlobalStore({adapter,digest,readSource,defaults}){
 const dir='.tempvs-global',path=(kind,h)=>dir+'/'+kind+'-'+h+'.json';
 const sum=async s=>{const h=await digest(s);if(!hash(h))fail('invalid digest');return h;};
 async function manifest(h){
  const raw=await adapter.read(path('r',h));
  if(typeof raw!=='string'||await sum(raw)!==h)fail('missing or corrupt global revision');
  const m=JSON.parse(raw);
  if(!m||m.schema!==1||!(m.parent===null||hash(m.parent))||!headsOK(m.heads)||!unique(m.retiredIds,id)||!unique(m.reservedIds,id)||!Array.isArray(m.writes)||!Array.isArray(m.sources)||canonical(m)!==raw)fail('invalid global revision');
  if(m.sources.length!==m.heads.length||!unique(m.sources.map(x=>x?.date),dateOK)||m.sources.some(x=>!hash(x.digest)||!m.heads.some(d=>d.date===x.date)))fail('invalid source inventory');
  if(!unique(m.writes.map(x=>x?.date),dateOK))fail('duplicate day write');
  for(const w of m.writes){
   if(!hash(w.before)||!hash(w.after)||w.body?.schema!==1||w.body.date!==w.date||w.body.parent!==w.before||!m.heads.some(d=>d.date===w.date&&d.head===w.after)||await sum(canonical(w.body))!==w.after)fail('invalid day write');
  }
  return m;
 }
 async function ledger(){
  const names=await adapter.list(dir);
  if(!unique(names,id))fail('invalid global inventory');
  const revisions=new Map(),committed=new Set();
  for(const name of names){
   const match=/^([rc])-([a-f0-9]{64})\.json$/.exec(name);
   if(!match)fail('unrecognized global file');
   const [,kind,h]=match;
   if(kind==='r')revisions.set(h,await manifest(h));
   else {if(await adapter.read(path('c',h))!==h)fail('invalid global marker');committed.add(h);}
  }
  for(const h of committed)if(!revisions.has(h))fail('global revision not synchronized');
  for(const [h,m] of revisions){
   if(m.parent===null){if(m.writes.length)fail('invalid bootstrap');continue;}
   if(!committed.has(m.parent))fail('global parent not synchronized');
   const p=revisions.get(m.parent),old=new Map(p.heads.map(d=>[d.date,d.head]));
   if(!same(sorted(m.heads.map(d=>d.date)),sorted([...old.keys()]))||p.retiredIds.some(x=>!m.retiredIds.includes(x))||!same(m.reservedIds,p.reservedIds))fail('invalid global inventory transition');
   for(const d of m.heads){
    const w=m.writes.find(x=>x.date===d.date);
    if(w?w.before!==old.get(d.date)||w.after===w.before:d.head!==old.get(d.date))fail('unbound day transition');
   }
  }
  const parents=new Set([...committed].map(h=>revisions.get(h).parent));
  const roots=[...committed].filter(h=>revisions.get(h).parent===null),tips=[...committed].filter(h=>!parents.has(h));
  if(committed.size&&(roots.length!==1||tips.length!==1))fail('divergent global commits');
  const head=tips[0]??null,visited=new Set();
  for(let h=head;h!==null;h=revisions.get(h).parent){
   if(visited.has(h))fail('cyclic global chain');visited.add(h);
  }
  if(visited.size!==committed.size)fail('disconnected global chain');
  const pending=[...revisions.keys()].filter(h=>!committed.has(h));
  if(pending.length>1||pending.some(h=>revisions.get(h).parent!==head))fail('divergent global intents');
  return {head,pending:pending[0]??null,revisions};
 }
 async function requireLedger(expectedHead,pending=null){
  const l=await ledger();
  if(l.head!==expectedHead||l.pending!==pending)fail('global head or pending intent changed');
  return l;
 }
 async function sources(days,{allowEdits=false}={}){
  const out=[],changes=[];
  for(const day of days){
   const source=await readSource(day.date);
   if(typeof source!=='string')fail('daily missing: '+day.date);
   const p=inspectGroupRows(source,defaults.simple.areas,defaults);
   const rows=p.rows.filter(r=>r.id);
   if(rows.length!==day.body.groups.length)fail('group inventory differs from daily');
   for(const g of day.body.groups){
    const row=rows.find(r=>r.id===g.id);
    if(!row)fail('group missing from daily');
    if(slotsKey(row.slots)!==slotsKey(g.entries.map(e=>e.slot))){
     if(!allowEdits)fail('unreconciled planning change');
     changes.push({date:day.date,groupId:g.id,slots:JSON.parse(JSON.stringify(row.slots))});
    }
   }
   out.push({date:day.date,digest:await sum(source)});
  }
  return {sources:out,changes};
 }
 async function checkSources(expected){
  for(const s of expected){
   const raw=await readSource(s.date);
   if(typeof raw!=='string'||await sum(raw)!==s.digest)fail('daily changed: '+s.date);
  }
 }
 async function stageManifest(m){
  const raw=canonical(m),revision=await sum(raw);
  await requireLedger(m.parent);
  await adapter.create(path('r',revision),raw);
  await requireLedger(m.parent,revision);
  return revision;
 }
 async function ready(expectedHead){
  if(!hash(expectedHead))fail('trusted global head required');
  const l=await requireLedger(expectedHead),m=l.revisions.get(expectedHead);
  const days=await inspectShadowInventory(adapter,digest,m.heads);
  checkReserved(days,m.reservedIds,m.retiredIds);
  await requireLedger(expectedHead);
  return {m,days};
 }
 // Bootstrapping needs independently verified complete heads, including IDs.
 // No automatic empty initialization after loss of the global ledger.
 async function bootstrap({heads,retiredIds,reservedIds}){
  await requireLedger(null);
  const days=await inspectShadowInventory(adapter,digest,heads);
  checkReserved(days,reservedIds,retiredIds);
  const s=await sources(days);
  const m={schema:1,parent:null,heads:days.map(({date,head})=>({date,head})),retiredIds:sorted(retiredIds),reservedIds:sorted(reservedIds),sources:s.sources,writes:[]};
  const revision=await stageManifest(m);
  return finish(revision);
 }
 async function prepare({expectedHead,now,makeId,completion,materializeNew=false,extension,validateProjection}){
  const {m,days}=await ready(expectedHead);
  const s=await sources(days,{allowEdits:!completion});
  if(extension){
   const {date,groupId,source}=extension;
   if(completion||!materializeNew||typeof source!=='string'||typeof validateProjection!=='function'||s.changes.length!==1||
    s.changes[0].date!==date||s.changes[0].groupId!==groupId||await sum(source)!==s.sources.find(x=>x.date===date)?.digest)
    fail('extension is not the unique verified source change');
   const old=days.find(d=>d.date===date)?.body.groups.find(g=>g.id===groupId),next=s.changes[0].slots;
   if(!old||next.length<=old.entries.length||slotsKey(next.slice(0,old.entries.length))!==slotsKey(old.entries.map(e=>e.slot)))fail('extension would change previous slots');
  }else if(validateProjection)fail('projection validation requires a scoped extension');
  let result;
  if(completion){
   const day=days.find(d=>d.date===completion.date);
   if(!day)fail('unknown completion day');
   const source=await readSource(day.date);
   if(typeof source!=='string'||await sum(source)!==s.sources.find(x=>x.date===day.date).digest)fail('daily changed');
   const body=completion.live?captureShadowTimer(day.body,{...completion,now}):day.body;
   const p=proposeShadowCompletion({...completion,body,source,defaults});
   if(p.already)return {already:true,head:expectedHead};
   result={days:days.map(d=>d===day?{...d,body:p.body}:d),retiredIds:m.retiredIds};
  }else{
   if(!s.changes.length)return {already:true,head:expectedHead};
   result=reconcileShadowInventory({days,expectedHeads:m.heads,changes:s.changes,reservedIds:m.reservedIds,retiredIds:m.retiredIds,now,makeId});
   if(extension&&result.removed.length)fail('extension would retire an existing identity');
   // Opt-in experimental host only. Materialize before staging, not as a
   // second transaction that could leave new requests without a timer.
   if(materializeNew){
    const materialized=[];
    for(const day of result.days){
     if(!day.body.groups.some(g=>g.entries.some(e=>e.record===null))){materialized.push(day);continue;}
     const source=await readSource(day.date);
     if(typeof source!=='string'||await sum(source)!==s.sources.find(x=>x.date===day.date).digest)fail('daily changed before materialization');
     materialized.push(materializeNewShadowSlots({day,source,defaults}));
    }
    result={...result,days:materialized};
   }
  }
  checkReserved(result.days,m.reservedIds,result.retiredIds);
  if(extension)validateProjection(result.days.find(d=>d.date===extension.date));
  const writes=[],heads=[];
  for(const d of result.days){
   const old=days.find(x=>x.date===d.date);
   if(same(d.body,old.body)){heads.push({date:d.date,head:d.head});continue;}
   const body={...d.body,parent:old.head},after=await sum(canonical(body));
   heads.push({date:d.date,head:after});writes.push({date:d.date,before:old.head,after,body});
  }
  await checkSources(s.sources);
  await ready(expectedHead);
  const revision=await stageManifest({schema:1,parent:expectedHead,heads,retiredIds:result.retiredIds,reservedIds:m.reservedIds,sources:s.sources,writes});
  return {revision,already:false};
 }
 async function dayState(w){
  const store=shadowDayStore(adapter,digest,w.date);
  try{
   const state=await store.inspect({expectedHead:w.before});
   if(state.pending&&state.pending!==w.after)fail('different pending day revision');
   return {store,committed:false};
  }catch(e){
   if(e.code!=='conflict')throw e;
   const state=await store.inspect({expectedHead:w.after});
   if(state.status!=='ready')fail('unexpected pending child');
   return {store,committed:true};
  }
 }
 // Global commit marker is last. Until it exists, all coordinated readers
 // reject the pending transaction, including partially published day markers.
 async function finish(revision){
  if(!hash(revision))fail('invalid transaction ID');
  const l=await ledger(),m=l.revisions.get(revision);
  if(!m)fail('unknown transaction');
  if(l.head===revision&&l.pending===null){
   await ready(revision);
   return {head:revision,replayed:true};
  }
  if(l.head!==m.parent||l.pending!==revision)fail('transaction is not the unique pending intent');
  await checkSources(m.sources);
  const states=[];
  for(const d of m.heads){
   const w=m.writes.find(x=>x.date===d.date);
   if(w)states.push({w,...await dayState(w)});
   else {const s=await shadowDayStore(adapter,digest,d.date).inspect({expectedHead:d.head});if(s.status!=='ready')fail('unchanged day not ready');}
  }
  // Stage all affected days before publishing any day.
  for(const {w,store,committed} of states){
   if(committed)continue;
   await requireLedger(m.parent,revision);
   const staged=await store.stage({expectedHead:w.before,groups:w.body.groups,detachedFacts:w.body.detachedFacts});
   if(staged!==w.after)fail('staged day revision mismatch');
  }
  await checkSources(m.sources);
  for(const {w,store,committed} of states){
   if(committed)continue;
   await requireLedger(m.parent,revision);
   await checkSources(m.sources);
   await store.publish({expectedHead:w.before,revision:w.after});
  }
  const days=await inspectShadowInventory(adapter,digest,m.heads);
  checkReserved(days,m.reservedIds,m.retiredIds);
  await checkSources(m.sources);
  await requireLedger(m.parent,revision);
  await adapter.create(path('c',revision),revision);
  await ready(revision);
  await checkSources(m.sources);
  return {head:revision,replayed:false};
 }
 // Discover only the unique transaction directly descended from the trusted
 // checkpoint. Discovery never writes or silently advances a local checkpoint.
 async function recoveryCandidate(expectedHead){
  if(!hash(expectedHead))fail('trusted global head required');
  const l=await ledger();
  if(!l.revisions.has(expectedHead))fail('trusted checkpoint not synchronized');
  let revision,status;
  if(l.head===expectedHead){
   if(!l.pending)return null;
   revision=l.pending;status='pending';
  }else if(!l.pending&&l.head&&l.revisions.get(l.head).parent===expectedHead){
   revision=l.head;status='committed';
  }else fail('global recovery is not a unique direct successor');
  const m=l.revisions.get(revision);
  if(m.parent!==expectedHead)fail('recovery parent mismatch');
  await checkSources(m.sources);
  if(status==='committed')await ready(revision);
  else await requireLedger(expectedHead,revision);
  return {revision,status};
 }
 return {
  recoveryCandidate:expectedHead=>exclusive(adapter,()=>recoveryCandidate(expectedHead)),
  bootstrap:args=>exclusive(adapter,()=>bootstrap(args)),
  prepare:args=>exclusive(adapter,()=>prepare(args)),
  resume:revision=>exclusive(adapter,()=>finish(revision)),
  read:expectedHead=>exclusive(adapter,async()=>{const {m,days}=await ready(expectedHead);return {head:expectedHead,heads:m.heads,retiredIds:m.retiredIds,days};})
 };
}

// R011 isolated completion experiment. Never writes the daily or runtime state.
// A trusted caller supplies the exact source, parser configuration and head.
// Finished individually bound cycles, including existing task/sequence/cycle attribution.
// Derived credit comes from the established writer and is never inferred from elapsed time.
import {inspectGroupRows} from './group-identity.js';
import {registerPlan} from './daily-register.js';
import {expandCompletedRows} from './retrospective.js';
import {shadowDayStore} from './shadow-day-store.js';
import {sessionBounds} from '../core/tempo-core.js';
import {recordedShares} from './shared-sessions.js';
import {finalizeCycles} from './cycle-attribution.js';
import {sequenceSnapshot} from './task-sequence.js';

const fail=m=>{throw Error('R011 completion: '+m);};
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const stable=x=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const clone=x=>structuredClone(x);
const slotKey=x=>stable(Object.fromEntries(Object.entries(x).filter(([k])=>k!=='sourceRow')));
function checkSource(source,body,defaults){
 const parsed=inspectGroupRows(source,defaults.simple.areas,defaults);
 const marked=parsed.rows.filter(r=>r.id);
 if(marked.length!==body.groups.length)fail('group inventory differs from daily');
 for(const g of body.groups){
  const row=marked.find(r=>r.id===g.id);
  if(!row||row.slots.length!==g.entries.length||row.slots.some((s,i)=>slotKey(s)!==slotKey(g.entries[i].slot)))fail('group snapshot differs from daily');
 }
 return parsed;
}
// An archive entry must bind the same assignment snapshot as its timer.
// If the live state has changed since the record was captured, do not guess.
function checkAttribution(r,s){
 for(const k of ['members','cycleAttributions','linkedNotes'])
  if(stable(r[k])!==stable(s[k]))fail('record/timer attribution differs: '+k);
 for(const k of ['continuous','locked'])
  if(Boolean(r[k])!==Boolean(s[k]))fail('record/timer attribution differs: '+k);
 if(s.sequenceState!==undefined&&!r.continuous)fail('unexpected sequence state');
 if((r.continuous||r.actualWorkSeconds!==undefined||r.pauseMode!==undefined)&&r.members===undefined&&r.cycleAttributions===undefined&&!r.locked)fail('unrepresentable attribution metadata');
}
function attributionFact(r,s,seconds){
 const carries=r.members!==undefined||r.locked||r.cycleAttributions!==undefined;
 if(!carries)return {};
 let members=clone(r.members||[]),work=r.actualWorkSeconds,cycles;
 if(r.cycleAttributions!==undefined){
  const final=finalizeCycles(r,s,seconds);
  work=final.work;cycles=final.cycles;
 }else if(r.continuous&&work===undefined){
  work=Math.min(seconds,Math.max(0,Math.floor(s.actualSeconds||0)));
  members=sequenceSnapshot(s,members,work);
 }
 const fields={members,locked:Boolean(r.locked),...(r.continuous?{continuous:true}:{}),
  ...(r.pauseMode?{pauseMode:r.pauseMode}:{}),...(work!==undefined?{actualWorkSeconds:work}:{}),
  ...(cycles!==undefined?{cycleAttributions:cycles}:{})};
 // Check explicit/automatic task shares and observed residual with the same
 // integer accounting function as the existing retrospective reader.
 recordedShares({...r,...fields,completed:true,completedSeconds:seconds},seconds);
 return fields;
}
// Runtime observations may advance after the last confirmed archive snapshot.
const observationFields=new Set(['actualSeconds','actualSource','noteWork','observedCycles','phaseSchedule','sequenceState','finished','paused']);
const without=(x,keys)=>Object.fromEntries(Object.entries(x).filter(([k,v])=>!keys.has(k)&&v!==undefined));
const recordPosition=new Set(['sourceRow','slotIndex']);
export function sameShadowRecord(a,b){return !!a&&!!b&&stable(without(a,recordPosition))===stable(without(b,recordPosition));}
export function sameShadowTimer(a,b){return !!a&&!!b&&stable(without(a,observationFields))===stable(without(b,observationFields));}
export function captureShadowTimer(body,{groupId,sessionId,seconds,live,now}){
 const entry=body.groups.find(g=>g.id===groupId)?.entries.find(e=>e.id===sessionId);
 if(!entry?.record||!entry.session)fail('missing archived timer');
 if(entry.record.completed)return body; // existing immutable fact is checked by proposal
 if(!live||!sameShadowRecord(entry.record,live.record)||!sameShadowTimer(entry.session,live.session))fail('runtime binding differs from archive');
 const s=live.session,b=entry.session;
 const actual=s.actualSeconds??0,previous=b.actualSeconds??0;
 if(!Number.isFinite(actual)||actual<previous||actual<0||s.paused)fail('invalid or regressed runtime observation');
 if(b.finished&&!s.finished)fail('finished timer regressed');
 if(!s.finished){
  const end=+sessionBounds(s).end;
  if(!(now instanceof Date)||!Number.isFinite(+now)||+now<end||actual<=0||seconds!==Math.round((end-+sessionBounds(s).start)/1000))fail('no explicit eligible timer completion');
 }
 const next=clone(body),target=next.groups.find(g=>g.id===groupId).entries.find(e=>e.id===sessionId);
 // The runtime uses undefined optional fields; persistent JSON must be exact.
 // No clock-derived credit; seconds are the caller's explicit completion event.
 target.session=JSON.parse(JSON.stringify({...s,finished:true,paused:false}));
 return next;
}
export function proposeShadowCompletion({body,source,defaults,groupId,sessionId,seconds}){
 if(body?.schema!==1||typeof source!=='string'||!Number.isSafeInteger(seconds)||seconds<0)fail('invalid completion request');
 const parsed=checkSource(source,body,defaults);
 const g=body.groups.find(x=>x.id===groupId),e=g?.entries.find(x=>x.id===sessionId);
 if(!e?.record||!e.session)fail('session binding missing');
 const r=e.record,s=e.session;
 if(r.completed){
  if(r.completedSeconds!==seconds||!s.completed||s.completedSeconds!==seconds)fail('completed fact differs');
  return {body:clone(body),already:true};
 }
 if(!r.planned||r.conflict||!s.finished||s.paused||s.completed||s.dailyRetired||s.manualSuperseded||seconds>Math.round(r.minutes*60))fail('session is not an eligible finished timer');
 checkAttribution(r,s);
 const attribution=attributionFact(r,s,seconds);
 const row=parsed.rows.find(x=>x.id===groupId);
 const selected=row.slots[g.entries.indexOf(e)];
 if(!selected.start||r.areaId!==selected.areaId||r.minutes!==selected.minutes||s.id!==r.sessionId||s.areaId!==r.areaId)fail('invalid selected slot binding');
 // Run the established writer on an isolated single-group register. Do not
 // publish its expanded Markdown; take only the selected legacy fact.
 const lines=parsed.source.split(/\r?\n/);
 const synthetic='@'+r.area+' = 24h\n'+lines[row.index];
 const records=g.entries.map((x,i)=>{
  if(!x.record)fail('unmaterialized sibling');
  return {...clone(x.record),sourceRow:1,slotIndex:i};
 });
 const sessions=g.entries.flatMap(x=>x.session?[clone(x.session)]:[]);
 const blockId=r.registerBlock;
 if(typeof blockId!=='string'||records.some(x=>x.registerBlock!==blockId))fail('invalid register block');
 const written=expandCompletedRows({source:synthetic,date:body.date},records,sessions,new Map([[sessionId,seconds]]));
 const legacy=registerPlan({source:written,date:body.date,blockId,state:{defaults,history:records,sessions},id:()=>fail('unexpected legacy ID allocation'),candidateGrammar:true});
 const fact=legacy.records.find(x=>x.sessionId===sessionId),completed=legacy.sessions.find(x=>x.id===sessionId);
 if(!fact?.completed||fact.completedSeconds!==seconds||!completed||stable(fact.linkedNotes)!==stable(r.linkedNotes))fail('legacy completion parity failed');
 for(const k of ['members','locked','continuous','pauseMode','actualWorkSeconds','cycleAttributions'])
  if(stable(fact[k])!==stable(attribution[k]))fail('legacy attribution parity failed: '+k);
 const a=sessionBounds(s),b=sessionBounds(completed);
 if(+a.start!==+b.start||+a.end!==+b.end)fail('legacy completion bounds differ');
 const next=clone(body),target=next.groups.find(x=>x.id===groupId).entries.find(x=>x.id===sessionId);
 target.record={...clone(r),planned:false,completed:true,completedSeconds:seconds,measured:true,end:fact.end,...clone(attribution)};
 target.session={...clone(s),completed:true,completedSeconds:seconds,finished:true,paused:false};
 // Keep raw observed timer fields; attach the finalized attribution snapshot.
 for(const k of ['members','locked','continuous','cycleAttributions'])
  if(Object.hasOwn(attribution,k))target.session[k]=clone(attribution[k]);
 delete target.session.registerPlanned;
 target.session.registerMinutes=r.minutes;
 return {body:next,already:false};
}
// Durable content-addressed intent outside the day directory. The caller must
// retain the intent ID and trusted head. No automatic recovery or global lock.
// readSource() returns the exact current block including group markers.
export function shadowCompletionStore({adapter,digest,date,readSource,defaults}){
 const store=shadowDayStore(adapter,digest,date);
 const path=h=>'.tempvs-intents/'+h+'.json';
 async function sourceCheck(expected){
  const source=await readSource();
  if(typeof source!=='string'||await digest(source)!==expected)fail('daily changed or unavailable');
  return source;
 }
 async function prepare({expectedHead,source,groupId,sessionId,seconds}){
  if(!hash(expectedHead)||typeof source!=='string')fail('trusted head and source required');
  const sourceHash=await digest(source);
  if(!hash(sourceHash))fail('invalid source digest');
  await sourceCheck(sourceHash);
  const state=await store.inspect({expectedHead});
  if(state.status!=='ready')fail('pending revision requires explicit recovery');
  const proposal=proposeShadowCompletion({body:state.body,source,defaults,groupId,sessionId,seconds});
  if(proposal.already)return {already:true,head:expectedHead};
  const intent={schema:1,date,expectedHead,sourceHash,groupId,sessionId,seconds};
  const raw=stable(intent),intentId=await digest(raw);
  if(!hash(intentId))fail('invalid intent digest');
  const existing=await adapter.read(path(intentId));
  if(existing===undefined||existing===null)await adapter.create(path(intentId),raw);
  else if(existing!==raw)fail('intent collision');
  return {intentId,already:false};
 }
 async function resume(intentId){
  if(!hash(intentId))fail('invalid intent ID');
  const raw=await adapter.read(path(intentId));
  if(typeof raw!=='string'||await digest(raw)!==intentId)fail('missing or corrupt intent');
  const intent=JSON.parse(raw);
  if(intent.schema!==1||intent.date!==date||!hash(intent.expectedHead)||!hash(intent.sourceHash)||stable(intent)!==raw)fail('invalid intent envelope');
  const source=await sourceCheck(intent.sourceHash);
  // Compute deterministic child revision from the verified parent even if its
  // publication acknowledgement was lost. Read parent via an isolated view
  // only after verifying its content hash; normal inspect/publish checks chain.
  const parentRaw=await adapter.read('.tempvs/'+date+'/r-'+intent.expectedHead+'.json');
  if(typeof parentRaw!=='string'||await digest(parentRaw)!==intent.expectedHead)fail('parent revision missing or corrupt');
  const parent=JSON.parse(parentRaw);
  const p=proposeShadowCompletion({body:parent,source,defaults,groupId:intent.groupId,sessionId:intent.sessionId,seconds:intent.seconds});
  if(p.already)fail('invalid intent for already completed fact');
  const child={...p.body,parent:intent.expectedHead},revision=await digest(stable(child));
  let current;
  try{current=await store.inspect({expectedHead:intent.expectedHead});}
  catch(e){
   if(e.code!=='conflict')throw e;
   const already=await store.inspect({expectedHead:revision});
   if(already.status!=='ready')throw e;
   await sourceCheck(intent.sourceHash);
   return {head:revision,replayed:true,body:already.body};
  }
  if(current.pending&&current.pending!==revision)fail('different pending revision');
  const staged=await store.stage({expectedHead:intent.expectedHead,groups:child.groups,detachedFacts:child.detachedFacts});
  if(staged!==revision)fail('non-deterministic staged revision');
  await sourceCheck(intent.sourceHash);
  const committed=await store.publish({expectedHead:intent.expectedHead,revision});
  // A concurrent external edit after the last check cannot be atomically
  // prevented here; surface it, preserve the committed fact, never overwrite.
  await sourceCheck(intent.sourceHash);
  return {head:revision,replayed:false,body:committed.body};
 }
 return {prepare,resume};
}

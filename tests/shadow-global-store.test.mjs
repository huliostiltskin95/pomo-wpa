import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {inspectGroupRows} from '../obsidian/group-identity.js';
import {shadowDayStore} from '../obsidian/shadow-day-store.js';
import {shadowGlobalStore} from '../obsidian/shadow-global-store.js';

const dates=['2090-10-10','2090-10-11'],ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
const digest=s=>createHash('sha256').update(s).digest('hex');
const now=new Date(dates[0]+'T08:00:00');
const json=x=>JSON.parse(JSON.stringify(x));
const source=(i,row)=>'@Studio = 8h\r\n'+row+' <!-- tempvs-group:'+ids[i]+' -->';
function memory(){
 const files=new Map();
 return {files,async list(d){return [...new Set([...files.keys()].filter(k=>k.startsWith(d+'/')).map(k=>k.slice(d.length+1).split('/')[0]))];},
 async read(p){return files.get(p);},async create(p,s){if(files.has(p))throw Error('EEXIST');files.set(p,s);}};
}
async function fixture({finished=false}={}){
 const adapter=memory(),texts=new Map(),heads=[],defaults=normalizeArchive({sessions:[]}).defaults;
 for(const [i,date] of dates.entries()){
  const text=source(i,'+09:00 1h (30m) [[A]]');texts.set(date,text);
  const state=normalizeArchive({sessions:[]}),parsed=inspectGroupRows(text,defaults.simple.areas,defaults);
  let n=0;
  const plan=prepareDailyPlan({source:parsed.source,date,blockId:'block-'+i,state,candidateGrammar:true,now,id:()=>i+'-old-'+(++n)});
  applyDailyPlan(state,plan);
  if(finished&&i===0)Object.assign(state.sessions[0],{finished:true,paused:false,actualSeconds:1300,actualSource:'timer',noteWork:{estimate:1300}});
  const groups=json([{id:ids[i],entries:state.history.map((record,j)=>({id:record.sessionId,groupId:ids[i],slot:parsed.rows[0].slots[j],record,session:state.sessions.find(s=>s.id===record.sessionId)||null}))}]);
  const store=shadowDayStore(adapter,digest,date);
  const head=await store.stage({expectedHead:null,allowCreate:true,groups,detachedFacts:[]});
  await store.publish({expectedHead:null,allowCreate:true,revision:head});heads.push({date,head});
 }
 const open=()=>shadowGlobalStore({adapter,digest,defaults,readSource:async d=>texts.get(d)});
 const {head}=await open().bootstrap({heads,retiredIds:['retired'],reservedIds:['external']});
 const edit=()=>{
  texts.set(dates[0],source(0,'+09:00 1h30m (30m) [[A]]'));
  texts.set(dates[1],source(1,'+09:00 30m [[A]]'));
 };
 const prepare=(extra={})=>open().prepare({expectedHead:head,now,makeId:()=> 'new-1',...extra});
 return {adapter,texts,heads,head,open,edit,prepare};
}
test('R011 transaction: global bootstrap, two-day commit and persistent retired inventory',async()=>{
 const f=await fixture();assert.deepEqual((await f.open().read(f.head)).heads,f.heads);
 f.edit();const textBefore=[...f.texts],{revision}=await f.prepare();
 await assert.rejects(f.open().read(f.head),/global head or pending/);
 const result=await f.open().resume(revision),read=await f.open().read(result.head);
 assert.deepEqual(read.retiredIds,['1-old-2','retired']);
 assert.equal(read.days[0].body.groups[0].entries[2].id,'new-1');
 assert.equal(read.days[0].body.groups[0].entries[2].record,null);
 assert.equal(read.days[1].body.groups[0].entries.length,1);
 assert.deepEqual([...f.texts],textBefore);
 await assert.rejects(f.open().read(f.head),/global head/);
 assert.equal((await f.open().resume(revision)).replayed,true);
 f.texts.set(dates[1],source(1,'+09:00 1h (30m) [[A]]'));
 await assert.rejects(f.open().prepare({expectedHead:result.head,now,makeId:()=> '1-old-2'}),/duplicate generated/);
});
test('R011 transaction: interruption after first day marker blocks partial readers and recovers exactly once',async()=>{
 const f=await fixture();f.edit();const {revision}=await f.prepare(),create=f.adapter.create;
 f.adapter.create=async(p,s)=>{await create(p,s);if(p.startsWith('.tempvs/'+dates[0]+'/c-'))throw Error('interrupted after day marker');};
 await assert.rejects(f.open().resume(revision),/interrupted/);
 await assert.rejects(f.open().read(f.head),/global head or pending/);
 await assert.rejects(f.open().read(revision),/global head or pending/);
 f.adapter.create=create;
 const result=await f.open().resume(revision),snapshot=await f.open().read(result.head),size=f.adapter.files.size;
 assert.equal(snapshot.days[0].body.groups[0].entries.length,3);assert.equal(snapshot.days[1].body.groups[0].entries.length,1);
 assert.equal((await f.open().resume(revision)).replayed,true);assert.equal(f.adapter.files.size,size);
});
test('R011 transaction: lost global marker acknowledgement is idempotent',async()=>{
 const f=await fixture();f.edit();const {revision}=await f.prepare(),create=f.adapter.create;
 f.adapter.create=async(p,s)=>{await create(p,s);if(p.startsWith('.tempvs-global/c-'))throw Error('lost global acknowledgement');};
 await assert.rejects(f.open().resume(revision),/lost global/);
 f.adapter.create=create;
 assert.equal((await f.open().resume(revision)).replayed,true);
 assert.equal((await f.open().read(revision)).days.length,2);
});
test('R011 transaction: competing local writers serialize and changed daily is never overwritten',async()=>{
 const f=await fixture();f.edit();
 const results=await Promise.allSettled([f.prepare(),f.prepare({makeId:()=> 'new-2'})]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 const {revision}=results.find(x=>x.status==='fulfilled').value;
 const old=f.texts.get(dates[1]),changed=old.replace('30m','45m');
 f.texts.set(dates[1],changed);const size=f.adapter.files.size;
 await assert.rejects(f.open().resume(revision),/daily changed/);
 assert.equal(f.adapter.files.size,size);assert.equal(f.texts.get(dates[1]),changed);
 f.texts.set(dates[1],old);assert.equal((await f.open().resume(revision)).head,revision);
});
test('R011 transaction: global completion preserves daily bytes and measured timer state',async()=>{
 const f=await fixture({finished:true}),before=[...f.texts],completion={date:dates[0],groupId:ids[0],sessionId:'0-old-1',seconds:1799};
 const {revision}=await f.prepare({completion}),result=await f.open().resume(revision),snapshot=await f.open().read(result.head);
 const e=snapshot.days[0].body.groups[0].entries[0];
 assert.equal(e.record.completedSeconds,1799);assert.equal(e.session.actualSeconds,1300);
 assert.deepEqual(e.session.noteWork,{estimate:1300});assert.deepEqual([...f.texts],before);
 assert.deepEqual(snapshot.heads[1],f.heads[1]);
 assert.equal((await f.open().prepare({expectedHead:revision,completion})).already,true);
});
test('R011 transaction: offline fork is detected after synchronization without choosing a winner',async()=>{
 const f=await fixture();f.edit();
 const offline=memory();for(const [p,s] of f.adapter.files)offline.files.set(p,s);
 const defaults=normalizeArchive({sessions:[]}).defaults,other=shadowGlobalStore({adapter:offline,digest,defaults,readSource:async d=>f.texts.get(d)});
 const a=await f.prepare(),b=await other.prepare({expectedHead:f.head,now,makeId:()=> 'offline-new'});
 await f.open().resume(a.revision);await other.resume(b.revision);
 for(const [p,s] of offline.files)f.adapter.files.set(p,s);
 await assert.rejects(f.open().read(a.revision),/divergent global commits/);
 await assert.rejects(f.open().resume(b.revision),/divergent global commits/);
});
test('R011 transaction: missing global revision or partially synced day fails closed',async()=>{
 const f=await fixture();f.edit();const {revision}=await f.prepare();await f.open().resume(revision);
 const snapshot=await f.open().read(revision),path='.tempvs/'+dates[1]+'/r-'+snapshot.heads[1].head+'.json',raw=f.adapter.files.get(path);
 f.adapter.files.delete(path);await assert.rejects(f.open().read(revision));
 f.adapter.files.set(path,raw);f.adapter.files.delete('.tempvs-global/r-'+revision+'.json');
 await assert.rejects(f.open().read(revision),/global revision not synchronized/);
});

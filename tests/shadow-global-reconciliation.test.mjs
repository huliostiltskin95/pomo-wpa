import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {inspectGroupRows} from '../obsidian/group-identity.js';
import {shadowDayStore} from '../obsidian/shadow-day-store.js';
import {inspectShadowInventory,reconcileShadowInventory} from '../obsidian/shadow-global-reconciliation.js';

const dates=['2090-10-10','2090-10-11'],ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
const digest=s=>createHash('sha256').update(s).digest('hex');
const now=new Date(dates[0]+'T08:00:00');
const json=x=>JSON.parse(JSON.stringify(x));
function fixture(i,row){
 const date=dates[i],id=ids[i],state=normalizeArchive({sessions:[]});
 const read=line=>inspectGroupRows('@Studio = 8h\n'+line+' <!-- tempvs-group:'+id+' -->',state.defaults.simple.areas,state.defaults);
 const original=read(row);let n=0;
 const plan=prepareDailyPlan({source:original.source,date,blockId:'block-'+i,state,candidateGrammar:true,now,id:()=>i+'-old-'+(++n)});
 applyDailyPlan(state,plan);
 const entries=state.history.map((record,j)=>({id:record.sessionId,groupId:id,slot:original.rows[0].slots[j],record,session:state.sessions.find(s=>s.id===record.sessionId)||null}));
 const body=json({schema:1,date,parent:null,groups:[{id,entries}],detachedFacts:[]});
 return {day:{date,head:digest('head-'+i),body},change:line=>({date,groupId:id,slots:read(line).rows[0].slots})};
}
function input(a,b,changes,extra={}){
 let n=0;const days=[a.day,b.day];
 return {days,expectedHeads:days.map(({date,head})=>({date,head})),changes,reservedIds:[],retiredIds:[],now,makeId:()=> 'new-'+(++n),...extra};
}
function memory(){
 const files=new Map();
 return {files,async list(d){return [...new Set([...files.keys()].filter(k=>k.startsWith(d+'/')).map(k=>k.slice(d.length+1).split('/')[0]))];},async read(p){return files.get(p);},
 async create(p,s){if(files.has(p))throw Error('EEXIST');files.set(p,s);}};
}
async function persisted(a,b){
 const adapter=memory(),expectedHeads=[];
 for(const {day} of [a,b]){
  const store=shadowDayStore(adapter,digest,day.date);
  const revision=await store.stage({expectedHead:null,allowCreate:true,groups:day.body.groups,detachedFacts:day.body.detachedFacts});
  await store.publish({expectedHead:null,allowCreate:true,revision});
  expectedHeads.push({date:day.date,head:revision});
 }
 return {adapter,expectedHeads};
}
test('R011 global: two real parser groups reconcile without altering other days or measured credits',()=>{
 const a=fixture(0,'+09:00 1h (30m) [[A]]'),b=fixture(1,'+09:00 1h (30m) [[B]]');
 const entry=a.day.body.groups[0].entries[0];
 delete entry.record.planned;Object.assign(entry.record,{completed:true,completedSeconds:1799,measured:true});
 Object.assign(entry.session,{completed:true,finished:true,actualSeconds:1200,noteWork:{estimate:1200},actualSource:'timer'});
 const before=structuredClone([a.day,b.day]);
 const result=reconcileShadowInventory(input(a,b,[a.change('+09:00 1h30m (30m) [[A]]'),b.change('+09:00 30m [[B]]')]));
 assert.deepEqual(result.created,['new-1']);assert.deepEqual(result.removed,['1-old-2']);assert.deepEqual(result.retiredIds,['1-old-2']);
 assert.deepEqual(result.days[0].body.groups[0].entries[0],entry);
 assert.equal(result.days[0].body.groups[0].entries[2].record,null);
 assert.deepEqual([a.day,b.day],before);
 const replay=reconcileShadowInventory(input(a,b,[]));
 assert.deepEqual(replay.days,before);
});
test('R011 global: collisions across days, detached facts, external and retired IDs fail closed',()=>{
 const a=fixture(0,'+ 30m [[A]]'),b=fixture(1,'+ 30m [[B]]');
 const extra=[a.change('+ 1h (30m) [[A]]')];
 for(const key of ['1-old-1','retired','external']){
  assert.throws(()=>reconcileShadowInventory(input(a,b,extra,{reservedIds:['external'],retiredIds:['retired'],makeId:()=>key})),/duplicate generated/);
 }
 const old=b.day.body.groups[0].entries[0];
 b.day.body.detachedFacts.push({record:{...old.record,completed:true,planned:false,completedSeconds:0,sessionId:'0-old-1'},session:null});
 assert.throws(()=>reconcileShadowInventory(input(a,b,[])),/duplicate or reserved session identity/);
 b.day.body.detachedFacts=[];b.day.body.groups[0].id=ids[0];old.groupId=ids[0];
 assert.throws(()=>reconcileShadowInventory(input(a,b,[])),/duplicate or invalid group identity/);
});
test('R011 global: no reuse of removed IDs in another group and no partial mutation on later failure',()=>{
 const a=fixture(0,'+ 1h (30m) [[A]]'),b=fixture(1,'+ 30m [[B]]');
 const before=structuredClone([a.day,b.day]);
 const changes=[a.change('+ 30m [[A]]'),b.change('+ 1h (30m) [[B]]')];
 assert.throws(()=>reconcileShadowInventory(input(a,b,changes,{makeId:()=> '0-old-2'})),/duplicate generated/);
 assert.deepEqual([a.day,b.day],before);
});
test('R011 global: new timed requests cannot overlap another day across midnight',()=>{
 const a=fixture(0,'+23:30 30m [[A]]'),b=fixture(1,'+00:00 30m [[B]]');
 const before=structuredClone([a.day,b.day]);
 assert.throws(()=>reconcileShadowInventory(input(a,b,[a.change('+23:30 1h (30m) [[A]]')])),/new request overlaps/);
 assert.deepEqual([a.day,b.day],before);
 const moved=b.change('+00:30 30m [[B]]');
 const result=reconcileShadowInventory(input(a,b,[a.change('+23:30 1h (30m) [[A]]'),moved]));
 assert.equal(result.created.length,2);
});
test('R011 global: stale inventory, cross-day movement, duplicate edits and unmaterialized requests rejected',()=>{
 const a=fixture(0,'+ 30m [[A]]'),b=fixture(1,'+ 30m [[B]]');
 const change=a.change('+ 1h (30m) [[A]]');
 assert.throws(()=>reconcileShadowInventory(input(a,b,[change],{expectedHeads:[{date:a.day.date,head:a.day.head}]})),/stale or incomplete/);
 assert.throws(()=>reconcileShadowInventory(input(a,b,[{...change,date:b.day.date}])),/unknown, moved or removed/);
 assert.throws(()=>reconcileShadowInventory(input(a,b,[change,change])),/invalid edited group/);
 a.day.body.groups[0].entries[0].record=null;
 a.day.body.groups[0].entries[0].session=null;
 assert.throws(()=>reconcileShadowInventory(input(a,b,[change])),/unmaterialized previous request/);
});
test('R011 global: read-only discovery validates every trusted day, pending revision and partial sync',async()=>{
 const a=fixture(0,'+ 30m [[A]]'),b=fixture(1,'+ 30m [[B]]');
 const {adapter,expectedHeads}=await persisted(a,b);
 const before=[...adapter.files];
 const days=await inspectShadowInventory(adapter,digest,expectedHeads);
 assert.equal(days.length,2);assert.deepEqual([...adapter.files],before);
 await assert.rejects(inspectShadowInventory(adapter,digest,expectedHeads.slice(0,1)),/missing or unexpected day/);
 const day=days[1],store=shadowDayStore(adapter,digest,day.date);
 await store.stage({expectedHead:day.head,groups:day.body.groups,detachedFacts:day.body.detachedFacts});
 await assert.rejects(inspectShadowInventory(adapter,digest,expectedHeads),/pending revision/);
 for(const key of adapter.files.keys())if(key.startsWith('.tempvs/'+day.date+'/'))adapter.files.delete(key);
 await assert.rejects(inspectShadowInventory(adapter,digest,expectedHeads),/missing or unexpected day/);
});
test('R011 global: second scan detects another revision arriving while reading the inventory',async()=>{
 const a=fixture(0,'+ 30m [[A]]'),b=fixture(1,'+ 30m [[B]]');
 const {adapter,expectedHeads}=await persisted(a,b);
 const original=adapter.list;let count=0;
 adapter.list=async dir=>{
  if(dir==='.tempvs'&&++count===2)adapter.files.set('.tempvs/2090-10-12/r-unknown.json','');
  return original(dir);
 };
 await assert.rejects(inspectShadowInventory(adapter,digest,expectedHeads),/missing or unexpected day/);
});

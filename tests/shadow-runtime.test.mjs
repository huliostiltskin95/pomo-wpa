import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {inspectGroupRows} from '../obsidian/group-identity.js';
import {shadowDayStore} from '../obsidian/shadow-day-store.js';
import {shadowGlobalStore} from '../obsidian/shadow-global-store.js';
import {materializeNewShadowSlots} from '../obsidian/shadow-materialization.js';
import {proposeShadowRowEdit} from '../obsidian/shadow-row-edit.js';
import {createShadowRuntime,projectShadowDay,guardLegacyShadowWrite} from '../obsidian/shadow-runtime.js';
import {retrospectiveTotals} from '../obsidian/retrospective.js';
import {registerSummary} from '../obsidian/daily-summary.js';

const date='2090-10-10',groupId='11111111-1111-4111-8111-111111111111',blockId='r011-runtime';
const text='<!-- tempvs-block:'+blockId+' -->\n@Studio = 4h\r\n+09:00 1h (30m) [[A]] <!-- tempvs-group:'+groupId+' -->';
const digest=s=>createHash('sha256').update(s).digest('hex');
const json=x=>JSON.parse(JSON.stringify(x));
const now=new Date(date+'T09:30:00');
function memory(){
 const files=new Map();
 return {files,async list(d){return [...new Set([...files.keys()].filter(k=>k.startsWith(d+'/')).map(k=>k.slice(d.length+1).split('/')[0]))];},
 async read(p){return files.get(p);},async create(p,s){if(files.has(p))throw Error('EEXIST');files.set(p,s);}};
}
async function fixture(){
 const state=normalizeArchive({sessions:[]}),defaults=state.defaults;
 const parsed=inspectGroupRows(text,defaults.simple.areas,defaults);let n=0;
 const plan=prepareDailyPlan({source:parsed.source,date,blockId,state,candidateGrammar:true,now:new Date(date+'T08:00:00'),id:()=> 'cycle-'+(++n)});
 applyDailyPlan(state,plan);
 const groups=json([{id:groupId,entries:state.history.map((record,i)=>({id:record.sessionId,groupId,slot:parsed.rows[0].slots[i],record,session:state.sessions.find(s=>s.id===record.sessionId)}))}]);
 const adapter=memory(),dayStore=shadowDayStore(adapter,digest,date);
 const head=await dayStore.stage({expectedHead:null,allowCreate:true,groups,detachedFacts:[]});
 await dayStore.publish({expectedHead:null,allowCreate:true,revision:head});
 let source=text;
 const store=shadowGlobalStore({adapter,digest,defaults,readSource:async()=>source});
 const root=await store.bootstrap({heads:[{date,head}],retiredIds:[],reservedIds:[]});
 let checkpoint={head:root.head,pending:null};
 const open=(beforeWrite=async()=>{})=>createShadowRuntime({store,readCheckpoint:async()=>checkpoint,writeCheckpoint:async c=>{await beforeWrite(c);checkpoint=c;}});
 return {state,defaults,adapter,store,open,checkpoint:()=>checkpoint,getSource:()=>source,setSource:s=>{source=s;}};
}
const project=(f,day,state=f.state,source=text)=>projectShadowDay({day,source,blockId,state});
const totals=state=>retrospectiveTotals(state,id=>id===blockId?'daily.md':undefined,target=>target+'.md');
test('R011 runtime: verified reader rebuilds history and timer IDs from daily and preserves live observations',async()=>{
 const f=await fixture(),runtime=f.open(),day=await runtime.readDay(date);
 const restored=project(f,day,normalizeArchive({sessions:[],defaults:f.defaults})).state;
 assert.deepEqual(restored.history.map(r=>r.sessionId),['cycle-1','cycle-2']);
 assert.equal(totals(restored).size,0);
 restored.sessions[0].actualSeconds=1200.75;
 restored.sessions[0].noteWork={estimate:1200.75};
 const refresh=project(f,day,restored).state;
 assert.equal(refresh.sessions[0].actualSeconds,1200.75);
 assert.deepEqual(refresh.sessions[0].noteWork,{estimate:1200.75});
 assert.throws(()=>project(f,day,restored,text.replace('1h (30m)','2h (30m)')),/pianificazione non riconciliata/);
 assert.throws(()=>guardLegacyShadowWrite(text),/writer storico/);
});
test('R011 runtime: explicit automatic completion transfers fractional live observations and reconstructs real totals',async()=>{
 const f=await fixture(),s=f.state.sessions[0];
 Object.assign(s,{actualSeconds:1300.75,actualSource:'timer',noteWork:{estimate:1300.75},observedCycles:{123:{work:1300.75,tasks:{}}}});
 const runtime=f.open(),day=await runtime.complete({date,source:text,blockId,state:f.state,sessionId:s.id,seconds:1800,now});
 assert.equal(f.getSource(),text);
 const p=project(f,day),e=p.state.sessions.find(x=>x.id===s.id);
 assert.equal(e.actualSeconds,1300.75);assert.equal(e.completed,true);
 assert.deepEqual(e.noteWork,{estimate:1300.75});
 assert.equal(totals(p.state).get('A.md').get('Studio'),1800);
 assert.equal(registerSummary({budgets:p.budgets},p.records)[0].recorded,1800);
 const reboot=project(f,await f.open().readDay(date),normalizeArchive({sessions:[],defaults:f.defaults})).state;
 assert.equal(totals(reboot).get('A.md').get('Studio'),1800);
 assert.equal(reboot.sessions[0].actualSeconds,1300.75);
});
test('R011 runtime: premature event, changed live assignment and stale daily fail without committing',async()=>{
 const f=await fixture(),s=f.state.sessions[0],root=f.checkpoint().head;
 s.actualSeconds=100;
 const args={date,source:text,blockId,state:f.state,sessionId:s.id,seconds:1800,now:new Date(date+'T09:02:00')};
 await assert.rejects(f.open().complete(args),/no explicit eligible timer completion/);
 s.finished=true;s.linkedNotes=[{path:'B',label:'B'}];
 await assert.rejects(f.open().complete(args),/timer locale divergente/);
 s.linkedNotes=[{path:'A',label:'A'}];f.setSource(text.replace('1h (30m)','2h (30m)'));
 await assert.rejects(f.open().complete(args),/unreconciled planning change/);
 assert.equal(f.checkpoint().head,root);
});
test('R011 runtime: interruption retains explicit checkpoint and recovers before projection',async()=>{
 const f=await fixture(),s=f.state.sessions[0];
 Object.assign(s,{actualSeconds:500.5,finished:true,paused:false});
 const create=f.adapter.create;
 f.adapter.create=async(p,x)=>{if(p.startsWith('.tempvs-global/c-'))throw Error('simulated outage');await create(p,x);};
 const args={date,source:text,blockId,state:f.state,sessionId:s.id,seconds:600,now};
 await assert.rejects(f.open().complete(args),/simulated outage/);
 assert.ok(f.checkpoint().pending);
 await assert.rejects(f.open().readDay(date),/recupero esplicito/);
 f.adapter.create=create;
 await f.open().recover();
 assert.equal(f.checkpoint().pending,null);
 const p=project(f,await f.open().readDay(date));
 assert.equal(totals(p.state).get('A.md').get('Studio'),600);
 assert.equal(p.state.sessions[0].actualSeconds,500.5);assert.equal(f.getSource(),text);
});

test('R011 recovery: orphan after manifest staging requires exact confirmation and preserves source and credits',async()=>{
 const f=await fixture(),s=f.state.sessions[0],root=f.checkpoint().head;
 Object.assign(s,{actualSeconds:500.5,finished:true,paused:false});
 const args={date,source:text,blockId,state:f.state,sessionId:s.id,seconds:600,now};
 await assert.rejects(f.open(async()=>{throw Error('checkpoint unavailable');}).complete(args),/checkpoint unavailable/);
 assert.deepEqual(f.checkpoint(),{head:root,pending:null});
 const runtime=f.open(),before=[...f.adapter.files];
 await assert.rejects(runtime.readDay(date),/pending intent changed/);
 const candidate=await runtime.inspectRecovery();
 assert.equal(candidate.status,'pending');assert.equal(candidate.orphan,true);
 await assert.rejects(runtime.recover(),/conferma esplicita/);
 await assert.rejects(runtime.recover('0'.repeat(64)),/identità del recupero/);
 assert.deepEqual([...f.adapter.files],before);
 f.setSource(text.replace('1h (30m)','2h (30m)'));
 await assert.rejects(runtime.recover(candidate.revision),/daily changed/);
 assert.deepEqual([...f.adapter.files],before);
 f.setSource(text);
 assert.equal(await runtime.recover(candidate.revision),candidate.revision);
 assert.deepEqual(f.checkpoint(),{head:candidate.revision,pending:null});
 assert.equal(await runtime.inspectRecovery(),null);
 const p=project(f,await runtime.readDay(date));
 assert.equal(totals(p.state).get('A.md').get('Studio'),600);
 assert.equal(p.state.sessions[0].actualSeconds,500.5);
 assert.equal(f.getSource(),text);
});
test('R011 recovery: committed successor with lost final checkpoint is adopted exactly once',async()=>{
 const f=await fixture(),s=f.state.sessions[0],root=f.checkpoint().head;
 Object.assign(s,{actualSeconds:500.5,finished:true,paused:false});
 const args={date,source:text,blockId,state:f.state,sessionId:s.id,seconds:600,now};
 await assert.rejects(f.open(async c=>{if(c.pending===null)throw Error('final checkpoint unavailable');}).complete(args),/final checkpoint unavailable/);
 const pending=f.checkpoint().pending;
 assert.ok(pending);assert.equal(f.checkpoint().head,root);
 const runtime=f.open(),before=[...f.adapter.files];
 assert.deepEqual(await runtime.inspectRecovery(),{revision:pending,status:'committed',orphan:false});
 assert.equal(await runtime.recover(),pending);
 assert.deepEqual([...f.adapter.files],before);
 await assert.rejects(runtime.recover(),/nessuna transazione/);
 const p=project(f,await runtime.readDay(date));
 assert.equal(totals(p.state).get('A.md').get('Studio'),600);
});
test('R011 recovery: a committed orphan still needs explicit confirmation',async()=>{
 const f=await fixture(),s=f.state.sessions[0],root=f.checkpoint().head;
 Object.assign(s,{actualSeconds:500.5,finished:true,paused:false});
 const args={date,source:text,blockId,state:f.state,sessionId:s.id,seconds:600,now};
 await assert.rejects(f.open(async()=>{throw Error('checkpoint unavailable');}).complete(args),/checkpoint unavailable/);
 const runtime=f.open(),pending=(await runtime.inspectRecovery()).revision;
 // Simulate another host finishing the exact intent; local checkpoint stays old.
 await f.store.resume(pending);
 assert.deepEqual(f.checkpoint(),{head:root,pending:null});
 assert.deepEqual(await runtime.inspectRecovery(),{revision:pending,status:'committed',orphan:true});
 await assert.rejects(runtime.recover(),/conferma esplicita/);
 assert.equal(await runtime.recover(pending),pending);
 assert.equal(totals(project(f,await runtime.readDay(date)).state).get('A.md').get('Studio'),600);
});

test('R011 materialization: extended row retains completed facts and produces real future timers in one transaction',async()=>{
 const f=await fixture(),s=f.state.sessions[0];
 Object.assign(s,{actualSeconds:1300.75,finished:true,paused:false});
 const runtime=f.open(),completed=await runtime.complete({date,source:text,blockId,state:f.state,sessionId:s.id,seconds:1799,now});
 const original=completed.body.groups[0].entries.map(e=>({record:e.record,session:e.session}));
 const extension=text.replace('1h (30m)','2h (30m)');
 f.setSource(extension);let next=2;
 const p=await f.store.prepare({expectedHead:f.checkpoint().head,now,makeId:()=> 'cycle-'+(++next),materializeNew:true});
 assert.equal(p.already,false);
 const {head}=await f.store.resume(p.revision),day=(await f.store.read(head)).days[0],entries=day.body.groups[0].entries;
 assert.equal(entries.length,4);
 assert.deepEqual(entries.slice(0,2).map(e=>({record:e.record,session:e.session})),original);
 assert.deepEqual(entries.map(e=>e.id),['cycle-1','cycle-2','cycle-3','cycle-4']);
 assert.deepEqual(entries.slice(2).map(e=>[e.record.start,e.record.minutes]),[['10:00',30],['10:30',30]]);
 for(const e of entries.slice(2)){
  assert.equal(e.record.planned,true);assert.ok(!e.record.completed);assert.ok(!e.record.completedSeconds);
  assert.equal(e.session.actualSeconds,0);assert.ok(!e.session.completed);
 }
 const restored=project(f,day,normalizeArchive({sessions:[],defaults:f.defaults}),extension).state;
 assert.equal(restored.sessions.length,4);assert.equal(totals(restored).get('A.md').get('Studio'),1799);
 assert.equal(restored.sessions[0].actualSeconds,1300.75);assert.equal(f.getSource(),extension);
 assert.deepEqual(materializeNewShadowSlots({day,source:extension,defaults:f.defaults}),day);
 assert.equal((await f.store.prepare({expectedHead:head,now,materializeNew:true})).already,true);
});
test('R011 materialization: invalid source, missing block identity or mixed legacy rows never stage a transaction',async()=>{
 const f=await fixture(),head=f.checkpoint().head,before=[...f.adapter.files];
 const extension=text.replace('1h (30m)','2h (30m)');
 for(const source of [extension.replace('<!-- tempvs-block:'+blockId+' -->\n',''),extension+'\n+12:00 30m']){
  f.setSource(source);let n=2;
  await assert.rejects(f.store.prepare({expectedHead:head,now,makeId:()=> 'cycle-'+(++n),materializeNew:true}),/missing verified block identity|mixed or unmatched register/);
  assert.deepEqual([...f.adapter.files],before);
 }
});

test('R010 preview: one lossless source row, no durable IDs, archived completion and live timer intact',async()=>{
 const f=await fixture(),s=f.state.sessions[0];
 Object.assign(s,{actualSeconds:1300.75,finished:true,paused:false});
 const day=await f.open().complete({date,source:text,blockId,state:f.state,sessionId:s.id,seconds:1799,now});
 const current=project(f,day).state;
 current.sessions.find(s=>s.id==='cycle-2').actualSeconds=120;
 const before=json(current),files=[...f.adapter.files],archived=json(day);
 const p=proposeShadowRowEdit({source:text,expectedSource:text,groupId,day,state:current,blockId,now,replacement:'+09:00 2h (30m) [[A]]'});
 assert.equal(p.source,text.replace('1h (30m)','2h (30m)'));
 assert.equal(p.before,'+09:00 1h (30m) [[A]]');
 assert.deepEqual([p.kept,p.created,p.removed],[2,2,0]);
 assert.deepEqual(p.slots.map(e=>[e.start,e.minutes,e.completed,e.new]),[['09:00',30,true,false],['09:30',30,false,false],['10:00',30,false,true],['10:30',30,false,true]]);
 assert.deepEqual(json(current),before);assert.deepEqual(day,archived);assert.deepEqual([...f.adapter.files],files);
 assert.equal(f.getSource(),text);assert.ok(!JSON.stringify(p).includes('preview-r010-'));
});
test('R010 preview: stale source, injected metadata, protected removal and local overlaps are rejected',async()=>{
 const f=await fixture(),day=await f.open().readDay(date),current=project(f,day).state;
 const args={source:text,expectedSource:text,groupId,day,state:current,blockId,now:new Date(date+'T08:00:00')};
 assert.throws(()=>proposeShadowRowEdit({...args,expectedSource:text+' ',replacement:'+09:00 2h'}),/nota è cambiata/);
 assert.throws(()=>proposeShadowRowEdit({...args,replacement:'+09:00 2h\n@Personale = 1h'}),/una sola riga/);
 assert.throws(()=>proposeShadowRowEdit({...args,replacement:'+09:00 2h <!-- tempvs-group:'+groupId+' -->'}),/senza metadati/);
 current.sessions.find(s=>s.id==='cycle-2').actualSeconds=100;
 assert.throws(()=>proposeShadowRowEdit({...args,replacement:'+09:00 30m [[A]]'}),/protected slot/);
 current.sessions.find(s=>s.id==='cycle-2').actualSeconds=0;
 const external=json(current.sessions[1]);
 Object.assign(external,{id:'external',noteBlockId:'external-block',start:'10:00',end:'10:30',timerStartedAt:new Date(date+'T10:00:00').toISOString(),timerEndsAt:new Date(date+'T10:30:00').toISOString()});
 current.sessions.push(external);
 assert.throws(()=>proposeShadowRowEdit({...args,replacement:'+09:00 2h (30m) [[A]]'}),/si sovrappone/);
 assert.equal(f.getSource(),text);
});

test('R011 integrated extension: runtime checkpoint commits once and preserves measured live and completed slots',async()=>{
 const f=await fixture(),s=f.state.sessions[0];
 Object.assign(s,{actualSeconds:1300.75,finished:true,paused:false});
 const runtime=f.open(),completed=await runtime.complete({date,source:text,blockId,state:f.state,sessionId:s.id,seconds:1799,now});
 const current=project(f,completed).state;
 current.sessions.find(s=>s.id==='cycle-2').actualSeconds=120;
 const source=text.replace('1h (30m)','2h (30m)');f.setSource(source);
 let n=2;const args={date,previousSource:text,source,blockId,state:current,now,makeId:()=> 'cycle-'+(++n)};
 const day=await runtime.reconcileExtension(args);
 const p=project(f,day,current,source);
 assert.deepEqual(p.state.sessions.map(s=>s.id),['cycle-1','cycle-2','cycle-3','cycle-4']);
 assert.equal(p.state.sessions[1].actualSeconds,120);
 assert.equal(totals(p.state).get('A.md').get('Studio'),1799);
 assert.equal(f.checkpoint().pending,null);assert.equal(f.getSource(),source);
 const head=f.checkpoint().head;
 assert.equal((await runtime.reconcileExtension({...args,state:p.state})).head,day.head);
 assert.equal(f.checkpoint().head,head);assert.equal(n,4);
});
test('R011 integrated extension: incompatible edits and external overlaps are rejected before intent staging',async()=>{
 const f=await fixture(),runtime=f.open(),current=project(f,await runtime.readDay(date)).state;
 const root=f.checkpoint().head,files=[...f.adapter.files];
 const source=text.replace('1h (30m)','2h (30m)');
 let n=2;const args={date,previousSource:text,blockId,state:current,now:new Date(date+'T08:00:00'),makeId:()=> 'cycle-'+(++n)};
 for(const bad of [text.replace('09:00','08:00'),source.replace('4h','5h'),text.replace('1h (30m)','30m (30m)')]){
  f.setSource(bad);
  await assert.rejects(runtime.reconcileExtension({...args,source:bad}),/non append-only|non supportata/);
  assert.equal(f.checkpoint().head,root);assert.deepEqual([...f.adapter.files],files);
 }
 const ext=json(current.sessions[1]);
 Object.assign(ext,{id:'external',noteBlockId:'external-block',start:'10:00',end:'10:30',timerStartedAt:new Date(date+'T10:00:00').toISOString(),timerEndsAt:new Date(date+'T10:30:00').toISOString()});
 current.sessions.push(ext);f.setSource(source);
 await assert.rejects(runtime.reconcileExtension({...args,source}),/sovrapposta al piano locale/);
 assert.equal(f.checkpoint().head,root);assert.deepEqual([...f.adapter.files],files);
});

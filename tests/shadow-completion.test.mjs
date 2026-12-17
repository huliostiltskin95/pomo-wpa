import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {inspectGroupRows} from '../obsidian/group-identity.js';
import {retrospectiveTotals,expandCompletedRows} from '../obsidian/retrospective.js';
import {registerPlan} from '../obsidian/daily-register.js';
import {recordedShares} from '../obsidian/shared-sessions.js';
import {shadowDayStore} from '../obsidian/shadow-day-store.js';
import {proposeShadowCompletion,shadowCompletionStore} from '../obsidian/shadow-completion.js';

const date='2090-10-10',groupId='11111111-1111-4111-8111-111111111111',blockId='r011-complete';
const source='@Studio = 4h\r\n+09:00 2h (30m) [[A|Titolo]] <!-- tempvs-group:'+groupId+' -->';
const digest=s=>createHash('sha256').update(s).digest('hex');
const json=x=>JSON.parse(JSON.stringify(x));
function fixture(){
 const state=normalizeArchive({sessions:[]}),defaults=state.defaults;
 const parsed=inspectGroupRows(source,defaults.simple.areas,defaults);
 let n=0;
 const plan=prepareDailyPlan({source:parsed.source,date,blockId,state,candidateGrammar:true,now:new Date(date+'T08:00:00'),id:()=> 'cycle-'+(++n)});
 applyDailyPlan(state,plan);
 Object.assign(state.sessions[0],{finished:true,paused:false,actualSeconds:1300,actualSource:'timer',noteWork:{estimate:1300},observedCycles:[{work:1300}]});
 const entries=state.history.map((record,i)=>({id:record.sessionId,groupId,slot:parsed.rows[0].slots[i],record,session:state.sessions.find(s=>s.id===record.sessionId)}));
 return {defaults,state,parsed,body:json({schema:1,date,parent:null,groups:[{id:groupId,entries}],detachedFacts:[]})};
}
const request=(f,extra={})=>({body:f.body,source,defaults:f.defaults,groupId,sessionId:'cycle-1',seconds:1799,...extra});
const totals=history=>retrospectiveTotals({history},id=>id===blockId?'daily.md':undefined,target=>target+'.md');
function memory(){
 const files=new Map();
 return {files,async list(d){return [...files.keys()].filter(k=>k.startsWith(d+'/')).map(k=>k.slice(d.length+1));},
  async read(p){return files.get(p);},async create(p,s){if(files.has(p))throw Error('EEXIST');files.set(p,s);}};
}
async function persisted(configure=()=>{}){
 const f=fixture(),adapter=memory(),store=shadowDayStore(adapter,digest,date);
 configure(f);
 const head=await store.stage({expectedHead:null,allowCreate:true,groups:f.body.groups,detachedFacts:[]});
 await store.publish({expectedHead:null,allowCreate:true,revision:head});
 let text=source;
 const open=()=>shadowCompletionStore({adapter,digest,date,readSource:async()=>text,defaults:f.defaults});
 const prepare=()=>open().prepare({expectedHead:head,source,groupId,sessionId:'cycle-1',seconds:1799});
 return {...f,adapter,store,head,open,prepare,setSource:s=>{text=s;},getSource:()=>text};
}
test('R011 completion: same gross credit as real legacy writer, exact measured state and siblings preserved',()=>{
 const f=fixture(),before=structuredClone(f.body),result=proposeShadowCompletion(request(f));
 const entries=result.body.groups[0].entries,e=entries[0];
 assert.equal(e.record.completedSeconds,1799);assert.equal(e.session.actualSeconds,1300);
 assert.deepEqual(e.session.noteWork,{estimate:1300});assert.deepEqual(e.session.observedCycles,[{work:1300}]);
 assert.deepEqual(entries.slice(1),before.groups[0].entries.slice(1));
 assert.deepEqual(e.slot,before.groups[0].entries[0].slot);
 const expanded=expandCompletedRows({source:f.parsed.source,date},f.state.history,f.state.sessions,new Map([['cycle-1',1799]]));
 const legacy=registerPlan({source:expanded,date,blockId,state:f.state,id:()=>assert.fail('unexpected ID'),candidateGrammar:true});
 assert.notEqual(expanded,f.parsed.source);
 assert.deepEqual(totals(entries.map(x=>x.record)),totals(legacy.records));
 assert.equal(totals(entries.map(x=>x.record)).get('A.md').get('Studio'),1799);
 assert.deepEqual(f.body,before);
 assert.equal(proposeShadowCompletion(request(f,{body:result.body})).already,true);
 assert.throws(()=>proposeShadowCompletion(request(f,{body:result.body,seconds:1800})),/completed fact differs/);
});
test('R011 completion: invalid finished state, changed source, mismatched attribution and overcredit fail closed',()=>{
 const f=fixture();
 for(const extra of [{sessionId:'cycle-2'},{seconds:1801},{seconds:-1},{source:source.replace('2h','3h')}])assert.throws(()=>proposeShadowCompletion(request(f,extra)));
 f.body.groups[0].entries[0].record.members=[];
 assert.throws(()=>proposeShadowCompletion(request(f)),/record\/timer attribution differs/);
});
test('R011 completion: durable intent and replay complete one cycle without changing a byte of the daily',async()=>{
 const f=await persisted(),{intentId}=await f.prepare();
 assert.equal((await f.store.inspect({expectedHead:f.head})).status,'ready');
 const result=await f.open().resume(intentId);
 assert.equal(f.getSource(),source);
 assert.equal(result.body.groups[0].entries.filter(e=>e.record.completed).length,1);
 const replay=await f.open().resume(intentId);
 assert.equal(replay.head,result.head);assert.equal(replay.replayed,true);
 assert.equal(f.adapter.files.size,5);
 assert.equal(totals(replay.body.groups[0].entries.map(x=>x.record)).get('A.md').get('Studio'),1799);
});
test('R011 completion: lost marker acknowledgement recovers after reopening without duplicate credit',async()=>{
 const f=await persisted(),{intentId}=await f.prepare(),create=f.adapter.create;
 f.adapter.create=async(p,s)=>{await create(p,s);if(p.includes('/c-'))throw Error('lost acknowledgement');};
 await assert.rejects(f.open().resume(intentId),/lost acknowledgement/);
 f.adapter.create=create;
 const result=await f.open().resume(intentId);
 assert.equal(result.replayed,true);assert.equal(f.adapter.files.size,5);assert.equal(f.getSource(),source);
});
test('R011 completion: changed daily after staging is not overwritten; exact source recovery explicit',async()=>{
 const f=await persisted(),{intentId}=await f.prepare(),create=f.adapter.create;
 f.adapter.create=async(p,s)=>{await create(p,s);if(p.includes('/r-'))f.setSource(source.replace('2h','3h'));};
 await assert.rejects(f.open().resume(intentId),/daily changed/);
 assert.equal((await f.store.inspect({expectedHead:f.head})).status,'pending');
 assert.equal(f.getSource(),source.replace('2h','3h'));
 f.adapter.create=create;f.setSource(source);
 const result=await f.open().resume(intentId);
 assert.equal(result.body.groups[0].entries[0].record.completedSeconds,1799);
 assert.equal(f.getSource(),source);
});
test('R011 completion: competing intents cannot silently replace a pending revision',async()=>{
 const f=await persisted(),{intentId}=await f.prepare();
 const other=await f.open().prepare({expectedHead:f.head,source,groupId,sessionId:'cycle-1',seconds:1800});
 assert.notEqual(intentId,other.intentId);
 const create=f.adapter.create;
 f.adapter.create=async(p,s)=>{if(p.includes('/c-'))throw Error('marker failed');await create(p,s);};
 await assert.rejects(f.open().resume(intentId),/marker failed/);
 f.adapter.create=create;
 await assert.rejects(f.open().resume(other.intentId),/different pending revision/);
 const result=await f.open().resume(intentId);
 assert.equal(result.body.groups[0].entries[0].record.completedSeconds,1799);
});

const task=(path,seconds,extra={})=>({path,label:path,seconds,...extra});
function assign(f,members,recordExtra={},sessionExtra={}){
 const e=f.body.groups[0].entries[0];
 Object.assign(e.record,{members:structuredClone(members),locked:true,...recordExtra});
 Object.assign(e.session,{members:structuredClone(members),locked:true,...sessionExtra});
 return e;
}
function parity(f,seconds=1799){
 const before=structuredClone(f.body),result=proposeShadowCompletion(request(f,{seconds}));
 const entries=result.body.groups[0].entries,e=entries[0];
 const records=before.groups[0].entries.map(x=>x.record),sessions=before.groups[0].entries.map(x=>x.session);
 const expanded=expandCompletedRows({source:f.parsed.source,date},records,sessions,new Map([[e.id,seconds]]));
 const legacy=registerPlan({source:expanded,date,blockId,state:{defaults:f.defaults,history:records,sessions},id:()=>assert.fail('unexpected ID'),candidateGrammar:true});
 const fact=legacy.records.find(x=>x.sessionId===e.id);
 assert.deepEqual(recordedShares(e.record,seconds),recordedShares(fact,seconds));
 assert.deepEqual(totals(entries.map(x=>x.record)),totals(legacy.records));
 assert.deepEqual(entries.slice(1),before.groups[0].entries.slice(1));
 assert.deepEqual(e.slot,before.groups[0].entries[0].slot);
 assert.deepEqual(f.body,before);
 return e;
}
test('R011 attribution: explicit and automatic shares retain integer rounding and task identities',()=>{
 const f=fixture(),members=[task('B#^one',600),task('C#^two',null)];
 assign(f,members);
 const e=parity(f),{shares,residual}=recordedShares(e.record,1799);
 assert.deepEqual(shares.map(x=>[x.path,x.share]),[['B#^one',600],['C#^two',1199]]);
 assert.equal(residual,0);
 assert.deepEqual(e.record.members,members);
 assert.equal(e.session.actualSeconds,1300);
 assert.equal(totals([e.record]).get('B.md').get('Studio'),600);
 assert.equal(totals([e.record]).get('C.md').get('Studio'),1199);
 assert.equal(totals([e.record]).has('A.md'),false);
});
test('R011 attribution: unassigned residual remains on the linked note, zero completion gives no credit',()=>{
 const f=fixture();
 assign(f,[task('B#^one',400),task('C#^two',500)]);
 const e=parity(f,1500),{shares,residual}=recordedShares(e.record,1500);
 assert.deepEqual(shares.map(x=>x.share),[333,417]);assert.equal(residual,750);
 assert.equal(totals([e.record]).get('A.md').get('Studio'),750);
 assert.equal(totals([parity(f,0).record]).size,0);
});
test('R011 attribution: continuous sequence preserves observed shares, raw timer state and residual work',()=>{
 const f=fixture(),members=[task('B#^one',500),task('C#^two',700)];
 const sequenceState={index:1,credited:[500,600],paths:members.map(x=>x.path),hold:false};
 assign(f,members,{continuous:true,pauseMode:'on'},{continuous:true,sequenceState});
 const e=parity(f);
 assert.equal(e.record.actualWorkSeconds,1300);
 assert.deepEqual(e.record.members.map(x=>x.actualSeconds),[500,600]);
 assert.deepEqual(e.session.sequenceState,sequenceState);
 assert.equal(recordedShares(e.record,1799).residual,200);
 assert.equal(totals([e.record]).get('A.md').get('Studio'),200);
});
test('R011 attribution: finalized cycle ledger retains saved observations and attributes only newly observed work',()=>{
 const f=fixture(),members=[task('B#^one',500),task('C#^two',700)];
 const end1=+new Date(date+'T09:10:00'),end2=+new Date(date+'T09:25:00');
 const saved=[{end:end1,work:400,tasks:[{path:'B#^one',label:'B#^one',seconds:250}],note:{path:'A',label:'Titolo'}}];
 const observedCycles={[end1]:{work:400,tasks:{}},[end2]:{work:900,tasks:{c:{path:'C#^two',label:'C#^two',seconds:600}}}};
 assign(f,members,{cycleAttributions:structuredClone(saved)},{cycleAttributions:structuredClone(saved),observedCycles});
 const e=parity(f);
 assert.equal(e.record.actualWorkSeconds,1300);
 assert.deepEqual(e.record.cycleAttributions[0],saved[0]);
 assert.equal(e.record.cycleAttributions[1].work,900);
 assert.deepEqual(recordedShares(e.record,1799).shares.map(x=>[x.path,x.share]),[['B#^one',250],['C#^two',600]]);
 assert.equal(totals([e.record]).get('A.md').get('Studio'),450);
 assert.deepEqual(e.session.observedCycles,observedCycles);
 assert.deepEqual(e.session.cycleAttributions,e.record.cycleAttributions);
});
test('R011 attribution: duplicate task, excessive allocation and changed timer assignments rejected',()=>{
 for(const members of [[task('B#^one',600),task('B#^one',null)],[task('B#^one',1801)]]){
  const f=fixture();assign(f,members);const before=structuredClone(f.body);
  assert.throws(()=>proposeShadowCompletion(request(f)));assert.deepEqual(f.body,before);
 }
 const f=fixture(),e=assign(f,[task('B#^one',600)]);
 e.session.members[0].seconds=700;
 assert.throws(()=>proposeShadowCompletion(request(f)),/record\/timer attribution differs/);
});
test('R011 attribution: durable replay preserves exact task allocation without rewriting daily or duplicate credit',async()=>{
 const f=await persisted(f=>assign(f,[task('B#^one',600),task('C#^two',null)]));
 const {intentId}=await f.prepare(),result=await f.open().resume(intentId),replay=await f.open().resume(intentId);
 assert.equal(replay.head,result.head);assert.equal(replay.replayed,true);assert.equal(f.getSource(),source);
 assert.deepEqual(replay.body,result.body);
 const e=replay.body.groups[0].entries[0];
 assert.deepEqual(recordedShares(e.record,1799).shares.map(x=>x.share),[600,1199]);
 assert.equal(f.adapter.files.size,5);
});

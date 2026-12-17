import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {inspectGroupRows} from '../obsidian/group-identity.js';
import {shadowDayStore} from '../obsidian/shadow-day-store.js';
import {shadowGlobalStore} from '../obsidian/shadow-global-store.js';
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
 const open=()=>createShadowRuntime({store,readCheckpoint:async()=>checkpoint,writeCheckpoint:async c=>{checkpoint=c;}});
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

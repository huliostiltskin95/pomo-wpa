import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {creditedWork} from '../obsidian/daily-register.js';
import {parseTask,taskTarget} from '../obsidian/task-syntax.js';
import {splitCredit,fileCredits,readMembers,withMembers,distributeParts,recordedShares,individualTaskShares} from '../obsidian/shared-sessions.js';
import {assertCompatible,memberEdit} from '../obsidian/session-edit.js';
import {alternate,propose,applyOrder} from '../obsidian/alternate.js';

const member=(file,id,seconds=null)=>({path:file+'.md#^'+id,label:'⌚ '+id,seconds});
const a=member('X','a',300),b=member('X','b',600),c=member('Y','c',900);
const auto=[a,b,c].map(m=>({...m,seconds:null}));
const base='- [[X.md]] @30m +09:00 -30m @Studio';
const src=withMembers(base,'slot',[a,b,c]);
const day='2090-10-10';
function fixture(source){
 const state=normalizeArchive({sessions:[]}),bindings={d:{source,date:day,path:day+'.md'}};
 const plugin={state,config:state.defaults.simple,taskSync:{resolve:taskTarget,files:new Map(),areas:()=>[{name:'Studio'}]}};
 const daily=plugin.daily={plugin,bindings,queue:fn=>fn(),protectedBlocks:()=>[],context:async()=>({block:{source:bindings.d.source}}),
  commit:async plan=>{applyDailyPlan(state,plan);bindings.d.source=plan.source;}};
 const plan=prepareDailyPlan({source,date:day,state,blockId:'d'});
 applyDailyPlan(state,plan);
 return {plugin,state,bindings,daily};
}
test('one task, equal shares, mixed estimates, remainder and overflow',()=>{
 assert.deepEqual(splitCredit(1800,auto.slice(0,1)).shares.map(m=>m.share),[1800]);
 assert.deepEqual(splitCredit(1800,auto).shares.map(m=>m.share),[600,600,600]);
 assert.deepEqual(splitCredit(1800,[{...a,seconds:360},...auto.slice(1)]).shares.map(m=>m.share),[360,720,720]);
 assert.equal(splitCredit(1800,[a,b]).residual,900);
 assert.throws(()=>splitCredit(600,[a,b]),/Capacità insufficiente/);
 assert.equal(a.seconds,300);assert.equal(b.seconds,600);
 for(let total=0;total<1000;total++){
  const {shares,residual}=splitCredit(total,auto);assert.equal(shares.reduce((s,m)=>s+m.share,residual),total);
  assert.ok(shares[0].share>=shares[2].share&&shares[0].share-shares[2].share<=1);
 }
});


test('area alternation limits continuous work, keeps duration and supports undo',async()=>{
 const source='@Studio = 2h\n+09:00 2h\n@Lavoro = 1h\n+11:00 1h\n@Personale = 1h\n+12:00 1h';
 const {plugin,daily,bindings,state}=fixture(source);
 const plan=propose(plugin,day);assert.deepEqual(plan.exceptions,[]);assert.ok(plan.changes.length);
 await applyOrder(daily,plan);
 const order=state.sessions.slice().sort((a,b)=>a.start.localeCompare(b.start)).map(s=>s.area);
 assert.equal(order.length,8);assert.ok(order.every((a,i)=>i<2||a!==order[i-1]||a!==order[i-2]));
 assert.equal(state.history.reduce((sum,r)=>sum+r.minutes,0),240);
 await applyOrder(daily,daily.lastAutoOrder,true);assert.equal(bindings.d.source,source);
});
test('area alternation respects fixed, measured and locked cycles',()=>{
 const source='@Studio = 2h\n+09:00 2h\n@Lavoro = 1h\n+11:00 1h\nGoogle Calendar · 09:00–09:30 · Viaggio';
 const {plugin,state}=fixture(source);
 state.sessions[1].finished=true;state.sessions[2].actualSeconds=120;state.history[3].locked=true;
 const plan=propose(plugin,day);assert.equal(plan.changes.length,0);assert.ok(plan.exceptions.length);
});
test('area alternation preserves explicit canonical cycle boundaries and reports infeasible limits',async()=>{
 const source='@Studio = 2h\n+09:00 90m (90m)\n@Lavoro = 30m\n+10:30 30m';
 const {plugin,daily,state}=fixture(source);
 const plan=propose(plugin,day,true);assert.ok(!plan.changes.some(c=>c.split));assert.ok(plan.exceptions.length);if(plan.changes.length)await applyOrder(daily,plan);
 assert.equal(state.history.reduce((n,r)=>n+r.minutes,0),120);
 assert.equal(state.history.filter(r=>r.area==='Studio').reduce((n,r)=>n+r.minutes,0),90);
});

test('recorded task shares survive daily completion and never exceed recorded gross',()=>{
 const src=withMembers('@Studio = 1h\n+09:00 30m done=900s','completed',[a,b]);
 const {state}=fixture(src);
 const row=state.history[0];
 assert.equal(row.completedSeconds,900);
 assert.equal(row.members.length,2);
 const {shares,residual}=recordedShares(row,900);
 assert.deepEqual(shares.map(s=>s.share),[150,300]);assert.equal(residual,450);
});

test('individual heading credits distinguish modes and historical evidence',()=>{
 const ordinary={...a,share:60};
 const routine={...b,share:60};
 const row={
  minutes:5,completed:true,completedSeconds:120,actualWorkSeconds:120,
  linkedNotes:[{path:'X#Focus',label:'Focus'}],
  cycleAttributions:[{
   end:1000,work:120,note:{path:'X#Focus',label:'Focus'},
   tasks:[ordinary,routine].map(m=>({path:m.path,label:m.label,seconds:m.share})),
   headingTiming:{
    wallMs:120000,suspendedMs:0,waitingMs:0,breakMs:0,budget:300,
    segments:[
     {path:a.path,label:a.label,seconds:300,elapsed:60,actual:60,mode:'ordinary'},
     {path:b.path,label:b.label,seconds:600,elapsed:60,actual:60,mode:'routine'}
    ]
   }
  }]
 };
 assert.deepEqual(individualTaskShares(row,120).map(m=>m.path),[b.path]);
 assert.equal(recordedShares(row,120).shares.length,2);
 assert.equal(fileCredits(row,120).reduce((n,m)=>n+m.seconds,0),120);

 const legacy=JSON.parse(JSON.stringify(row));
 for(const s of legacy.cycleAttributions[0].headingTiming.segments)delete s.mode;
 assert.deepEqual(individualTaskShares(legacy,120),[]);

 const proven={...legacy,continuous:true,pauseMode:'off',
  members:[a,b].map(m=>({...m,noBreak:true}))};
 assert.equal(individualTaskShares(proven,120).length,2);

 const invalid=JSON.parse(JSON.stringify(row));
 invalid.cycleAttributions[0].headingTiming.segments[0].mode='unknown';
 assert.throws(()=>individualTaskShares(invalid,120),/Tempi della sessione/);
});

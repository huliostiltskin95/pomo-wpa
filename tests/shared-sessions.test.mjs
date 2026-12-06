import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {creditedWork} from '../obsidian/daily-register.js';
import {parseTask,taskTarget} from '../obsidian/task-syntax.js';
import {splitCredit,fileCredits,readMembers,withMembers,distributeParts} from '../obsidian/shared-sessions.js';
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
test('daily restart, file and area accounting, main-note residual, lone task syntax',()=>{
 const parsed=parseTask('- [ ] T ⌚️2x30m=5m +12:30 @Studio');
 assert.equal(parsed.seconds,300);assert.equal(parsed.title,'T');assert.equal(parsed.area,'Studio');
 assert.equal(parseTask('- [ ] T ⌚️2x30m=5s').seconds,5);
 assert.equal(parseTask('- [ ] T ⌚️2x30m=0m').error!==undefined,true);
 assert.equal(parseTask('- [ ] T ⌚️2x30m').seconds,null);
 for(const source of [src,withMembers(base,'slot',[a,b]),withMembers(base.replace('[[X.md]] ',''),'slot',[a])]){
  const {state}=fixture(source),record=state.history[0];
  const totals=creditedWork(state,x=>x,()=>'daily',new Map(),{dailyOnly:true});
  assert.equal(record.minutes,30);assert.equal(record.sessionId,'slot');
  assert.equal(state.history.length,1);assert.equal(state.sessions.length,1);
  if(record.members.length===3)assert.deepEqual([...totals],[['X.md',900],['Y.md',900]]);
  else assert.equal(totals.get('X.md'),record.members.length===2?1800:300);
  assert.deepEqual(fixture(source).state.history[0].members,record.members);
 }
});
test('atomic batch assignment, transfer, reorder, removal and conflict checks',async()=>{
 const {plugin,daily,state,bindings}=fixture('Studio\n09:00 2x30m [[X.md]]');
 const [first,second]=state.history.map(r=>r.sessionId);
 const edit=fn=>memberEdit(daily,'d',bindings.d.source,fn);
 await edit(update=>update(first,d=>d.members.push(a,b,c)));
 assert.deepEqual(state.history[0].members,[a,b,c]);
 const total=()=>state.history.reduce((s,r)=>s+r.minutes,0);
 assert.equal(total(),60);
 await edit(update=>{update(first,d=>d.members.pop());update(second,d=>d.members.push(c));});
 await edit(update=>update(first,d=>d.members.reverse()));
 assert.deepEqual(state.history[0].members,[b,a]);
 const before=bindings.d.source;
 await assert.rejects(edit(update=>{update(first,d=>d.members.pop());update(second,d=>d.members.push({...a,seconds:1800}));}),/Capacità/);
 assert.equal(bindings.d.source,before);
 await edit(update=>update(first,d=>d.members.splice(0)));
 assert.equal(state.sessions.length,2);assert.equal(state.history[0].sessionId,first);
 const row=state.history[1];
 assert.doesNotThrow(()=>assertCompatible(plugin,row,[a],{path:'Y.md',area:'Studio'}));
 assert.doesNotThrow(()=>assertCompatible(plugin,row,[a],{path:'X.md'}));
 assert.throws(()=>assertCompatible(plugin,row,[a],{path:'X.md',area:'Lavoro'}),/Conflitto/);
 plugin.taskSync.areas=()=>[{name:'Lavoro'}];
 assert.throws(()=>assertCompatible(plugin,{...row,linkedNotes:[]},[a],{path:'Z.md'}),/area o il file/);
 await edit(update=>update(first,d=>d.members.push(c)));
 assert.equal(state.history.filter(r=>r.members.some(m=>m.path===c.path)).length,2);
});
test('60-minute blocks, stable order and undo on the real day source',async()=>{
 const source='Studio\n09:00 4x30m [[A]]\n11:00 2x30m [[B]]\n12:00 2x30m [[C]]';
 const {plugin,daily,bindings,state}=fixture(source);
 const plan=propose(plugin,day);
 assert.deepEqual(plan.exceptions,[]);assert.ok(plan.changes.length);
 await applyOrder(daily,plan);
 const order=state.sessions.slice().sort((a,b)=>a.start.localeCompare(b.start)).map(s=>s.linkedNotes[0].path).join('');
 assert.equal(order,'AABBAACC');
 assert.equal(state.history.reduce((sum,r)=>sum+r.minutes,0),240);
 await applyOrder(daily,daily.lastAutoOrder,true);assert.equal(bindings.d.source,source);
});
test('fixed, active, complete, locked and composite sessions; infeasible limits',()=>{
 const source='Studio\n09:00 4x30m [[A]]\nLavoro\n11:00 2x30m [[B]]\nGoogle Calendar · 09:00–09:30 · Viaggio';
 const {plugin,state}=fixture(source);
 state.sessions[1].finished=true;state.sessions[2].actualSeconds=120;
 const locked=state.history[3];locked.locked=true;
 const plan=propose(plugin,day);assert.equal(plan.changes.length,0);assert.ok(plan.exceptions.length);
 const {plugin:p}=fixture(src+'\n'+withMembers(base.replace('09:00','09:30'),'s2',[b,c])+'\n'+withMembers(base.replace('09:00','10:00'),'s3',[a,c])+'\n- [[Z]] @30m +10:30 -30m @Lavoro');
 const shared=propose(p,day);assert.ok(shared.changes.length);assert.equal(shared.exceptions.length,0);
});
test('long sessions split without changing file totals, persisted portions and dependencies',async()=>{
 const source=withMembers('- [[Main]] @90m +09:00 -30m @Studio','long',[a,{...c,seconds:null}])+'\n- [[Z]] @30m +10:30 -30m @Studio';
 const {plugin,daily,state}=fixture(source);
 const totals=()=>[...creditedWork(state,x=>x,()=>'daily',new Map(),{dailyOnly:true})].sort();
 const before=totals(),plan=propose(plugin,day,true);
 assert.ok(plan.changes.some(c=>c.split));await applyOrder(daily,plan);
 assert.deepEqual(totals(),before);assert.equal(state.history.length,4);
 assert.ok(state.history.some(r=>r.members?.some(m=>m.portion)));
 const m=1800000;
 const items=['a','a','a','b'].map((key,i)=>({keys:[key],ids:i===2?['pre']:[],deps:i===3?['pre']:[],start:i*m,ms:m,priority:2}));
 assert.deepEqual(alternate(items).placed.map(x=>x.keys[0]),['a','a','a','b']);
});

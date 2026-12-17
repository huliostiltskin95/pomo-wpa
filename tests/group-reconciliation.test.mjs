import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {retrospectiveTotals} from '../obsidian/retrospective.js';
import {inspectGroupRows} from '../obsidian/group-identity.js';
import {reconcileGroup} from '../obsidian/group-reconciliation.js';

const date='2090-10-10',groupId='00000000-0000-4000-8000-000000000001',blockId='r011-group';
const marker=' <!-- tempvs-group:'+groupId+' -->',clock=t=>new Date(date+'T'+t);
const source=row=>'@Studio = 8h\n'+row+marker;
function fixture(row='+09:00 2h (30m) [[A|Titolo]]'){
 const state=normalizeArchive({sessions:[]});let n=0;
 const read=text=>inspectGroupRows(text,state.defaults.simple.areas,state.defaults);
 const original=read(source(row)),previous=original.rows[0];
 const plan=prepareDailyPlan({source:original.source,date,blockId,state,candidateGrammar:true,now:clock('08:00:00'),id:()=> 'old-'+(++n)});
 applyDailyPlan(state,plan);
 const entries=state.history.map(record=>({id:record.sessionId,groupId,record,session:state.sessions.find(s=>s.id===record.sessionId)||null}));
 return {state,previous,entries,read};
}
function complete(entry,seconds,actual){
 const {record:r,session:s}=entry;
 delete r.planned;Object.assign(r,{completed:true,completedSeconds:seconds,measured:true});
 Object.assign(s,{completed:true,completedSeconds:seconds,actualSeconds:actual,finished:true,paused:false,actualSource:'timer',noteWork:{estimate:actual},observedCycles:[{work:actual}]});
}
function execute(f,row,time='08:00:00',extra={}){
 let n=0;
 return reconcileGroup({previous:f.previous,next:f.read(source(row)).rows[0],entries:f.entries,date,now:clock(time),makeId:()=> 'new-'+(++n),...extra});
}
const totals=history=>retrospectiveTotals({history},id=>id===blockId?'daily.md':undefined,target=>target+'.md');
test('R011 reconciliation: 2h to 3h preserves two completions and active timer exactly, adds only future slots',()=>{
 const f=fixture();
 complete(f.entries[0],1799,1200);complete(f.entries[1],1800,1300);
 Object.assign(f.entries[2].session,{paused:true,actualSeconds:240,actualSource:'timer',sequenceState:{index:0},noteWork:{estimate:240}});
 const before=structuredClone(f.state);
 const result=execute(f,'+09:00 3h (30m) [[A|Titolo]]','10:10:00');
 assert.equal(result.entries.length,6);
 assert.deepEqual(result.kept,['old-1','old-2','old-3','old-4']);
 assert.deepEqual(result.created,['new-1','new-2']);assert.deepEqual(result.removed,[]);
 for(let i=0;i<4;i++){assert.deepEqual(result.entries[i].record,f.entries[i].record);assert.deepEqual(result.entries[i].session,f.entries[i].session);}
 assert.ok(result.entries.slice(4).every(e=>e.record===null&&e.session===null));
 assert.deepEqual(totals(result.entries.flatMap(e=>e.record?[e.record]:[])),totals(f.state.history));
 assert.equal(totals(f.state.history).get('A.md').get('Studio'),3599);
 assert.deepEqual(f.state,before);
 result.entries[0].session.noteWork.estimate=0;assert.equal(f.entries[0].session.noteWork.estimate,1200);
});
test('R011 reconciliation: shrink future tail, reject shrink through active slot and keep measured seconds',()=>{
 const f=fixture();
 complete(f.entries[0],1799,1200);Object.assign(f.entries[1].session,{paused:true,actualSeconds:60});
 const before=structuredClone(f.state);
 const reduced=execute(f,'+09:00 1h (30m) [[A|Titolo]]','09:40:00');
 assert.deepEqual(reduced.removed,['old-3','old-4']);
 assert.deepEqual(reduced.kept,['old-1','old-2']);
 assert.throws(()=>execute(f,'+09:00 30m [[A|Titolo]]','09:40:00',{makeId:()=>assert.fail('preflight must reject')}),/protected slot old-2/);
 for(const row of ['+08:30 2h (30m) [[A|Titolo]]','+09:00 2h (40m) [[A|Titolo]]','+09:00 2h (30m) [[B]]']){
  assert.throws(()=>execute(f,row,'09:40:00'),/protected slot/);
 }
 assert.deepEqual(f.state,before);
});
test('R011 reconciliation: only future slots can shift and regroup; expired plans never gain credit',()=>{
 const f=fixture();
 const future=execute(f,'+09:30 2h (30m) [[A|Titolo]]');
 assert.deepEqual(future.kept,['old-2','old-3','old-4']);
 assert.deepEqual(future.created,['new-1']);assert.deepEqual(future.removed,['old-1']);
 assert.equal(totals(f.state.history).size,0);
 const elapsed=execute(f,'+09:00 3h (30m) [[A|Titolo]]','09:45:00');
 assert.equal(elapsed.entries[0].record.completed,undefined);
 assert.equal(totals(elapsed.entries.flatMap(e=>e.record?[e.record]:[])).size,0);
 assert.throws(()=>execute(f,'+08:30 2h (30m) [[A|Titolo]]','08:45:00'),/new slot would start/);
});
test('R011 reconciliation: row position is irrelevant, unclocked identical slots stay group-local',()=>{
 const f=fixture('+ 1h (30m) [[A]]');
 const next=f.read('@Studio = 8h\n\n+ 2h (30m) [[A]]'+marker).rows[0];
 const result=execute(f,'+ 2h (30m) [[A]]','08:00:00',{next});
 assert.deepEqual(result.kept,['old-1','old-2']);assert.deepEqual(result.created,['new-1','new-2']);
 assert.equal(result.entries[0].slot.sourceRow,2);
 assert.throws(()=>execute(f,'+ 2h (30m) [[A]]','08:00:00',{next:{...next,id:'different'}}),/group identity/);
});
test('R011 reconciliation: exact replay, foreign ID collisions and incomplete inventory fail closed',()=>{
 const f=fixture();
 const before=structuredClone(f.state);
 const replay=execute(f,'+09:00 2h (30m) [[A|Titolo]]','08:00:00',{makeId:()=>assert.fail('no allocation on replay')});
 assert.deepEqual(replay.kept,['old-1','old-2','old-3','old-4']);assert.deepEqual(replay.created,[]);assert.deepEqual(replay.removed,[]);
 assert.throws(()=>execute(f,'+09:00 3h (30m) [[A|Titolo]]','08:00:00',{reservedIds:['new-1']}),/duplicate generated/);
 assert.throws(()=>execute(f,'+09:00 3h (30m) [[A|Titolo]]','08:00:00',{entries:f.entries.slice(1)}),/incomplete previous binding/);
 assert.throws(()=>execute(f,'+09:00 3h (30m) [[A|Titolo]]','08:00:00',{reservedIds:['old-1']}),/duplicate session identity/);
 assert.deepEqual(f.state,before);
});
test('R011 reconciliation: midnight uses actual parser bounds; moved individual exception is not overwritten',()=>{
 const f=fixture('+23:30 1h (30m) [[A]]');
 const r=execute(f,'+23:30 1h30m (30m) [[A]]');
 assert.equal(r.entries[1].slot.dayOffset,1);assert.equal(r.entries[2].slot.start,'00:30');
 assert.deepEqual(r.kept,['old-1','old-2']);
 const s=f.entries[1].session;
 s.timerEndsAt=new Date(+new Date(s.timerEndsAt)+60000).toISOString();
 assert.throws(()=>execute(f,'+23:30 1h30m (30m) [[A]]'),/individual exception/);
});

test('R011 reconciliation: future individual assignments and pause exceptions are never silently removed',()=>{
 const f=fixture();
 f.entries[2].session.linkedNotes=[{path:'B',label:'B'}];
 const before=structuredClone(f.state);
 assert.throws(()=>execute(f,'+09:00 1h (30m) [[A|Titolo]]'),/protected slot old-3/);
 const kept=execute(f,'+09:00 3h (30m) [[A|Titolo]]');
 assert.deepEqual(kept.entries[2].session,f.entries[2].session);
 f.entries[3].session.breakEnabled=false;
 assert.throws(()=>execute(f,'+09:00 1h30m (30m) [[A|Titolo]]'),/protected slot old-4/);
 assert.equal(f.entries[2].session.linkedNotes[0].path,'B');
 assert.deepEqual(f.state.history,before.history);
});
test('R011 reconciliation: finished but not recorded timer remains intact with no inferred credit',()=>{
 const f=fixture();
 Object.assign(f.entries[0].session,{finished:true,actualSeconds:1300,actualSource:'timer',observedCycles:[{work:1300}]});
 const r=execute(f,'+09:00 3h (30m) [[A|Titolo]]','09:31:00');
 assert.deepEqual(r.entries[0].session,f.entries[0].session);
 assert.equal(totals(r.entries.flatMap(e=>e.record?[e.record]:[])).size,0);
 assert.throws(()=>execute(f,'+09:30 2h (30m) [[A|Titolo]]','09:31:00'),/protected slot old-1/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {taskWindows,completedOccurrence} from '../obsidian/task-agenda.js';
const session={date:'2099-01-01',start:'08:00',end:'08:30',workMinutes:25,breakEnabled:false};
const member=(id,seconds)=>({path:'routine.md#^'+id,label:'⌚ '+id,seconds});
const clock=ms=>new Date(ms).toTimeString().slice(0,5);
test('task agenda preserves member order and individual time windows',()=>{
 const row={minutes:30,members:[member('a',600),member('b',540),member('c',660)]};
 const out=taskWindows(row,session,{});assert.deepEqual(out.map(m=>m.intervals.map(t=>[clock(t.start),clock(t.end)])),[[['08:00','08:10']],[['08:10','08:19']],[['08:19','08:30']]]);
 assert.equal(row.members.length,3);
});
test('task agenda uses work windows across real breaks',()=>{
 const s={...session,end:'09:00',breakEnabled:true};
 const row={minutes:60,continuous:true,members:[member('a',1200),member('b',1200)]};
 const out=taskWindows(row,s,{workMinutes:25});
 assert.deepEqual(out[1].intervals.map(t=>[clock(t.start),clock(t.end)]),[['08:20','08:25'],['08:30','08:45']]);
});
test('recurrence retains historical block and removes copied planning from next occurrence',()=>{
 const task={id:'tv-original'};
 const old='- [x] Routine ⌚️1x30m! +08:00 🔁 every day ✅ 2099-01-01 ^tv-original';
 const next='- [ ] Routine <!--tempvs:2099-01-01|1x30m,+08:00--> ⌚️1x30m! +08:00 🔁 every day ^tv-original';
 const out=completedOccurrence(task,next+'\n'+old,true);
 assert.equal(out[1],old);
 assert.match(out[0],/⌚️1x30m! 🔁 every day$/u);
 assert.doesNotMatch(out[0],/tempvs:|\+08:00|\^tv-original/);
 assert.deepEqual(completedOccurrence(task,old,true),[old]);
 assert.throws(()=>completedOccurrence(task,next,true),/completamento/);
});
test('recurrence supports completed-first order, unestimated tasks, and missing block on completed line',()=>{
 const out=completedOccurrence({id:'tv-old'},'- [x] A ✅ 2099-01-01\n- [ ] A 🔁 every day',true);
 assert.deepEqual(out,['- [x] A ✅ 2099-01-01 ^tv-old','- [ ] A 🔁 every day']);
});

test('resource completion needs no new permanent block identity',()=>{
 const old='- [x] A ⌚️5m ✅ 2099-01-01';
 const next='- [ ] A ⌚️5m 🔁 every day';
 assert.deepEqual(completedOccurrence({},old+'\n'+next,true,true),[old,next]);
 assert.throws(()=>completedOccurrence({},old,true),/non valida/);
});

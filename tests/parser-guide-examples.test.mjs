import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyGuideExamples,taskGuideExamples} from '../obsidian/parser-guide-examples.js';
import {parseAreaRegister,diagnoseCanonicalRegister} from '../obsidian/area-register.js';
import {parseTask,taskSlotMinutes} from '../obsidian/task-syntax.js';

const areas=[{id:'s',name:'Studio'}];
test('copyable daily guide examples match their declared real reader profiles',()=>{
 for(const example of dailyGuideExamples){
  const options={candidate:Boolean(example.candidate)};
  const result=parseAreaRegister(example.source,areas,undefined,options);
  assert.deepEqual(result.slots.map(slot=>Math.round(slot.minutes*60)),example.seconds,example.title);
  assert.deepEqual(diagnoseCanonicalRegister(example.source,areas,options),[],example.title);
  assert.equal(result.budgets[0].assigned,example.seconds.reduce((a,b)=>a+b,0),example.title);
  if(example.candidate)assert.throws(()=>parseAreaRegister(example.source,areas),/sessione/,example.title);
 }
 const done=parseAreaRegister(dailyGuideExamples.find(e=>e.title==='Consuntivo individuale').source,areas).slots[0];
 assert.equal(done.completedSeconds,750);
 assert.equal(done.planned,false);
 const overnight=parseAreaRegister(dailyGuideExamples.find(e=>e.title==='Oltre mezzanotte').source,areas).slots;
 assert.deepEqual(overnight.map(s=>s.dayOffset),[0,1,1,1,1]);
 assert.equal(overnight.at(-1).start,'01:30');
});
test('copyable Markdown task guide examples retain duration, quota, pause and profile',()=>{
 for(const example of taskGuideExamples){
  const task=parseTask(example.source,{candidate:Boolean(example.candidate)});
  assert.ok(task&&!task.error,example.title);
  assert.deepEqual(Array.from({length:task.count},(_,i)=>taskSlotMinutes(task,i)),example.minutes,example.title);
  assert.equal(Boolean(task.noBreak),Boolean(example.noBreak),example.title);
  assert.equal(task.seconds,example.quotaSeconds??null,example.title);
  assert.deepEqual(task.times,example.times??[],example.title);
  if(example.candidate)assert.ok(parseTask(example.source).error,example.title);
 }
});

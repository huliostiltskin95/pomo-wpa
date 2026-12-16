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
 const done=parseAreaRegister(dailyGuideExamples.find(e=>e.title==='Sessione conclusa').source,areas).slots[0];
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

test('canonical spacing remedies are explicit single insertions and preserve all other text',()=>{
 const rows=[
  ['  +09:00 1h(40m)  ','  +09:00 1h (40m)  '],
  ['+09:00 30m[[Nota#II|Titolo 📚]]','+09:00 30m [[Nota#II|Titolo 📚]]'],
  ['+09:00 1h (1h)[[Nota]]','+09:00 1h (1h) [[Nota]]']
 ];
 for(const [raw,expected] of rows){
  const prefix='@Studio = 5h\r\n', source=prefix+raw;
  const [d]=diagnoseCanonicalRegister(source,areas);
  assert.ok(d?.suggestion,raw);
  const s=d.suggestion;
  assert.equal(s.from,s.to);
  assert.equal(s.insert,' ');
  assert.equal(s.replacement,expected);
  assert.equal(source.slice(0,s.from)+s.insert+source.slice(s.to),prefix+expected);
  assert.deepEqual(diagnoseCanonicalRegister(prefix+expected,areas),[]);
  assert.deepEqual(parseAreaRegister(prefix+expected,areas).slots,parseAreaRegister(prefix+s.replacement,areas).slots);
 }
 for(const raw of ['+25:75 30m[[Nota]]','+09:00 1h(30m) [[Nota]]','+09:00 30m[[Nota]] done','+09:00 30m[[Nota]] <!-- tempvs-allocation:slot-a -->','+09:0030m[[Nota]]','+09:00 30m[[Nota']){
  const d=diagnoseCanonicalRegister('@Studio = 5h\n'+raw,areas);
  assert.ok(!d.some(item=>item.suggestion),raw);
 }
 const candidate='+09:00 1h(30m) [[Nota]]';
 const [d]=diagnoseCanonicalRegister('@Studio = 5h\n'+candidate,areas,{candidate:true});
 assert.equal(d.suggestion.replacement,'+09:00 1h (30m) [[Nota]]');
});

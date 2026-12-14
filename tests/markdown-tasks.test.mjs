import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTask,fileTasks,startsFor,markTask,taskNote,taskTarget,taskStats,suggestRange,suggestionTokens} from '../obsidian/task-syntax.js';
import {reorderTimes,rewriteTimes} from '../obsidian/session-order.js';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan} from '../obsidian/daily-plan.js';

test('nested Tasks syntax, estimates, block IDs and completion',()=>{
 const line='    - [x] Lettura ⌚3x30m +12:09 🔼 📅 2026-12-13 ^original';
 const t=parseTask(line);assert.equal(t.title,'Lettura');assert.equal(t.done,true);assert.equal(t.id,'original');
 assert.deepEqual(t.times,['12:09']);assert.equal(t.minutes,30);
 assert.equal(parseTask(markTask(line,t.id,'2026-12-06',t.token)).signature,t.token);
 assert.equal(parseTask('- [ ] Senza orologio'),null);
 assert.equal(parseTask('- [ ] Esempio '+String.fromCharCode(96)+'⌚3x30m'+String.fromCharCode(96)),null);
 const fence=String.fromCharCode(96).repeat(3);
 assert.equal(fileTasks([fence,line,fence,line].join('\n')).length,1);
});
test('positive integers and exact time cardinality',()=>{
 for(const bad of ['0x30m','3x0m','3x30.2m','3x30m +24:00','3x30m +01:30 +02:00','1x30m +10:60','1x30ms','1x-5m'])
  assert.ok(parseTask('- [ ] Task ⌚️'+bad).error,bad);
});
test('consecutive, individual and cross-midnight slots',()=>{
 const slots=s=>startsFor(parseTask('- [ ] T ⌚️'+s),'2026-12-06');
 assert.deepEqual(slots('3x30m +12:09').map(s=>s.start),['12:09','12:39','13:09']);
 assert.deepEqual(slots('2x60m +12:00 +18:00').map(s=>s.start),['12:00','18:00']);
 assert.equal(slots('2x30m +23:45')[1].date,'2026-12-07');
 assert.deepEqual(slots('2x30m'),[]);
});
test('suggestion triggers replace the complete token or clock',()=>{
 assert.equal(suggestionTokens.length,8);
 for(const input of ['- [ ] tempus','  - [ ] ⌚','* [x] ⌚️2x30m']){
  const range=suggestRange(input,input.length);assert.equal(range.to,input.length);assert.equal(range.time,false);
 }
 const line='- [ ] leggi ⌚️2x30m +12:09';
 assert.equal(suggestRange(line,line.length-2).to,line.length);
 assert.equal(suggestRange('tempus',6),null);
});
test('historic task association is readable from the daily alone',()=>{
 const note=taskNote({path:'A.md',id:'existing',title:'Lettura'});
 assert.deepEqual(taskTarget(note),{path:'A.md',id:'existing',title:'Lettura'});
 assert.equal(taskTarget({path:'A#^example',label:'Risorsa'}),null);
 const row={sessionId:'a',minutes:30,planned:false};
 assert.equal(taskStats([row,row],[]).seconds,1800);
});
const day='2090-10-10', state=normalizeArchive({sessions:[]});
function plan(source){return prepareDailyPlan({source,date:day,blockId:'day',state});}
test('single and multiple drag preserve area durations and gaps',()=>{
 const src='Studio\n09:00 1x30m\n09:30 1x60m\n10:30 1x30m\n13:00 1x30m\nGoogle Calendar · 09:00–12:00 · Viaggio';
 const p=plan(src),[a,b,c,d]=p.sessions;
 const changes=reorderTimes(p.sessions,new Set([a.id,c.id]),b.id);
 const next=rewriteTimes({source:src,date:day},p.records,p.sessions,changes);
 const out=plan(next);assert.equal(out.sessions.length,4);assert.ok(next.includes('Google Calendar · 09:00–12:00 · Viaggio'));
 assert.deepEqual(out.sessions.map(s=>s.start),['10:00','09:00','10:30','13:00']);
 assert.ok(out.sessions.every(s=>!s.linkedNotes?.length));
 assert.throws(()=>reorderTimes(p.sessions,new Set([b.id]),d.id),/intervallo libero/);
 assert.throws(()=>reorderTimes([{...a,finished:true},b,c,d],new Set([a.id]),c.id),/svolta/);
 assert.ok(reorderTimes(p.sessions,new Set([a.id]),b.id).size);
});

test('unestimated ordinary Tasks remain opt-in for task selection only',()=>{
 const line='- [ ] Leggere [due:: 2099-12-15] [dependsOn:: a, b]';
 assert.equal(parseTask(line),null);
 const [task]=fileTasks(line,true);
 assert.equal(task.unestimated,true);
 assert.deepEqual(task.depends,['a','b']);
 assert.equal(task.title,'Leggere');
});

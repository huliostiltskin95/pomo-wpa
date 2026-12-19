import test from 'node:test';
import assert from 'node:assert/strict';
import {timerSessionSummary} from '../obsidian/timer-session-summary.js';

test('summary preserves scoped destinations and deduplicates overlapping tasks',()=>{
 const task={path:'A.md',index:2,title:'Leggere',done:false,availability:'ready'};
 const row={description:'Studio',linkedNotes:[{path:'A'},{path:'A#Capitolo'},{path:'A'}]};
 const summary=timerSessionSummary({},row,()=>({path:'A.md',title:'Titolo',roots:[{task,children:[]}]}));
 assert.equal(summary.description,'Studio');
 assert.deepEqual(summary.references,[{path:'A',label:'Titolo'},{path:'A#Capitolo',label:'Titolo · Capitolo'}]);
 assert.equal(summary.tasks.length,1);
});
test('unassigned sessions and legacy members remain identifiable',()=>{
 assert.equal(timerSessionSummary({},{}).unassigned,true);
 const s=timerSessionSummary({title:'Attività',area:'Lavoro'},{linkedNotes:[{path:'A',label:'Alias'}],members:[{path:'A#^x',label:'⌚ Leggere'}]});
 assert.equal(s.description,'Attività');
 assert.equal(s.references[0].label,'Alias');
 assert.equal(s.tasks[0].title,'Leggere');
});

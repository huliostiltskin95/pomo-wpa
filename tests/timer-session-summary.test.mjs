import test from 'node:test';
import assert from 'node:assert/strict';
import {timerSessionSummary,headingTimerSummary} from '../obsidian/timer-session-summary.js';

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

test('heading timer projects the original and updated duration and an overlap across midnight without editing either session',()=>{
 const session={id:'a',date:'2026-03-03',start:'23:00',end:'00:00',linkedNotes:[{path:'Storia.md#Capitolo'}]};
 const next={id:'b',area:'Lingue',date:'2026-03-04',start:'00:08',end:'01:00'};
 const later={...next,id:'c',area:'Laboratorio',start:'00:10'};
 const sessions=[session,next,later],before=structuredClone(sessions);
 const plannedEnd=+new Date('2026-03-04T00:00:00');
 const timer={current:{label:'⌚ Lettura'},elapsed:2400,next:[{label:'Sintesi',seconds:1200}],
   plannedSeconds:3600,elapsedSeconds:2400,forecastEnd:plannedEnd+600000,plannedEnd};
 const summary=headingTimerSummary(session,timer,sessions);
 assert.equal(summary.context,'Storia › Capitolo');
 assert.match(summary.current,/Lettura · Tempo trascorso 40:00/);
 assert.equal(summary.upcoming,'Sintesi (20 min)');
 assert.match(summary.hint,/60 min · aggiornata 70 min · 57% · fine alle 00:10/);
 assert.equal(summary.conflict,'Sovrapposizione con Lingue (00:08)');
 assert.equal(headingTimerSummary(session,{...timer,forecastEnd:plannedEnd},sessions).conflict,'');
 assert.deepEqual(sessions,before);
});

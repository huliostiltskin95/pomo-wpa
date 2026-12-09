import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalRow,canonicalSlots,isCanonicalDaily} from '../obsidian/canonical-daily.js';
import {isAreaRegister,parseAreaRegister,freeBudgetSessions} from '../obsidian/area-register.js';

const areas=[{id:'study',name:'Studio'},{id:'work',name:'Lavoro'}];
test('canonical budget, implicit area, fixed gross cycle, compound duration and optional note',()=>{
 const source='@Studio = 5h\n+09:00 2h [[Ovidio#I|Ovidio]]\n+11:00 1h30m (40m) [[Seneca]]\n+ 1h\n@Lavoro = 0h';
 assert.ok(isAreaRegister(source,areas));
 const {budgets,slots}=parseAreaRegister(source,areas);
 assert.deepEqual(slots.map(s=>s.minutes),[30,30,30,30,40,40,10,30,30]);
 assert.deepEqual(slots.map(s=>s.start),['09:00','09:30','10:00','10:30','11:00','11:40','12:20',null,null]);
 assert.equal(slots[0].linkedNotes[0].path,'Ovidio#I');
 assert.equal(slots[0].linkedNotes[0].label,'Ovidio');
 assert.ok(slots.every(s=>s.areaId==='study'&&s.planned&&s.singleCycle));
 assert.equal(budgets[0].assigned,16200);
 assert.deepEqual(freeBudgetSessions(budgets[0]),[{count:1,seconds:1800}]);
 assert.equal(budgets[1].seconds,0);
});
test('extended clocks cross midnight without wrapping the day offset',()=>{
 const slots=canonicalSlots(canonicalRow('+23:30 2h'));
 assert.deepEqual(slots.map(s=>[s.start,s.dayOffset]),[['23:30',0],['00:00',1],['00:30',1],['01:00',1]]);
 assert.equal(canonicalSlots(canonicalRow('+25:00 1h'))[0].dayOffset,1);
});
test('strict errors do not fall back to a historical grammar',()=>{
 for(const row of ['+14:75 1h','+9:00 1h','+09:00 0h','+09:00 1h (0m)','+09:00 1h @Lavoro','- +09:00 1h','+09:00 [[Nota]] 1h','+48:00 1h','+47:45 30m','+09:00 1h [[Nota]] garbage']){
  assert.throws(()=>parseAreaRegister('@Studio = 5h\n'+row,areas),/Riga 2/);
 }
 assert.throws(()=>parseAreaRegister('@Studio = abc\n+ 1h',areas),/Riga 1/);
 assert.throws(()=>parseAreaRegister('@Studio = 5h\n@Studio = 2h',areas),/Riga 2/);
});
test('canonical daily detection does not capture ordinary estimates or legacy headings',()=>{
 assert.equal(isCanonicalDaily('@12h'),false);
 assert.equal(isCanonicalDaily('Studio 5h\n10:00 2x30m [[Ovidio]]'),false);
 assert.equal(isCanonicalDaily('@Studio = 5h'),true);
 const {slots}=parseAreaRegister('Studio 5h\n10:00 2x30m [[Ovidio]]',areas);
 assert.equal(slots.length,2);
});

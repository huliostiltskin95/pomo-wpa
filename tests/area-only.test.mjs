import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalRow,canonicalSlots,formatCanonicalRow,canonicalBudget} from '../obsidian/canonical-daily.js';
import {parseManualEstimates} from '../obsidian/manual-estimates.js';
import {compactAreaSlots} from '../obsidian/compact-area.js';
const areas=[{id:'study',name:'Studio'},{id:'work',name:'Lavoro'}];
test('budget and canonical daily remain unchanged except note references',()=>{
 assert.equal(canonicalBudget('@Studio = 5h').value,'300');
 const row=canonicalRow('+09:00 2h (40m)');
 assert.deepEqual(canonicalSlots(row).map(x=>[x.start,x.minutes]),[['09:00',40],['09:40',40],['10:20',40]]);
 assert.equal(canonicalSlots(canonicalRow('+09:00 2h [[Nota]]')).length,1);
 assert.equal(formatCanonicalRow({minutes:120,start:'09:00',cycleMinutes:40}),' +09:00 2h (40m)'.trim());
});
test('untimed sessions and overnight remain possible',()=>{
 assert.equal(canonicalSlots(canonicalRow('+ 1h')).length,2);
 assert.equal(canonicalSlots(canonicalRow('+25:30 30m'))[0].dayOffset,1);
});
test('manual estimates never imply actual time',()=>{
 assert.deepEqual(parseManualEstimates('T: 7h @Studio',areas),[{area:'Studio',areaId:'study',estimated:25200,actual:null}]);
 assert.equal(parseManualEstimates('T: 8/7h @Studio',areas)[0].actual,28800);
 assert.equal(parseManualEstimates('T: 0/7h @Studio',areas)[0].actual,0);
 assert.equal(parseManualEstimates('T: 30m/2h @Studio',areas)[0].actual,1800);
 assert.throws(()=>parseManualEstimates('T: 0h @Studio',areas));
});
test('compact duration is per session and accepts explicit, consecutive or absent starts',()=>{
 assert.deepEqual(compactAreaSlots('- 30m = 3 +09:00 @Studio',areas,0).map(x=>[x.start,x.minutes]),[['09:00',30],['09:30',30],['10:00',30]]);
 assert.deepEqual(compactAreaSlots('- 30m = 3 +09:00 +14:00 +17:00 @Studio',areas,0).map(x=>x.start),['09:00','14:00','17:00']);
 assert.equal(compactAreaSlots('- 30m = 4 @Studio',areas,0).filter(x=>x.start===null).length,4);
 assert.equal(compactAreaSlots('- 30m = 3 +23:30 @Studio',areas,0)[1].dayOffset,1);
});

import {parseAreaRegister,isAreaRegister} from '../obsidian/area-register.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {normalizeArchive} from '../core/tempo-simple.js';
test('integrated daily parser accounts time by area without note credits',()=>{
 const source='@Studio = 5h\n+09:00 2h\n+ 1h\n@Lavoro = 2h\n+14:00 1h';
 const {budgets,slots}=parseAreaRegister(source,areas);
 assert.equal(budgets[0].assigned,10800);
 assert.equal(budgets[1].assigned,3600);
 assert.equal(slots.length,8);
 assert.ok(slots.every(s=>s.linkedNotes.length===0));
 const linked=parseAreaRegister('@Studio = 5h\n+09:00 1h [[Nota]]',areas);assert.equal(linked.slots[0].linkedNotes[0].path,'Nota');assert.equal(linked.budgets[0].assigned,3600);
});
test('compact rows are registered in actual area parser',()=>{
 const source='- 30m = 3 +09:00 @Studio\n- 30m = 2 @Lavoro';
 assert.ok(isAreaRegister(source,areas));
 const {slots}=parseAreaRegister(source,areas);
 assert.equal(slots.length,5);
 assert.equal(slots[3].start,null);
 assert.equal(slots[2].start,'10:00');
 assert.ok(slots.every(s=>!s.linkedNotes.length));
});
test('daily authority accepts optional references and preserves area-only timer records',()=>{
 const state=normalizeArchive({sessions:[]});
 let id=0;
 const plan=source=>prepareDailyPlan({source,date:'2099-12-10',blockId:'area-only',state,now:new Date('2099-12-10T00:00:00'),id:()=>String(++id)});
 const linked=plan('@Studio = 5h\n+09:00 1h [[Nota]]');assert.equal(linked.records.length,1);assert.equal(linked.sessions[0].linkedNotes[0].path,'Nota');
 const proposed=plan('@Studio = 5h\n+09:00 1h\n+ 30m');
 assert.equal(proposed.records.length,3);
 assert.equal(proposed.sessions.length,2);
 applyDailyPlan(state,proposed);
 assert.equal(state.sessions.length,2);
 assert.ok(state.sessions.every(s=>!s.linkedNotes?.length&&s.workMinutes===25));
});

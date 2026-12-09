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
 assert.throws(()=>canonicalRow('+09:00 2h [[Nota]]'));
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

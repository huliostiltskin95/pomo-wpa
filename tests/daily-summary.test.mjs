import test from 'node:test';
import assert from 'node:assert/strict';
import {registerSummary} from '../obsidian/daily-summary.js';
test('D007 summary: exact area budget and seven sessions, with no writes',()=>{
 const binding={budgets:[{areaId:'studio',area:'Studio',seconds:18000,assigned:12600}]};
 const records=Array.from({length:7},(_,i)=>({areaId:'studio',area:'Studio',sessionId:String(i),planned:true,minutes:30}));
 const before=JSON.stringify({binding,records});
 const [s]=registerSummary(binding,records);
 assert.deepEqual({budget:s.budgetSeconds,planned:s.planned,count:s.count,remaining:s.remaining,recorded:s.recorded},{budget:18000,planned:12600,count:7,remaining:5400,recorded:0});
 assert.equal(JSON.stringify({binding,records}),before);
});
test('D007 summary distinguishes exact planned and recorded gross, empty and unbudgeted areas',()=>{
 const binding={budgets:[{areaId:'a',area:'A',seconds:1800,assigned:1801},{areaId:'b',area:'B',seconds:3600,assigned:0}]};
 const records=[{areaId:'a',area:'A',minutes:1/60,planned:true},{areaId:'a',area:'A',minutes:30,completedSeconds:1799},{areaId:'c',area:'C',minutes:10,planned:true,conflict:true}];
 const s=registerSummary(binding,records);
 assert.deepEqual(s.map(({area,planned,recorded,remaining,count})=>({area,planned,recorded,remaining,count})),[
 {area:'A',planned:1,recorded:1799,remaining:-1,count:2},{area:'B',planned:0,recorded:0,remaining:3600,count:0},{area:'C',planned:600,recorded:0,remaining:null,count:1}]);
 assert.equal(s[2].rows[0].conflict,true);
});

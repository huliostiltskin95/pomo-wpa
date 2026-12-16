import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalRow,canonicalSlots,isCanonicalDaily} from '../obsidian/canonical-daily.js';
import {isAreaRegister,parseAreaRegister,freeBudgetSessions} from '../obsidian/area-register.js';

const areas=[{id:'study',name:'Studio'},{id:'work',name:'Lavoro'}];
test('canonical budget, implicit area, fixed gross cycle and compound duration without preventive links',()=>{
 const source='@Studio = 5h\n+09:00 2h\n+11:00 1h30m (40m)\n+ 1h\n@Lavoro = 0h';
 assert.ok(isAreaRegister(source,areas));
 const {budgets,slots}=parseAreaRegister(source,areas);
 assert.deepEqual(slots.map(s=>s.minutes),[30,30,30,30,40,40,10,30,30]);
 assert.deepEqual(slots.map(s=>s.start),['09:00','09:30','10:00','10:30','11:00','11:40','12:20',null,null]);
 assert.ok(slots.every(s=>s.linkedNotes.length===0));
 assert.equal(parseAreaRegister('@Studio = 5h\n+09:00 30m [[Ovidio]]',areas).slots[0].linkedNotes[0].path,'Ovidio');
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

import {formatCanonicalRow} from '../obsidian/canonical-daily.js';
import {appendUnifiedAllocation,canonicalPlannerRows} from '../obsidian/daily-allocations.js';
test('canonical write-back preserves gross duration and next-day offsets',()=>{
 const line=formatCanonicalRow({minutes:40,cycleMinutes:40,start:'01:00',dayOffset:true,notes:[{path:'Ovidio#I',label:'Ovidio'}],id:'slot-a'});
 assert.equal(line,'+25:00 40m (40m) <!-- tempvs-allocation:slot-a -->');
 const {slots}=parseAreaRegister('@Studio = 5h\n'+line,areas);
 assert.equal(slots.length,1);
 assert.equal(slots[0].minutes,40);
 assert.equal(slots[0].dayOffset,1);
 const precise=formatCanonicalRow({minutes:30,start:'08:00',offsetMs:12345});
 assert.match(precise,/<!-- tempvs-start:12345 -->/);
 assert.equal(parseAreaRegister('@Studio = 5h\n'+precise,areas).slots[0].offset,12.345);
 assert.throws(()=>formatCanonicalRow({minutes:30,start:'08:00',offsetMs:60000}),/Precisione/);
});
test('allocation writer uses an existing canonical area section',()=>{
 const original='~~~tempus\n@Studio = 5h\n@Lavoro = 0h\n~~~\n';
 const next=appendUnifiedAllocation(original,{area:'Studio',minutes:60,start:'09:00',note:{path:'Ovidio'}},areas);
 assert.match(next,/\+09:00 30m \[\[Ovidio\]\]\n\+09:30 30m \[\[Ovidio\]\]\n@Lavoro/);
 const written=parseAreaRegister(next.split('~~~tempus\n')[1].split('\n~~~')[0],areas);
 assert.deepEqual(written.slots.map(s=>[s.start,s.minutes,s.linkedNotes[0].path]),[['09:00',30,'Ovidio'],['09:30',30,'Ovidio']]);
 assert.equal(written.budgets[0].assigned,3600);
 assert.equal(written.budgets[1].assigned,0);
 assert.throws(()=>appendUnifiedAllocation(original,{area:'Personale',minutes:30},areas),/già presente/);
 const planned=canonicalPlannerRows('09:00 2x40m','Studio',areas);
 const {slots}=parseAreaRegister('@Studio = 5h\n'+planned,areas);
 assert.deepEqual(slots.map(s=>[s.start,s.minutes]),[['09:00',40],['09:40',40]]);
});

import {dailyLinkedCredits,linkedDailyEstimates} from '../obsidian/daily-estimates.js';
test('linked estimates are read from the note, aggregate aliases and keep daily credit separate',async()=>{
 const records=[{minutes:30,linkedNotes:[{path:'Ovidio#I',label:'Ovidio'}]},{minutes:60,linkedNotes:[{path:'Ovidio alias'}]}];
 const resolve=p=>p.startsWith('Ovidio')?'studio/Ovidio.md':null;
 const controller={resolveCreditPath:resolve,plugin:{config:{areas},estimates:{totals:()=>new Map([['studio/Ovidio.md',14400]])}},
  context:async()=>({kind:'estimate',block:{source:'@12h'}})};
 assert.deepEqual([...dailyLinkedCredits(records,'daily.md',resolve)],[['studio/Ovidio.md',5400]]);
 const [result]=await linkedDailyEstimates(controller,{file:{path:'daily.md'}},records);
 assert.deepEqual(result,{path:'studio/Ovidio.md',label:'Ovidio',today:5400,assigned:14400,estimate:43200,remaining:28800,excess:0});
 controller.context=async()=>({kind:'estimate',block:{source:'@13h'}});
 assert.equal((await linkedDailyEstimates(controller,{file:{path:'daily.md'}},records))[0].estimate,46800);
});

test('linked canonical rows are one session, optional suffix clock and alias round-trip',()=>{
 const {slots}=parseAreaRegister('@Studio = 5h\n+ 1h [[Nota#Heading|Routine]]\n+ 30m +11:00 [[Nota]]',areas);
 assert.equal(slots.length,2);assert.equal(slots[0].minutes,60);assert.equal(slots[0].start,null);assert.deepEqual(slots[0].linkedNotes,[{path:'Nota#Heading',label:'Routine'}]);assert.equal(slots[1].start,'11:00');
 assert.throws(()=>canonicalRow('+09:00 1h (30m) [[Nota]]'));
 assert.equal(formatCanonicalRow({minutes:60,cycleMinutes:60,linkedNotes:slots[0].linkedNotes}),'+ 1h [[Nota#Heading|Routine]]');
});


test('Q09 seconds syntax is confined to single session rows and counts integer seconds',()=>{
 for(const candidate of [false,true]){
  const opts={candidate};
  for(const seconds of [1,31,59,61,1650,3601,86399,86400]){
   const line='+00:00 '+seconds+'s ('+seconds+'s) [[A|Alias]]';
   const {slots,budgets}=parseAreaRegister('@Studio = 24h\n'+line,areas,undefined,opts);
   assert.equal(slots.length,1);assert.equal(Math.round(slots[0].minutes*60),seconds);
   assert.equal(budgets[0].assigned,seconds);
   const written=formatCanonicalRow({minutes:seconds/60,cycleMinutes:seconds/60,start:'00:00',linkedNotes:slots[0].linkedNotes,id:'slot-q09'},opts);
   assert.equal(Math.round(parseAreaRegister('@Studio = 24h\n'+written,areas,undefined,opts).slots[0].minutes*60),seconds);
  }
  assert.equal(parseAreaRegister('@Studio = 2h\n+18:00 1650s [[A]]',areas,undefined,opts).slots[0].minutes,27.5);
  for(const row of ['+ 0s','+ 86401s','+ 1.5s','+ 3601s (30m)','+ 1h (1650s)','+47:59 61s (61s)','+47:59 59s (59s) <!-- tempvs-start:2000 -->'])
   assert.throws(()=>parseAreaRegister('@Studio = 24h\n'+row,areas,undefined,opts),/Riga 2/);
  assert.throws(()=>parseAreaRegister('@Studio = 1650s',areas,undefined,opts),/Riga 1/);
  assert.throws(()=>formatCanonicalRow({minutes:0.025,cycleMinutes:0.025,start:'00:00'},opts),/secondi interi/);
 }
});

test('D006 new planner rows write prefix clocks and retain duration, cycle, aliases and midnight',()=>{
 const rows=[
  ['+ 1h (40m) +23:30','+23:30 1h (40m)'],
  ['+ 30m +25:00 [[Nota#II|Titolo +11:00 📚]]','+25:00 30m [[Nota#II|Titolo +11:00 📚]]'],
  ['+ 1650s (1650s) +09:00 [[Nota]]','+09:00 1650s (1650s) [[Nota]]'],
  ['+09:00 30m [[Nota|+11:00]]','+09:00 30m [[Nota|+11:00]]'],
  ['+ 30m [[Nota|+11:00]]','+ 30m [[Nota|+11:00]]']
 ];
 for(const [input,expected] of rows){
  const written=canonicalPlannerRows(input,'Studio',areas);
  assert.equal(written,expected);
  assert.deepEqual(parseAreaRegister('@Studio = 5h\n'+written,areas),parseAreaRegister('@Studio = 5h\n'+input,areas));
 }
 const historical='@Studio = 5h\n+ 1h (40m) +23:30';
 assert.deepEqual(parseAreaRegister(historical,areas).slots.map(s=>[s.start,s.dayOffset,s.minutes]),[['23:30',0,40],['00:10',1,20]]);
});

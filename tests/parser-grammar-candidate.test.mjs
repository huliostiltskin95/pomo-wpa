import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalRow,canonicalSlots,formatCanonicalRow} from '../obsidian/canonical-daily.js';
import {parseAreaRegister} from '../obsidian/area-register.js';
import {parseTask,startsFor,fileTasks,taskGrossMinutes,taskSlotMinutes,taskTimingText,markTask,remainingTaskSlots} from '../obsidian/task-syntax.js';
import {taskWorkSeconds,taskUnitSeconds} from '../obsidian/shared-sessions.js';
import {breakTaskCandidates} from '../obsidian/break-task-policy.js';
const areas=[{id:'study',name:'Studio'}];
const daily=(row,candidate=true)=>parseAreaRegister('@Studio = 5h\n'+row,areas,undefined,{candidate});
const durations=slots=>slots.map(s=>s.minutes);
test('D004 candidate: gross duration and residual independent of linked notes',()=>{
 for(const [row,want] of [
  ['+ 2h',[30,30,30,30]],['+ 2h [[Nota]]',[30,30,30,30]],
  ['+ 2h (40m) [[Nota]]',[40,40,40]],['+ 1h (1h) [[Nota]]',[60]],
  ['+23:30 1h30m (40m) [[Nota#I|Titolo]]',[40,40,10]]
 ]){
  const result=daily(row);
  assert.deepEqual(durations(result.slots),want);
  assert.equal(result.budgets[0].assigned,want.reduce((a,b)=>a+b,0)*60);
  assert.ok(result.slots.every(s=>s.planned&&!s.completed));
  if(row.includes('[['))assert.ok(result.slots.every(s=>s.linkedNotes.length===1));
 }
 const result=daily('+23:30 1h30m (40m) [[Nota#I|Titolo]]');
 assert.deepEqual(result.slots.map(s=>[s.start,s.dayOffset]),[['23:30',0],['00:10',1],['00:50',1]]);
 assert.deepEqual(result.slots[2].linkedNotes,[{path:'Nota#I',label:'Titolo'}]);
 assert.deepEqual(durations(daily('+ 2h [[Nota]]',false).slots),[120]);
});
test('D006 candidate: alternate token order without changing literal links',()=>{
 const a=canonicalRow('+09:00 2h (40m) [[Nota +18:00 (test)|Titolo 1h]]',{candidate:true});
 const b=canonicalRow('+ 2H [[Nota +18:00 (test)|Titolo 1h]] +09:00 (40M)',{candidate:true});
 assert.deepEqual(a,b);
 for(const row of ['+09:00 2h +10:00','+ 2h 30m','+ 2h (30m) (40m)','+25:75 2h','+47:30 1h','+ 1h [[broken','+ 0m','+ 1h60m','+ 1h junk']){
  assert.throws(()=>canonicalRow(row,{candidate:true}),undefined,row);
 }
});
test('D009 candidate: historical completed and individually identified rows stay unchanged',()=>{
 for(const row of [
  '+09:00 1h (1h) done=3599s [[A|Alias]] <!-- tempvs-allocation:slot-history -->',
  '+09:00 1h [[A]] <!-- tempvs-allocation:slot-history -->',
  '+09:00 1h [[A]] <!-- tempvs-start:12345 -->'
 ]){
  assert.deepEqual(daily(row),daily(row,false));
 }
 assert.throws(()=>daily('+09:00 1h done=3599s [[A]]'),/sessione conclusa/);
 const written=formatCanonicalRow({minutes:60,cycleMinutes:60,linkedNotes:[{path:'A'}],start:'09:00',id:'slot-history'});
 assert.deepEqual(daily(written),daily(written,false));
});
test('D005 candidate: abbreviated estimates are explicit slot vectors, legacy task unchanged',()=>{
 for(const [token,want] of [['2h',[30,30,30,30]],['1h30m',[30,30,30]],['30m',[30]],['40m',[30,10]],['3m!',[3]],['40m!',[30,10]],['1h30m!',[30,30,30]],['24h!',Array(48).fill(30)]]){
  const t=parseTask('- [ ] Lettura ⌚️'+token+' @Studio',{candidate:true});
  assert.equal(t.error,undefined);
  assert.deepEqual(t.slotMinutes,want);
  assert.equal(t.totalMinutes,want.reduce((a,b)=>a+b,0));
  assert.equal(t.count,want.length);
  assert.equal(t.area,'Studio');
  assert.equal(Boolean(t.noBreak),token.endsWith('!'));
 }
 const line='- [ ] Routine ⌚️2x40m=15m! +15:00 +18:00 @Studio 🆔 a ⛔ b';
 assert.deepEqual(parseTask(line,{candidate:true}),parseTask(line));
 assert.ok(parseTask('- [ ] Lettura ⌚️40m').error);
 for(const token of ['0m','1h60m','25h','40m=15m','40m=15m!','40m +12:00 +13:00 +14:00']){
  assert.ok(parseTask('- [ ] Lettura ⌚️'+token,{candidate:true}).error,token);
 }
});
test('D005 candidate: starts from cumulative gross slots and supports explicit starts',()=>{
 const t=parseTask('- [ ] Lettura ⌚️1h10m +23:30',{candidate:true});
 assert.deepEqual(t.slotMinutes,[30,30,10]);
 assert.deepEqual(startsFor(t,'2026-12-16').map(s=>[s.date,s.start]),[
  ['2026-12-16','23:30'],['2026-12-17','00:00'],['2026-12-17','00:30']]);
 const explicit=parseTask('- [ ] Lettura ⌚️40m +15:00 +18:00',{candidate:true});
 assert.deepEqual(startsFor(explicit,'2026-12-16').map(s=>s.start),['15:00','18:00']);
});

import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
test('D009 candidate planning: future blocks may resegment, live timers must not',()=>{
 const source='@Studio = 1h\n+09:00 1h [[A]]',date='2090-10-10',blockId='candidate-gate';
 let n=0;
 const state=normalizeArchive({sessions:[]});
 const plan=(candidateGrammar,now='08:00:00')=>prepareDailyPlan({source,date,blockId,state,previousSource:source,candidateGrammar,now:new Date(date+'T'+now),id:()=> 'grammar-'+(++n)});
 applyDailyPlan(state,plan(false));
 assert.equal(state.sessions.length,1);
 const live=state.sessions[0];
 Object.assign(live,{actualSeconds:420,paused:true});
 const before=JSON.stringify(state);
 assert.throws(()=>plan(true,'09:10:00'),/sessione TEMPVS è in corso/);
 assert.equal(JSON.stringify(state),before);
 // The same old row is allowed to change cardinality only without measured work.
 Object.assign(live,{actualSeconds:0,paused:false});
 const proposal=plan(true);
 assert.equal(proposal.records.length,2);
 assert.equal(proposal.records.reduce((s,r)=>s+r.minutes,0),60);
 assert.ok(proposal.records.every(r=>r.linkedNotes[0].path==='A'&&r.planned));
 applyDailyPlan(state,proposal);
 assert.equal(state.sessions.length,2);
 assert.equal(state.history.reduce((s,r)=>s+r.minutes,0),60);
 assert.ok(state.history.every(r=>r.planned&&!r.completed));
 const replay=plan(true);
 assert.deepEqual(replay.records.map(r=>r.sessionId),state.history.map(r=>r.sessionId));
});

test('D005 consumers: scanner opt-in, estimates, pause selection and reflection preserve residual',()=>{
 const line='- [ ] Lettura ⌚️40m +15:00 @Studio 📅 2090-10-10 ^read';
 const source='---\ntitle: Note\n---\n```md\n'+line+'\n```\n'+line;
 assert.ok(fileTasks(source)[0].error);
 const [task]=fileTasks(source,false,{candidate:true});
 assert.equal(task.index,6);
 assert.equal(taskGrossMinutes(task),40);
 assert.equal(taskSlotMinutes(task,1),10);
 assert.throws(()=>taskSlotMinutes(task,2));
 assert.equal(taskWorkSeconds(task),2400);
 assert.equal(taskUnitSeconds(task),1800);
 const explicit=parseTask('- [ ] Routine ⌚️2x40m=15m!');
 assert.equal(taskGrossMinutes(explicit),80);
 assert.equal(taskWorkSeconds(explicit),1800);
 assert.equal(taskUnitSeconds(explicit),900);
 const session={date:'2090-10-10',start:'15:00',end:'16:00'};
 const [eligible]=breakTaskCandidates([{...task,path:'Note.md'}],session,new Map(),{capacity:2700});
 assert.equal(eligible.residual,2400);
 assert.equal(eligible.fits,true);
 const timing=taskTimingText(task,['15:00','18:00']);
 assert.equal(timing.text,'⌚️40m +15:00 +18:00');
 assert.equal(timing.token,'40m,+15:00,+18:00');
 const reflected=markTask(line.slice(0,task.start)+timing.text+line.slice(task.end),task.id,'2090-10-10',timing.token);
 const replay=parseTask(reflected,{candidate:true});
 assert.deepEqual(replay.slotMinutes,[30,10]);
 assert.equal(replay.signature,replay.token);
 assert.deepEqual(replay.times,['15:00','18:00']);
 assert.match(reflected,/📅 2090-10-10 \^read$/u);
});

test('D004/D006 candidate formatter round trips new groups and keeps metadata rows compatible',()=>{
 const links=[{path:'A#Heading',label:'Alias'}];
 for(const [minutes,cycle,want] of [[60,30,[30,30]],[90,40,[40,40,10]],[60,60,[60]]]){
  const row=formatCanonicalRow({minutes,cycleMinutes:cycle,start:'23:30',linkedNotes:links},{candidate:true});
  assert.equal(row,'+23:30 '+(minutes===90?'1h30m':'1h')+(cycle===30?'':cycle===60?' (1h)':' (40m)')+' [[A#Heading|Alias]]');
  assert.deepEqual(durations(daily(row).slots),want);
  assert.ok(daily(row).slots.every(s=>JSON.stringify(s.linkedNotes)===JSON.stringify(links)));
 }
 const individual=formatCanonicalRow({minutes:60,cycleMinutes:60,start:'23:30',linkedNotes:links,id:'slot-test'},{candidate:true});
 assert.deepEqual(daily(individual),daily(individual,false));
 assert.throws(()=>formatCanonicalRow({minutes:60,cycleMinutes:30,linkedNotes:links,id:'group-test'},{candidate:true}));
 assert.throws(()=>formatCanonicalRow({minutes:60,linkedNotes:[{path:'A|B',label:'Alias'}]},{candidate:true}));
});

import {canonicalPlannerRows,appendUnifiedAllocation} from '../obsidian/daily-allocations.js';
test('D009 ordinary allocation writers retain links and cycle durations under both readers',()=>{
 const links=[{path:'A#Heading',label:'Alias'}];
 const planner=canonicalPlannerRows('23:30 1x60m [[A#Heading|Alias]]','Studio',areas);
 for(const candidate of [false,true]){
  const slots=daily(planner,candidate).slots;
  assert.deepEqual(durations(slots),[60]);
  assert.deepEqual(slots[0].linkedNotes,links);
 }
 const markdown='Before\n\n```TEMPVS\n@Studio = 5h\n```\n\nAfter\n';
 const row={area:'Studio',minutes:90,cycleMinutes:40,start:'23:30',note:links[0]};
 const written=appendUnifiedAllocation(markdown,row,areas);
 const source=written.split('```TEMPVS\n')[1].split('\n```')[0];
 for(const candidate of [false,true]){
  const slots=parseAreaRegister(source,areas,undefined,{candidate}).slots;
  assert.deepEqual(durations(slots),[40,40,10]);
  assert.deepEqual(slots.map(s=>[s.start,s.dayOffset]),[['23:30',0],['00:10',1],['00:50',1]]);
  assert.ok(slots.every(s=>JSON.stringify(s.linkedNotes)===JSON.stringify(links)));
 }
 assert.ok(written.startsWith('Before\n\n')&&written.endsWith('\n\nAfter\n'));
 assert.throws(()=>appendUnifiedAllocation(markdown,{...row,id:'group-a'},areas),/righe individuali/);
});

import {materializeHeadings,headingMemberParts} from '../obsidian/heading-associations.js';
test('D009 routine-only grouped materialization preserves siblings, IDs and task quotas',async()=>{
 const source='@Studio = 2h\n+09:00 1h [[Routine#Mattina|Alias]]\n+11:00 30m';
 const date='2090-10-10',blockId='heading-candidate',state=normalizeArchive({sessions:[]});
 let n=0,identified=0;
 const plan=prepareDailyPlan({source,date,blockId,state,candidateGrammar:true,id:()=> 'heading-'+(++n)});
 assert.deepEqual(plan.records.map(r=>r.minutes),[30,30,30]);
 const file={path:'Routine.md',text:'# Mattina\n- [ ] A ⌚️1x35m! ^a\n- [ ] B ⌚️1x10m! ^b\n# Sera\n- [ ] C ⌚️1x5m ^c'};
 const vault={getMarkdownFiles:()=>[file],getAbstractFileByPath:p=>p===file.path?file:null};
 const taskSync={index:(path,markdown)=>fileTasks(markdown,true).map(t=>({...t,path})),identify:async t=>{identified++;return t;}};
 const daily={plugin:{app:{vault},taskSync,state},readMarkdown:async f=>f.text};
 const context={file:{path:date+'.md'}};
 // The new UI-Q04 contract explicitly supersedes materialization of ordinary and mixed scopes.
 const routineText=file.text;
 file.text=routineText.replace('35m!','35m');
 assert.equal(await materializeHeadings(daily,plan,context),source);
 assert.equal(identified,0);
 file.text=routineText.replace('- [ ] A','- [x] A').replace('35m!','35m');
 assert.equal(await materializeHeadings(daily,plan,context),source);
 assert.equal(identified,0);
 file.text=routineText;
 const resolved=await materializeHeadings(daily,plan,context);
 assert.equal(identified,2);
 assert.equal(resolved.split('\n').length,4);
 assert.ok(resolved.endsWith('+11:00 30m'));
 const ids=plan.records.slice(0,2).map(r=>r.sessionId);
 for(const candidateGrammar of [false,true]){
  const replay=prepareDailyPlan({source:resolved,date,blockId,state,candidateGrammar,id:()=> 'other-'+(++n)});
  assert.deepEqual(replay.records.map(r=>r.minutes),[30,30,30]);
  assert.deepEqual(replay.records.slice(0,2).map(r=>r.sessionId),ids);
  assert.deepEqual(replay.records.slice(0,2).map(r=>r.members.map(m=>[m.path,m.seconds,m.portion])),[
   [['Routine.md#^a',1800,true]],[['Routine.md#^a',300,true],['Routine.md#^b',600,true]]]);
  assert.ok(replay.records.slice(0,2).every(r=>r.linkedNotes[0].label==='Alias'));
  assert.ok(replay.records.every(r=>r.planned&&!r.completed));
  assert.equal(replay.budgets[0].assigned,5400);
  assert.equal(await materializeHeadings(daily,replay,context),resolved);
 }
 const marked={...plan,source:source.replace('[[Routine#Mattina|Alias]]','[[Routine#Mattina|Alias]] <!-- tempvs-allocation:group-marker -->')};
 const warnings=[];
 assert.equal(await materializeHeadings(daily,marked,context,message=>warnings.push(message)),marked.source);
 assert.equal(warnings.length,1);
 assert.match(warnings[0],/marker/);
 assert.equal(identified,2);
 // Even a single historical row with a non-slot import marker must retain
 // its original identity; no task IDs should be touched.
 const singleton=prepareDailyPlan({source:'@Studio = 2h\n+09:00 1h [[Routine#Mattina|Alias]] <!-- tempvs-allocation:group-marker -->',date,blockId,state,candidateGrammar:true,id:()=> 'single-'+(++n)});
 assert.equal(singleton.records.length,1);
 assert.equal(await materializeHeadings(daily,singleton,context,message=>warnings.push(message)),singleton.source);
 assert.equal(warnings.length,2);
 assert.match(warnings[1],/marker/);
 assert.equal(identified,2);
 const protectedPlan={...plan,records:plan.records.map((r,i)=>i===0?{...r,locked:true}:r)};
 assert.equal(await materializeHeadings(daily,protectedPlan,context),source);
 assert.equal(identified,2);
});
test('heading group capacity preflight never multiplies quota; preserves noBreak and residual',()=>{
 const rows=[{canonical:true,minutes:30,cycleMinutes:30},{canonical:true,minutes:10,cycleMinutes:10}];
 const member={path:'A.md#^a',label:'A',seconds:2400,noBreak:true};
 const parts=headingMemberParts(rows,[member],{});
 assert.deepEqual(parts.map(p=>p.map(m=>[m.seconds,m.noBreak,m.portion])),[[[1800,true,true]],[[600,true,true]]]);
 assert.throws(()=>headingMemberParts(rows,[{...member,noBreak:false}],{}),/Capacità insufficiente/);
});


test('heading mixed pause capacity is evaluated for each ordered slot',()=>{
 const rows=[{canonical:true,minutes:30,cycleMinutes:30},{canonical:true,minutes:30,cycleMinutes:30}];
 const a={path:'A.md#^a',label:'A',seconds:1800,noBreak:true};
 const b={path:'B.md#^b',label:'B',seconds:1500};
 const shape=parts=>parts.map(p=>p.map(m=>[m.path,m.seconds,Boolean(m.noBreak),m.portion]));
 assert.deepEqual(shape(headingMemberParts(rows,[a,b],{})),[
  [['A.md#^a',1800,true,true]],[['B.md#^b',1500,false,true]]]);
 // Mixing a regular member into a noBreak slot would reduce its capacity.
 assert.deepEqual(shape(headingMemberParts(rows,[{...a,seconds:1600},b],{})),[
  [['A.md#^a',1600,true,true]],[['B.md#^b',1500,false,true]]]);
 // When both fit under the mixed policy, preserve their order within the slot.
 assert.deepEqual(shape(headingMemberParts(rows,[{...a,seconds:900},b],{})),[
  [['A.md#^a',900,true,true],['B.md#^b',600,false,true]],[['B.md#^b',900,false,true]]]);
 assert.throws(()=>headingMemberParts(rows,[a,{...b,seconds:1501}],{}),/Capacità insufficiente/);
 assert.throws(()=>headingMemberParts(rows.map(r=>({...r,pauseMode:'on'})),[a,b],{}),/Capacità insufficiente/);
});

 test('candidate residual slots distinguish whole scheduled or completed slots from shared credit',()=>{
 const task={slotMinutes:[30,10],count:2,minutes:30};
 assert.deepEqual(remainingTaskSlots(task,[]),[30,10]);
 for(const done of [false,true])assert.deepEqual(remainingTaskSlots(task,[{minutes:30,grossMinutes:30,done}]),[10]);
 assert.deepEqual(remainingTaskSlots(task,[{minutes:10,grossMinutes:10}]),[30]);
 assert.deepEqual(remainingTaskSlots(task,[{minutes:30},{minutes:10}]),[]);
 assert.throws(()=>remainingTaskSlots(task,[{minutes:10,grossMinutes:30}]),/non corrispondono/);
 assert.throws(()=>remainingTaskSlots(task,[{minutes:30,members:[{},{}]}]),/non corrispondono/);
 assert.throws(()=>remainingTaskSlots(task,[{minutes:30},{minutes:30}]),/non corrispondono/);
 assert.equal(remainingTaskSlots({count:2,minutes:30},[]),null);
});

test('heading assignments respect Tasks dates on each effective day across midnight',async()=>{
 const source='@Studio = 1h\n+23:30 1h [[Routine#Notte]]';
 const date='2090-10-10',blockId='heading-date',state=normalizeArchive({sessions:[]});
 let n=0,identified=0;
 const plan=prepareDailyPlan({source,date,blockId,state,candidateGrammar:true,id:()=> 'date-'+(++n)});
 assert.deepEqual(plan.records.map(r=>r.date),[date,'2090-10-11']);
 const a='- [ ] A ⌚️1x25m! ^a',b='- [ ] B ⌚️1x25m! 🛫 2090-10-11 ⏳ 2090-10-11 ^b',c='- [ ] C ⌚️1x25m! 🛫 2090-10-12 ^c';
 const file={path:'Routine.md',text:['# Notte',a,b,c].join('\n')};
 const vault={getMarkdownFiles:()=>[file],getAbstractFileByPath:p=>p===file.path?file:null};
 const taskSync={index:(path,markdown)=>fileTasks(markdown,true).map(t=>({...t,path})),identify:async t=>{identified++;return t;}};
 const daily={plugin:{app:{vault},taskSync,state},readMarkdown:async f=>f.text};
 const context={file:{path:date+'.md'}};
 const resolved=await materializeHeadings(daily,plan,context);
 assert.equal(identified,2);
 for(const candidateGrammar of [false,true]){
  const replay=prepareDailyPlan({source:resolved,date,blockId,state,candidateGrammar,id:()=> 'other-'+(++n)});
  assert.deepEqual(replay.records.map(r=>[r.date,r.members.map(m=>[m.path,m.seconds])]),[
   [date,[['Routine.md#^a',1500]]],['2090-10-11',[['Routine.md#^b',1500]]]]);
  assert.ok(replay.records.every(r=>r.planned&&!r.completed));
 }
 // Never reorder the heading just to make a task eligible sooner.
 file.text=['# Notte',b,a,c].join('\n');
 await assert.rejects(materializeHeadings(daily,plan,context),/Capacità insufficiente/);
 assert.equal(identified,2);
});

 test('Q07: no-break abbreviations retain per-slot timing and explicit quotas only',()=>{
  const task=parseTask('- [ ] Routine ⌚️40m! +23:45 @Studio 🆔 a',{candidate:true});
  assert.equal(task.error,undefined);
  assert.equal(task.noBreak,true);
  assert.deepEqual(startsFor(task,'2027-01-15').map(x=>[x.date,x.start]),[['2027-01-15','23:45'],['2027-01-16','00:15']]);
  assert.equal(taskTimingText(task,['15:00','18:00']).text,'⌚️40m! +15:00 +18:00');
  assert.ok(parseTask('- [ ] Routine ⌚️40m=15m!',{candidate:true}).error);
  const explicit='- [ ] Routine ⌚️2x30m=15m! +15:00 +18:00 @Studio';
  assert.deepEqual(parseTask(explicit,{candidate:true}),parseTask(explicit));
 });


test('Q08 residual is exact registered gross minus existing reservations, never measured focus',()=>{
 const task={slotMinutes:[30,10],count:2,minutes:30};
 const partial={registerBlock:'daily',completed:true,completedSeconds:750,done:true,grossMinutes:30,minutes:12.5,linkedNotes:[{path:'A.md#^a'}],actualSeconds:600};
 const reservation={registerBlock:'daily',planned:true,grossMinutes:10,minutes:10,linkedNotes:[{path:'A.md#^a'}]};
 assert.deepEqual(remainingTaskSlots(task,[partial]),[27.5]);
 assert.deepEqual(remainingTaskSlots(task,[partial,reservation]),[17.5]);
 const exact={...reservation,grossMinutes:27.5,minutes:27.5};
 assert.deepEqual(remainingTaskSlots(task,[partial,exact]),[]);
 for(const row of [{...partial,completedSeconds:749},{...partial,legacy:true},{...partial,linkedNotes:[{},{}]},
   {...partial,linkedNotes:[],members:[{},{}]},{...partial,linkedNotes:[],members:[{}],cycleAttributions:[]},
   {...partial,completed:false,planned:true}, {...partial,registerBlock:undefined}]){
  assert.throws(()=>remainingTaskSlots(task,[row]),/non corrispondono/);
 }
 assert.throws(()=>remainingTaskSlots(task,[partial,{...reservation,grossMinutes:30,minutes:30}]),/non corrispondono/);
 assert.equal(taskSlotMinutes({...task,slotMinutes:[27.5]},0)*60,1650);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalMinutes,canonicalRow,canonicalSlots,formatCanonicalRow} from '../obsidian/canonical-daily.js';
import {parseAreaRegister} from '../obsidian/area-register.js';
import {fileTasks,parseTask,startsFor,markTask} from '../obsidian/task-syntax.js';
import {taskWorkSeconds} from '../obsidian/shared-sessions.js';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {retrospectiveTotals} from '../obsidian/retrospective.js';

// Characterization of main 5c042bf (v1.2.0), not the approved new grammar.
// Historical cardinality is descriptive, not a required legacy profile (D009).
const areas=[{id:'study',name:'Studio'},{id:'work',name:'Lavoro'}];
const shape=row=>canonicalSlots(canonicalRow(row)).map(s=>[s.start,s.minutes,s.dayOffset]);
test('baseline P02: unmarked linked rows can represent a long individual session',()=>{
 assert.deepEqual(shape('+09:00 1h'),[['09:00',30,0],['09:30',30,0]]);
 assert.deepEqual(shape('+09:00 1h [[Nota#I|Titolo]]'),[['09:00',60,0]]);
 assert.throws(()=>canonicalRow('+09:00 1h (30m) [[Nota]]'));
 assert.deepEqual(shape('+09:00 1h (1h)'),[['09:00',60,0]]);
});
test('baseline P01: canonical blocks accept recognized compact syntax only',()=>{
 const source='@Studio = 2h\n- 30m = 3 +09:00 @Studio';
 const {budgets,slots}=parseAreaRegister(source,areas);
 assert.equal(budgets[0].assigned,5400);
 assert.deepEqual(slots.map(s=>[s.start,s.minutes]),[['09:00',30],['09:30',30],['10:00',30]]);
 assert.throws(()=>parseAreaRegister('@Studio = 2h\n- 30m @Lavoro',areas),/Riga 2/);
 assert.throws(()=>parseAreaRegister('@Studio = 2h\n+09:00 [[Nota]] 1h',areas),/Riga 2/);
});
test('baseline P04: duration bounds, residual cycles and extended clocks',()=>{
 assert.equal(canonicalMinutes('1h30m'),90);
 assert.equal(canonicalMinutes('0m',true),0);
 assert.throws(()=>canonicalMinutes('1h60m'));
 assert.throws(()=>canonicalMinutes('1441m'));
 assert.deepEqual(shape('+23:30 1h30m (40m)'),[['23:30',40,0],['00:10',40,1],['00:50',10,1]]);
 assert.throws(()=>canonicalRow('+47:45 30m'));
});
test('baseline P06: explicit estimates, quota, pause policy and task metadata',()=>{
 const line='- [ ] Lettura ⌚️2x40m=15m! +09:00 +10:00 @Studio 🔼 📅 2090-10-10 🔁 every day 🆔 a ⛔ b, c ^existing';
 const t=parseTask(line);
 assert.equal(t.count,2);assert.equal(t.minutes,40);assert.equal(t.seconds,900);
 assert.equal(t.noBreak,true);assert.equal(t.area,'Studio');assert.equal(t.taskId,'a');
 assert.equal(t.id,'existing');assert.deepEqual(t.depends,['b','c']);
 assert.equal(taskWorkSeconds(t),1800);
 assert.deepEqual(startsFor(t,'2090-10-10').map(s=>s.start),['09:00','10:00']);
 const stamped=markTask(line,t.id,'2090-10-10',t.token);
 assert.ok(stamped.includes('🔁 every day'));
 assert.equal(parseTask(stamped).signature,t.token);
 assert.ok(parseTask('- [ ] Lettura ⌚️40m').error);
 assert.equal(fileTasks('---\n- [ ] Example ⌚️1x30m\n---\n~~~md\n- [ ] Example ⌚️1x30m\n~~~\n- [ ] Plain',true).length,1);
});
test('baseline P09: replay an unmarked long plan and a completed precise row without changing their identities or credit',()=>{
 const date='2090-10-10',blockId='parser-baseline',state=normalizeArchive({sessions:[]});
 const source='@Studio = 3h\n+09:00 1h [[A]]\n+11:00 1h (1h) done=3599s [[B]] <!-- tempvs-start:12345 --> <!-- tempvs-allocation:slot-history -->';
 let sequence=0;
 const plan=()=>prepareDailyPlan({source,date,blockId,state,now:new Date(date+'T08:00:00'),id:()=> 'generated-'+(++sequence)});
 applyDailyPlan(state,plan());
 const snapshot=()=>state.history.map(r=>[r.sessionId,r.start,r.minutes,r.completedSeconds,r.linkedNotes]);
 const original=snapshot();
 assert.equal(original.length,2);
 assert.equal(original[0][2],60);
 assert.equal(original[1][0],'history');
 assert.equal(original[1][3],3599);
 const totals=()=>retrospectiveTotals(state,()=> 'daily.md',p=>p+'.md');
 assert.equal(totals().get('B.md').get('Studio'),3599);
 assert.equal(totals().has('A.md'),false);
 applyDailyPlan(state,plan());
 assert.deepEqual(snapshot(),original);
 assert.equal(totals().get('B.md').get('Studio'),3599);
 assert.equal(new Date(state.sessions.find(s=>s.id==='history').timerStartedAt).getTime(),new Date(date+'T11:00:12.345').getTime());
});
test('baseline P09: current linked writer omits a 30m cycle and reparses it as 60m',()=>{
 const line=formatCanonicalRow({minutes:60,cycleMinutes:30,linkedNotes:[{path:'A'}]});
 assert.equal(line,'+ 1h [[A]]');
 assert.deepEqual(shape(line),[[null,60,0]]);
});
test('D009 baseline: segmentation alone does not change completed gross credit',()=>{
 const date='2090-10-10';
 const credit=source=>{
  const state=normalizeArchive({sessions:[]});let n=0;
  applyDailyPlan(state,prepareDailyPlan({source,date,blockId:'daily',state,id:()=> 'id-'+(++n)}));
  const totals=retrospectiveTotals(state,()=> 'daily.md',p=>p+'.md');
  return {gross:state.history.reduce((sum,r)=>sum+r.minutes*60,0),completed:state.history.reduce((sum,r)=>sum+(r.completedSeconds||0),0),a:totals.get('A.md')?.get('Studio'),b:totals.get('B.md')?.get('Studio')};
 };
 const one=credit('@Studio = 1h\n+09:00 1h (1h) done=3599s [[A]] [[B]]');
 const two=credit('@Studio = 1h\n+09:00 30m done [[A]] [[B]]\n+09:30 30m done=1799s [[A]] [[B]]');
 assert.deepEqual(one,two);
 assert.equal(one.completed,3599);
 assert.equal(one.a+one.b,3599);
});
test.todo('D004/D009: new linked planning uses the approved default cycle; preserve historical gross, actual work, explicit quotas and completion without duplicate credit');
test.todo('D005: gross shorthand with residual 40m must plan [30,10] without uniform-duration multiplication');
test.todo('D006/P03: PWA duplicate fields and due/long-term conflicts must be rejected in both orders; preserve alias pipes');
test.todo('D006/P07: canonical token order for output, unambiguous alternative order on input, with shared source spans');

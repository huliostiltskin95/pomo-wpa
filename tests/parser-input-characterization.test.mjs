import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {localDateString} from '../core/tempo-core.js';
import {TASK_AREAS,normalizeTask,parseTaskTags} from '../core/tempo-tasks.js';
import {syntaxTokens,wikiTokens} from '../obsidian/syntax.js';
import {parseAreaRegister} from '../obsidian/area-register.js';
import {parseTask,suggestRange} from '../obsidian/task-syntax.js';
import {withMembers,recordedShares} from '../obsidian/shared-sessions.js';
import {retrospectiveTotals} from '../obsidian/retrospective.js';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan,findDailyBlocks,replaceDailyBlock} from '../obsidian/daily-plan.js';

// Temporary characterization seam: execute the actual nested functions from
// agenda.js, not a copied implementation. Remove when phase 2 exposes a pure parser.
// Deliberately fail if the source boundaries move rather than silently test a substitute.
function harness(){
 const source=readFileSync(new URL('../agenda.js',import.meta.url),'utf8');
 const start=source.indexOf('  const due = value => {'),end=source.indexOf('  function previewQuick()',start);
 assert.ok(start>=0&&end>start,'Legacy parser boundary moved: replace this seam with the pure parser.');
 let clock=new Date(2090,9,10,12), ids=0;
 class FixedDate extends Date { constructor(...args){super(...(args.length?args:[+clock]));} static now(){return +clock;} }
 const parse=runInNewContext(source.slice(start,end)+'\nparseBulk;',{
  Date:FixedDate, localDateString,TASK_AREAS,normalizeTask,parseTaskTags,uuid:()=> 'fixture-'+(++ids)
 });
 return {parse,setClock:d=>{clock=d;},ids:()=>ids};
}
test('P03 baseline: duplicate singleton fields silently take the last value',()=>{
 const {parse}=harness();
 const [t]=parse('Leggere ^Studio ^Lavoro @1h @2h !1 !3 +09:00 +10:00 *2090-10-12 *2090-10-13');
 assert.equal(t.area,'Lavoro');assert.equal(t.estimateMinutes,120);assert.equal(t.priority,'bassa');
 assert.equal(t.plannedStart,'10:00');assert.equal(t.dueDate,'2090-10-13');
});
test('P03 baseline: long-term conflict is asymmetric and wiki alias pipe splits title',()=>{
 const {parse}=harness();
 assert.throws(()=>parse('Leggere *lungo-termine *domani'),/scegli una scadenza/);
 const [t]=parse('Leggere *domani *lungo-termine');
 assert.equal(t.longTerm,true);assert.equal(t.dueDate,'');
 const [alias]=parse('Leggere [[Nota|Titolo]] ^Studio @1h | Appunti');
 assert.equal(alias.title,'Leggere [[Nota');
 assert.equal(alias.description,'Titolo]] ^Studio @1h | Appunti');
 assert.equal(alias.estimateMinutes,null);
});
test('P04 baseline: PWA date/estimate limits and deadline independent of scheduled date',()=>{
 const {parse}=harness();
 const [t]=parse('Leggere ^Studio @1h30m *2090-10-13 +domani_16:30 #Studio/Greco | **Appunti**');
 assert.equal(t.estimateMinutes,90);assert.equal(t.dueDate,'2090-10-13');
 assert.equal(t.plannedDate,'2090-10-11');assert.equal(t.plannedStart,'16:30');
 assert.equal(t.description,'**Appunti**');assert.equal(t.status,'todo');
 assert.equal(parse('Leggere ^Studio @2h *domani')[0].plannedStart,'');
 assert.throws(()=>parse('Leggere @20m'),/multipli di 15/);
 assert.throws(()=>parse('Leggere *2090-02-30'),/Data non valida/);
 assert.throws(()=>parse('Leggere +25:00'),/ora prevista non valida/);
 // Missing duration is accepted by the current textual parser; planner policy is separate.
 assert.equal(parse('Leggere ^Studio +16:30')[0].estimateMinutes,null);
});
test('P05 baseline: identical preview parses allocate IDs and re-evaluate relative dates',()=>{
 const h=harness(), input='Leggere ^Studio @30m *domani +16:30';
 const first=h.parse(input)[0], second=h.parse(input)[0];
 assert.notEqual(first.id,second.id);assert.equal(h.ids(),2);
 assert.equal(first.plannedDate,'2090-10-10');
 h.setClock(new Date(2090,9,11,0,1));
 const third=h.parse(input)[0];
 assert.equal(third.plannedDate,'2090-10-11');assert.equal(third.dueDate,'2090-10-12');
 assert.notEqual(first.createdAt,third.createdAt);
});
test('P06 baseline: area with spaces and area before estimate do not round-trip as one field',()=>{
 assert.equal(parseTask('- [ ] T ⌚️1x30m @Studio avanzato').area,'Studio');
 assert.equal(parseTask('- [ ] T @Studio ⌚️1x30m').area,undefined);
 assert.ok(parseTask('- [ ] T ⌚️1x30m ⌚️1x30m').error);
});
const areas=[{id:'study',name:'Studio'}];
test('P07 baseline: source spans on canonical, alternative and unfinished input',()=>{
 for(const line of ['+09:00 1h [[Nota#I|Titolo]]','+ 1h [[Nota#I|Titolo]] +09:00','+ 1h [[Nota#I|Tit','+25:75 2h']){
  const spans=syntaxTokens(line,areas);
  assert.ok(spans.length);
  assert.ok(spans.every(s=>Number.isInteger(s.from)&&Number.isInteger(s.to)&&s.from>=0&&s.to<=line.length&&s.from<s.to));
  assert.ok(spans.every((s,i)=>i===0||spans[i-1].to<=s.from));
 }
 assert.equal(wikiTokens('+ 1h [[Nota#I|Tit').length,0);
 assert.equal(wikiTokens('+ 1h [[Nota#I|Titolo]]')[0].target,'Nota#I');
 // Highlighting is not validation: invalid time still has a time span.
 assert.ok(syntaxTokens('+25:75 2h',areas).some(s=>s.kind==='time'));
 assert.throws(()=>parseAreaRegister('@Studio = 2h\n+25:75 2h',areas),/Riga 2/);
 assert.ok(suggestRange('- [ ] T ⌚️2x', '- [ ] T ⌚️2x'.length));
});
test('P08 baseline: first error reported with row, preview does not mutate archive',()=>{
 const state=normalizeArchive({sessions:[]}),before=JSON.stringify(state);
 const source='@Studio = 2h\n+09:00 30m\n+25:75 2h\n+ 0m';
 assert.throws(()=>prepareDailyPlan({source,date:'2090-10-10',blockId:'daily',state}),/Riga 3/);
 assert.equal(JSON.stringify(state),before);
});
test('P09 baseline: local block patch preserves surrounding Markdown and second block',()=>{
 const tail='~~~\r\nTesto [[Nota|Alias]]\r\n~~~TEMPVS\r\nT: 2h @Studio\r\n~~~\r\n';
 const text='Introduzione\r\n~~~TEMPVS\r\n@Studio = 2h\r\n+ 1h\r\n'+tail;
 const [block]=findDailyBlocks(text);
 assert.ok(block);
 const next=replaceDailyBlock(text,block,'@Studio = 2h\n+ 30m');
 assert.ok(next.startsWith('Introduzione\r\n~~~TEMPVS\r\n'));
 assert.ok(next.endsWith(tail));
 assert.equal(findDailyBlocks(next)[1].source,'T: 2h @Studio');
 assert.equal(findDailyBlocks(next)[0].source.replace(/\r\n/g,'\n'),'@Studio = 2h\n+ 30m');
});

test('D009 baseline: equal total is not sufficient to guarantee identical note credit after regrouping',()=>{
 const date='2090-10-10';
 const credit=source=>{
  const state=normalizeArchive({sessions:[]});let n=0;
  applyDailyPlan(state,prepareDailyPlan({source,date,blockId:'daily',state,id:()=> 'id-'+(++n)}));
  const totals=retrospectiveTotals(state,()=> 'daily.md',p=>p+'.md');
  return [state.history.reduce((sum,r)=>sum+r.completedSeconds,0),totals.get('A.md').get('Studio'),totals.get('B.md').get('Studio')];
 };
 const one=credit('@Studio = 1h\n+09:00 1h (1h) done=3598s [[A]] [[B]]');
 const two=credit('@Studio = 1h\n+09:00 30m done=1799s [[A]] [[B]]\n+09:30 30m done=1799s [[A]] [[B]]');
 assert.deepEqual(one,[3598,1799,1799]);
 assert.deepEqual(two,[3598,1800,1798]);
 // Existing credits must not be silently recomputed by regrouping.
});
test('D009 baseline: completed shared row retains actual task credits, explicit no-break policy and identity on replay',()=>{
 const date='2090-10-10', state=normalizeArchive({sessions:[]});
 const members=[{path:'A.md#^a',label:'⌚ A',seconds:1200,actualSeconds:1000,noBreak:true},{path:'B.md#^b',label:'⌚ B',seconds:1800,actualSeconds:1500,noBreak:true}];
 const row=withMembers('+09:00 1h (1h) done=3000s','shared-history',members,true,true,'off',2500);
 const source='@Studio = 1h\n'+row;
 let n=0;
 const plan=()=>prepareDailyPlan({source,date,blockId:'daily',state,id:()=> 'id-'+(++n)});
 applyDailyPlan(state,plan());
 const snapshot=()=>{const r=state.history[0];return {id:r.sessionId,minutes:r.minutes,completed:r.completedSeconds,work:r.actualWorkSeconds,pause:r.pauseMode,members:r.members,shares:recordedShares(r,r.completedSeconds).shares.map(m=>m.share),breakEnabled:state.sessions[0].breakEnabled};};
 const before=snapshot();assert.equal(before.id,'shared-history');assert.equal(before.minutes,60);
 assert.equal(before.completed,3000);assert.equal(before.work,2500);assert.equal(before.pause,'off');
 assert.deepEqual(before.shares,[1000,1500]);assert.deepEqual(before.members,members);
 assert.equal(before.breakEnabled,false);
 applyDailyPlan(state,plan());assert.deepEqual(snapshot(),before);
});

 
// Active PWA simple planner, distinct from the dormant Agenda task parser.
test('active PWA baseline: decimal durations, modifier order, explicit range residual and context limits',async()=>{
 const {parseQuick}=await import('../core/tempo-simple.js');
 const areas=[{id:'study',name:'Studio avanzato'}];
 const a=parseQuick('Studio avanzato @1,5h +09:00 ~40m !5m',areas);
 const b=parseQuick('studio avanzato @90m !5m ~40m +09:00',areas);
 assert.deepEqual(a,b);
 assert.deepEqual(a,[{area:'Studio avanzato',areaId:'study',minutes:90,start:'09:00',focusMinutes:40,customBreakMinutes:5}]);
 assert.equal(parseQuick('Studio avanzato @20m',areas)[0].minutes,20);
 assert.equal(parseQuick('Studio avanzato @1.5m',areas)[0].minutes,2);
 const slots=parseQuick('Studio avanzato +23:45-01:10 -30m',areas);
 assert.deepEqual(slots.map(r=>[r.start,r.dayOffset||0,r.minutes,r.unusedMinutes||0]),[['23:45',0,30,0],['00:15',1,30,25]]);
 assert.throws(()=>parseQuick('Studio avanzato @1h30m',areas),/Riga 1/);
 assert.throws(()=>parseQuick('Studio avanzato @1h +09:00\nStudio avanzato @1h +09:00 +10:00',areas),/Riga 2/);
});
test('D009 baseline: changing segmentation of a running canonical row can shorten the timer and drop paused state',()=>{
 const date='2090-10-10', blockId='active-baseline',state=normalizeArchive({sessions:[]});let n=0;
 const plan=(source,now)=>prepareDailyPlan({source,date,blockId,state,now:new Date(date+'T'+now),id:()=> 'active-'+(++n)});
 const initial='@Studio = 1h\n+09:00 1h [[A]]';
 applyDailyPlan(state,plan(initial,'08:00:00'));
 const active=state.sessions[0],id=active.id;
 active.actualSeconds=420;active.paused=true;
 const unchanged=plan(initial,'09:10:00');
 applyDailyPlan(state,unchanged);
 assert.equal(state.sessions[0].id,id);
 assert.equal(state.sessions[0].actualSeconds,420);
 assert.equal(state.sessions[0].paused,true);
 const split='@Studio = 1h\n+09:00 30m [[A]]\n+09:30 30m [[A]]';
 const proposed=plan(split,'09:10:00');
 assert.equal(state.sessions.length,1); // preparation is not a commit
 applyDailyPlan(state,proposed);
 assert.equal(state.sessions.length,2);
 const first=state.sessions.find(s=>s.id===id);
 assert.ok(first);assert.equal(first.actualSeconds,420);
 assert.equal(first.end,'09:30');assert.equal(first.paused,undefined);
 // Characterizes a baseline risk, not the desired new behavior.
});
test('DST baseline: Rome gap and fold are not distinguishable in clock-only PWA records',async()=>{
 const {execFileSync}=await import('node:child_process');
 const moduleUrl=new URL('../core/tempo-core.js',import.meta.url).href;
 const script='import {dateTime,sessionBounds} from '+JSON.stringify(moduleUrl)+';'+
 'const gap=dateTime("2026-03-29","02:30");const fold=sessionBounds({date:"2026-10-25",start:"02:30",end:"02:30"});'+
 'console.log(JSON.stringify({gap:gap.toISOString(),fold:(fold.end-fold.start)/60000}));';
 const r=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',script],{env:{...process.env,TZ:'Europe/Rome'},encoding:'utf8'}));
 assert.equal(r.gap,'2026-03-29T01:30:00.000Z'); // nonexistent 02:30 becomes 03:30 local
 assert.equal(r.fold,1500); // identical clocks across the fold are read as next day
});


test('D009 baseline: omitting a running register slot removes both its timer and history record',()=>{
 const date='2090-10-10', blockId='active-omit',state=normalizeArchive({sessions:[]});let n=0;
 const source='@Studio = 1h\n+09:00 1h [[A]]';
 const plan=(input,now)=>prepareDailyPlan({source:input,date,blockId,state,previousSource:source,now:new Date(date+'T'+now),id:()=> 'omit-'+(++n)});
 applyDailyPlan(state,plan(source,'08:00:00'));
 const active=state.sessions[0],id=active.id;
 active.actualSeconds=420;active.paused=true;
 const before=JSON.stringify(state);
 const proposal=plan('@Studio = 1h','09:10:00');
 assert.equal(JSON.stringify(state),before);
 assert.ok(proposal.removeIds.includes(id));
 applyDailyPlan(state,proposal);
 assert.equal(state.sessions.some(s=>s.id===id),false);
 assert.equal(state.history.some(h=>h.sessionId===id),false);
 assert.ok(state.syncDeleted.sessions.includes(id));
 assert.ok(state.syncDeleted.history.includes(id));
 // Baseline loss: future parser must reject unintentional omission of active data.
});
test('D009 baseline: individual 1.2.0 writer and JSON archive reload preserve precision, credit and stable identity',async()=>{
 const {canonicalSessionLine}=await import('../obsidian/canonical-session.js');
 const date='2090-10-10',blockId='writer-reload';
 const input='@Studio = 1h\n+09:00 1h (1h) done=3599s [[A|Alias]] <!-- tempvs-start:12345 --> <!-- tempvs-allocation:slot-history -->';
 const seed=normalizeArchive({sessions:[]});
 const apply=(state,source)=>applyDailyPlan(state,prepareDailyPlan({source,date,blockId,state,now:new Date(date+'T12:00:00'),id:()=> 'unexpected-id'}));
 apply(seed,input);
 const written='@Studio = 1h\n'+canonicalSessionLine(seed.history[0],seed.sessions[0],date);
 assert.ok(written.includes('slot-history'));assert.ok(written.includes('done=3599s'));
 assert.ok(written.includes('tempvs-start:12345'));
 const snapshot=state=>({
  history:state.history.map(h=>[h.sessionId,h.minutes,h.completedSeconds,h.linkedNotes]),
  sessions:state.sessions.map(s=>[s.id,s.timerStartedAt,s.timerEndsAt,s.completedSeconds]),
  credit:retrospectiveTotals(state,()=> 'daily.md',p=>p+'.md').get('A.md')?.get('Studio')
 });
 const expected=snapshot(seed);assert.equal(expected.credit,3599);
 const reloaded=normalizeArchive(JSON.parse(JSON.stringify(seed)));
 apply(reloaded,written);assert.deepEqual(snapshot(reloaded),expected);
 const fresh=normalizeArchive({sessions:[]});apply(fresh,written);
 assert.deepEqual(snapshot(fresh),expected);
 apply(fresh,written);assert.deepEqual(snapshot(fresh),expected);
 assert.ok(!fresh.syncDeleted.history?.includes('history'));
});

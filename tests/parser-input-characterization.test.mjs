import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {localDateString} from '../core/tempo-core.js';
import {TASK_AREAS,normalizeTask,parseTaskTags} from '../core/tempo-tasks.js';
import {syntaxTokens,wikiTokens} from '../obsidian/syntax.js';
import {parseAreaRegister} from '../obsidian/area-register.js';
import {parseTask,suggestRange} from '../obsidian/task-syntax.js';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,findDailyBlocks,replaceDailyBlock} from '../obsidian/daily-plan.js';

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
 const text='Introduzione\r\n~~~TEMPVS\r\n@Studio = 2h\r\n+ 1h\r\n~~~\r\nTesto [[Nota|Alias]]\r\n';
 const [block]=findDailyBlocks(text);
 assert.ok(block);
 const next=replaceDailyBlock(text,block,'@Studio = 2h\n+ 30m');
 assert.ok(next.startsWith('Introduzione\r\n~~~TEMPVS\r\n'));
 assert.ok(next.endsWith('~~~\r\nTesto [[Nota|Alias]]\r\n'));
 assert.equal(findDailyBlocks(next)[0].source.replace(/\r\n/g,'\n'),'@Studio = 2h\n+ 30m');
});

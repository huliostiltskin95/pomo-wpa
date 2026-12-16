import test from 'node:test';
import assert from 'node:assert/strict';
import {diagnoseCanonicalRegister,parseAreaRegister} from '../obsidian/area-register.js';

const areas=[{id:'s',name:'Studio'},{id:'p',name:'Personale'}];

test('canonical diagnostics collect independent errors with original UTF-16 CRLF spans',()=>{
 const source=['@Studio = 5h','  +99:00 30m [[📚|Test]]','+','@Inesistente = 1h','+08:00 1h','@Personale = 1h',' +09:00 0m','+10:00 30m'].join('\r\n');
 const errors=diagnoseCanonicalRegister(source,areas);
 assert.deepEqual(errors.map(d=>[d.code,d.line,d.column,d.status]),[
  ['DAILY_ROW',2,3,'invalid'],['DAILY_ROW',3,1,'incomplete'],
  ['DAILY_BUDGET',4,1,'invalid'],['DAILY_ROW',7,2,'invalid']
 ]);
 assert.deepEqual(errors.map(d=>source.slice(d.span.start,d.span.end)),[
  '+99:00 30m [[📚|Test]]','+','@Inesistente = 1h','+09:00 0m'
 ]);
 assert.ok(errors.every(d=>d.remedy&&d.endColumn>d.column));
 assert.deepEqual(diagnoseCanonicalRegister(source,areas),errors);
 assert.throws(()=>parseAreaRegister(source,areas),/Riga 2: Orario non valido/);
});

test('diagnostic recovery respects incomplete headers, reader profiles and strict acceptance',()=>{
 const source='@Studio =\n+09:00 30m\n@Personale = 1h\n+09:00 30m';
 assert.deepEqual(diagnoseCanonicalRegister(source,areas).map(d=>[d.line,d.status]),[[1,'incomplete']]);
 assert.throws(()=>parseAreaRegister(source,areas),/Riga 1/);
 const row='@Studio = 1h\n+09:00 1h (30m) [[Nota]]';
 assert.equal(diagnoseCanonicalRegister(row,areas).length,1);
 assert.deepEqual(diagnoseCanonicalRegister(row,areas,{candidate:true}),[]);
 assert.equal(parseAreaRegister(row,areas,undefined,{candidate:true}).slots.length,2);
 assert.deepEqual(diagnoseCanonicalRegister('Studio @1h',areas),[]);
});

import {physicalDailyBlocks} from '../obsidian/daily-plan.js';
import {editorDiagnosticSpans} from '../obsidian/syntax-editor.js';

test('editor diagnostics map physical fence spans without touching outside Markdown',()=>{
 const markdown=['# Nota 📚','~~~TEMPVS','@Studio = 1h','  +99:00 30m [[📚|Test]]','+','~~~','Testo esterno'].join('\r\n');
 const [block]=physicalDailyBlocks(markdown,true);
 const spans=editorDiagnosticSpans(block,areas);
 assert.deepEqual(spans.map(d=>[markdown.slice(d.from,d.to),d.status]),[
  ['+99:00 30m [[📚|Test]]','invalid'],['+','incomplete']
 ]);
 assert.ok(spans.every(d=>d.from>=block.start&&d.to<=block.end));
 const [scoped]=physicalDailyBlocks('~~~TEMPVS @Studio = 1h\n+99:00 30m\n~~~',true);
 assert.deepEqual(editorDiagnosticSpans(scoped,areas),[]);
 const [unclosed]=physicalDailyBlocks('~~~TEMPVS\n@Studio = 1h\n+',true);
 assert.equal(editorDiagnosticSpans(unclosed,areas)[0].status,'incomplete');
});

test('canonical clock prefixes remain non-saveable and distinguish impossible digits',()=>{
 for(const [row,status] of [
  ['+','incomplete'],['+0','incomplete'],['+4','incomplete'],
  ['+09','incomplete'],['+09:','incomplete'],['+09:5','incomplete'],
  ['+47:5','incomplete'],['+09:00','incomplete'],
  ['+5','invalid'],['+48','invalid'],['+99:','invalid'],
  ['+09:6','invalid'],['+09:60','invalid']
 ]){
  const source='@Studio = 1h\n'+row;
  const [d]=diagnoseCanonicalRegister(source,areas);
  assert.equal(d.status,status,row);
  assert.equal(source.slice(d.span.start,d.span.end),row);
  assert.throws(()=>parseAreaRegister(source,areas),/Riga 2/,row);
 }
 assert.deepEqual(diagnoseCanonicalRegister('@Studio = 1h\n+09:00 30m',areas),[]);
});

import {canonicalRowTokens,canonicalRow,canonicalSlots} from '../obsidian/canonical-daily.js';
import {syntaxTokens,wikiTokens} from '../obsidian/syntax.js';

test('canonical lexer and renderer share physical spans and preserve candidate meaning',()=>{
 const line='  +23:30 1h30m (40m) [[📚#I|Titolo con spazi]]  ';
 const {tokens,error}=canonicalRowTokens(line);
 assert.equal(error,null);
 assert.deepEqual(tokens.map(t=>[t.kind,line.slice(t.from,t.to)]),[
  ['time','+23:30'],['duration','1h30m'],['cycle','(40m)'],['wiki','[[📚#I|Titolo con spazi]]']
 ]);
 const row=canonicalRow(line,{candidate:true});
 assert.deepEqual(canonicalSlots(row).map(s=>[s.start,s.dayOffset,s.minutes]),[
  ['23:30',0,40],['00:10',1,40],['00:50',1,10]
 ]);
 const spans=syntaxTokens(line,areas);
 assert.deepEqual(spans.map(t=>[t.kind,line.slice(t.from,t.to)]),[
  ['time','+23:30'],['duration','1h30m'],['punctuation','('],['duration','40m'],
  ['punctuation',')'],['punctuation','[['],['link','📚'],['section','#I'],
  ['punctuation','|'],['alias','Titolo con spazi'],['punctuation',']]']
 ]);
 assert.ok(spans.every((s,i)=>s.from<s.to&&(!i||spans[i-1].to<=s.from)));
 assert.equal(wikiTokens(line)[0].target,'📚#I');
 assert.throws(()=>canonicalRow(line),/una sola sessione/);
});

test('canonical lexical recognition is not validation and leaves legacy and incomplete rows usable',()=>{
 const line='+ 1h [[Nota|alias]] +09:00 (40m)';
 assert.equal(canonicalRowTokens(line).error,null);
 assert.equal(canonicalRow(line,{candidate:true}).cycle,40);
 for(const invalid of ['+99:00 30m','+ 30m 1h','+ 30m +09:00 +10:00','+ 1h60m']){
  assert.equal(canonicalRowTokens(invalid).error,null);
  assert.throws(()=>canonicalRow(invalid,{candidate:true}));
  assert.ok(syntaxTokens(invalid,areas).length);
 }
 const partial='+ 1h [[Nota#I|Tit';
 assert.equal(wikiTokens(partial).length,0);
 assert.ok(syntaxTokens(partial,areas).some(t=>t.kind==='alias'));
 assert.throws(()=>canonicalRow('+09:',{candidate:true}));
 const legacy='  - 2-3 +18:00';
 assert.deepEqual(syntaxTokens(legacy,areas).map(t=>[t.kind,legacy.slice(t.from,t.to)]),[
  ['punctuation','-'],['count','2-3'],['time','+18:00']
 ]);
});

test('invalid canonical clock focus maps to exact physical source without changing primary range',()=>{
 const source='@Studio = 1h\r\n  + 30m +09:60 [[📚#I|Titolo]]';
 const [d]=diagnoseCanonicalRegister(source,areas);
 assert.equal(d.column,3);
 assert.equal(d.focusColumn,9);
 assert.equal(source.slice(d.span.start,d.span.end),'+ 30m +09:60 [[📚#I|Titolo]]');
 assert.equal(source.slice(d.focusSpan.start,d.focusSpan.end),'+09:60');
 assert.throws(()=>parseAreaRegister(source,areas),/Riga 2: Orario non valido/);
 const markdown='# Nota 📚\r\n~~~TEMPVS\r\n'+source+'\r\n~~~';
 const [block]=physicalDailyBlocks(markdown,true);
 const [span]=editorDiagnosticSpans(block,areas);
 assert.equal(markdown.slice(span.focusFrom,span.focusTo),'+09:60');
 const [duplicate]=diagnoseCanonicalRegister('@Studio = 1h\n+99:00 30m +09:60',areas);
 assert.equal(duplicate.focusSpan,undefined);
 const [prefix]=diagnoseCanonicalRegister('@Studio = 1h\n+09:',areas);
 assert.equal(prefix.focusSpan,undefined);
});

import {canonicalSpacingSuggestion} from '../obsidian/area-register.js';

test('canonical whitespace suggestions are local, explicit and validated under the same profile',()=>{
 const raw='  +09:0030m [[📚#I|Titolo]]';
 const source='@Studio = 1h\r\n'+raw;
 const [d]=diagnoseCanonicalRegister(source,areas);
 const patch=d.suggestion;
 assert.equal(patch.kind,'insert-space');
 assert.equal(patch.from,patch.to);
 assert.equal(patch.replacement,'  +09:00 30m [[📚#I|Titolo]]');
 const fixed=source.slice(0,patch.from)+patch.insert+source.slice(patch.to);
 assert.equal(fixed,'@Studio = 1h\r\n'+patch.replacement);
 assert.equal(parseAreaRegister(fixed,areas).slots[0].minutes,30);
 assert.throws(()=>parseAreaRegister(source,areas),/Riga 2/);
 for(const row of ['+99:0030m','+09:000m','+09:0030m done','+09:0030m <!-- tempvs-allocation:slot-x -->','+09:0030m (30m) +10:00','+09:0030m [[Nota']){
  assert.equal(canonicalSpacingSuggestion(row),null,row);
 }
 assert.equal(canonicalSpacingSuggestion('+09:001h (30m) [[Nota]]'),null);
 assert.ok(canonicalSpacingSuggestion('+09:001h (30m) [[Nota]]',{candidate:true}));
 assert.equal(diagnoseCanonicalRegister('@Inesistente = 1h\n+09:0030m',areas)[0].suggestion,undefined);
});

import {budgetCompletion} from '../obsidian/syntax-editor.js';

test('canonical budget completion is scoped, explicit and uses physical UTF-16 ranges',()=>{
 const text='# 📚\r\n~~~TEMPVS\r\n@Stu\r\n~~~';
 const pos=text.indexOf('@Stu')+4;
 const completion=budgetCompletion(text,pos,areas);
 assert.equal(text.slice(completion.from,completion.to),'Stu');
 assert.deepEqual(completion.options.map(o=>[o.label,o.apply]),[['Studio','Studio = ']]);
 const partial=text.slice(0,completion.from)+completion.options[0].apply+text.slice(completion.to);
 assert.throws(()=>parseAreaRegister(physicalDailyBlocks(partial)[0].source,areas));
 const amount=partial.replace(' = ',' = 30');
 const at=amount.indexOf('30')+2;
 const units=budgetCompletion(amount,at,areas);
 assert.deepEqual(units.options.map(o=>o.label),['30m']);
 const fixed=amount.slice(0,units.from)+units.options[0].label+amount.slice(units.to);
 assert.equal(parseAreaRegister(physicalDailyBlocks(fixed)[0].source,areas).budgets[0].seconds,1800);
 const configured=[...areas,{id:'x',name:'Studio avanzato'}];
 const two='~~~TEMPVS\n@Studio = 1h\n@Stu\n~~~';
 assert.deepEqual(budgetCompletion(two,two.lastIndexOf('@Stu')+4,configured).options.map(o=>o.label),['Studio avanzato']);
});

test('budget completion avoids legacy, scoped, nested, duplicate and trailing source edits',()=>{
 for(const source of [
  '@Stu',
  '~~~TEMPVS @Studio = 1h\n@Stu\n~~~',
  '~~~~text\n~~~TEMPVS\n@Stu\n~~~\n~~~~',
  '~~~TEMPVS\nStudio @1h\n@Stu\n~~~',
  '~~~TEMPVS\n@Studio = 1h\n@Stu\n~~~',
  '~~~TEMPVS\n@Stu = 1h\n~~~',
  '~~~TEMPVS\n@Stu\n~~~\n~~~TEMPVS\n@Personale = 1h\n~~~'
 ]){
  assert.equal(budgetCompletion(source,source.lastIndexOf('@Stu')+4,areas),null,source);
 }
});

import {canonicalTextPreview} from '../obsidian/daily-summary.js';

test('canonical text preview returns exact ordinary-reader totals and never partial invalid groups',()=>{
 const source='@Studio = 2h\r\n+23:30 1h30m (40m)\r\n+09:00 30m done=1799s [[📚#I|Titolo]]';
 const result=canonicalTextPreview(source,areas);
 assert.deepEqual(result.diagnostics,[]);
 const [g]=result.groups;
 assert.deepEqual([g.budgetSeconds,g.assigned,g.planned,g.recorded,g.remaining,g.count],[7200,7200,5400,1799,0,4]);
 assert.deepEqual(g.rows.slice(0,3).map(r=>[r.start,r.dayOffset,r.minutes]),[['23:30',0,40],['00:10',1,40],['00:50',1,10]]);
 assert.deepEqual(canonicalTextPreview(source,areas),result);
 const invalid=canonicalTextPreview('@Studio = 2h\n+99:00 30m\n+',areas);
 assert.equal(invalid.groups.length,0);
 assert.deepEqual(invalid.diagnostics.map(d=>[d.line,d.status]),[[2,'invalid'],[3,'incomplete']]);
 assert.equal(canonicalTextPreview('Studio @1h',areas).diagnostics[0].code,'DAILY_CANONICAL_REQUIRED');
 assert.equal(canonicalTextPreview('@Studio = 1h\n+09:00 1h (30m) [[Nota]]',areas).groups.length,0);
});

import {findDailyBlocks,replaceDailyBlock} from '../obsidian/daily-plan.js';

test('daily block patches preserve unchanged physical lines, mixed endings and a no-op byte for byte',()=>{
 const original='# 📚\r\n~~~TEMPVS\n@Studio = 2h\r\n+ 30m\n+09:00 30m done=1799s [[A|Titolo]] <!-- tempvs-allocation:slot-history -->\r\n~~~\nEsterno\r\n~~~TEMPVS\r\nT: 2h @Studio\r\n~~~\r\n';
 const [block]=findDailyBlocks(original);
 assert.equal(replaceDailyBlock(original,block,block.source.replace(/\r\n/g,'\n')),original);
 const changed=replaceDailyBlock(original,block,block.source.replace('+ 30m','+ 40m'));
 const expected=original.replace('+ 30m\n','+ 40m\r\n');
 assert.equal(changed,expected);
 assert.equal(findDailyBlocks(changed)[1].source,'T: 2h @Studio');
 const [after]=findDailyBlocks(changed);
 assert.equal(replaceDailyBlock(changed,after,after.source),changed);
 const empty='~~~TEMPVS\n~~~\r\n';
 assert.equal(replaceDailyBlock(empty,findDailyBlocks(empty)[0],''),empty);
 const lf='Altro\r\n~~~TEMPVS\n@Studio = 1h\n+ 30m\n~~~\n';
 assert.equal(replaceDailyBlock(lf,findDailyBlocks(lf)[0],'@Studio = 1h\n+ 40m'),lf.replace('+ 30m','+ 40m'));
});

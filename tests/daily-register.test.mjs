import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {creditedWork,parseRegister} from '../obsidian/daily-register.js';

test('registro giornaliero: lordo, sessioni senza orario, correzioni e cancellazioni',()=>{
 let state=normalizeArchive({sessions:[]}),sequence=0,previousSource;
 const apply=source=>{
  const proposal=prepareDailyPlan({state,source,previousSource,date:'1995-01-01',blockId:'daily',id:()=>String(++sequence)});
  applyDailyPlan(state,proposal);state=normalizeArchive(state);previousSource=source;
 };
 const source='date: 1995-01-01\nStudio @2h 14:00 = 4\n- [[Aritmetica]]\n- [[Geometria|Geo]]\n- [[Fisica]]\nPersonale @1h = 1\n- [[Spesa]]';
 apply(source);const ids=state.history.map(h=>h.sessionId);
 apply(source);assert.deepEqual(state.history.map(h=>h.sessionId),ids);
 assert.deepEqual(state.history.map(h=>h.start),['14:00','14:30','15:00','15:30',null]);
 assert.equal(state.sessions.length,4);
 state.sessions[0].actualSeconds=1500;
 const totals=()=>Object.fromEntries(creditedWork(state,()=>null,()=>null));
 assert.deepEqual(totals(),{'Aritmetica.md':1800,'Geometria.md':1800,'Fisica.md':1800,'Spesa.md':3600});
 apply('Studio @8h = 1\n- [[Fisica|Ripasso]]');
 assert.deepEqual(totals(),{'Fisica.md':28800});assert.equal(state.sessions.length,0);
 apply('date: 1995-01-01');assert.deepEqual(totals(),{});assert.equal(state.history.length,0);
});

test('ripartizione esatta e orario per sessione',()=>{
 const areas=normalizeArchive({sessions:[]}).defaults.simple.areas;
 const rows=parseRegister('Studio @1h = 7\n-\n- 23:55 [[A]]',areas);
 assert.deepEqual(rows.map(r=>r.minutes),[9,9,9,9,8,8,8]);
 assert.equal(rows[0].start,null);assert.equal(rows[2].dayOffset,1);
 assert.throws(()=>parseRegister('Studio @1h = 1\n- [[A]]\n- [[B]]',areas));
});

import {freeBudgetSessions,parseAreaRegister} from '../obsidian/area-register.js';
import {getPhase,sessionBounds} from '../core/tempo-core.js';
test('budget e tempo svolto indipendenti, timer con precisione al secondo',()=>{
 const state=normalizeArchive({sessions:[]}),date='2026-11-23',blockId='budget';
 let next=0;
 const plan=source=>prepareDailyPlan({source,date,blockId,state,id:()=>String(++next)});
 const source='Studio @8\n- [[Matematica#Fibonacci|Fibonacci]] @1 = 2\n- [[Geografia#Vaticano|Vaticano]] @60m = 1\n- [[Greco]] @6h = 12\nPersonale @4h\n- [[Personale#Budapest|Budapest]] @1h = 2 +02:50';
 const result=plan(source);
 assert.deepEqual(result.budgets.map(b=>[b.seconds,b.assigned]),[[28800,28800],[14400,3600]]);
 applyDailyPlan(state,result);assert.equal(state.history.length,17);
 assert.deepEqual(state.sessions.map(s=>[s.start,s.end]),[['02:50','03:20'],['03:20','03:50']]);
 assert.equal(creditedWork(state,()=>null,()=>null).get('Personale.md'),3600);
 const short=plan('Studio @60\n- [[Greco]] @65s = 2 +23:59');
 applyDailyPlan(state,short);normalizeArchive(state);
 assert.equal(short.budgets[0].seconds,216000);
 const [first,second]=state.sessions.map(sessionBounds);
 assert.equal(second.start-first.start,33000);assert.equal(second.end-second.start,32000);
 assert.equal(getPhase(state.sessions[0],new Date(+first.start+30000)).kind,'break');
 assert.deepEqual(state.history.map(h=>Math.round(h.minutes*60)),[33,32]);
 assert.equal(getPhase(state.sessions[1],second.start).kind,'work');
 const areas=state.defaults.simple.areas;
 for(const bad of ['[[Greco]] 1h 2 02:50','- [[Greco]] @1h 2 +02:50']){
  assert.throws(()=>parseAreaRegister('Studio @8h\n'+bad,areas),/Prova: - \[\[Greco\]\] @1h = 2 \+02:50/);
 }
 assert.throws(()=>plan('Studio @8h\n- [[A]] [[B]] @1h = 2'),/un solo wikilink/);
 assert.equal(plan('Personale @4h').records.length,0);
});

test('riga autonoma con alias, durata e inizio facoltativo',()=>{
 const state=normalizeArchive({sessions:[]});
 const source='- [[lo-sviluppo-sociale-e-le-relazioni-di-gruppo|Lo sviluppo sociale e le relazioni di gruppo]] 30m = 1 +11:45 @Studio';
 const plan=prepareDailyPlan({state,source,date:'2026-11-23',blockId:'daily',id:()=>'one'});
 assert.deepEqual(plan.sessions.map(s=>[s.area,s.start,s.end]),[['Studio','11:45','12:15']]);
 assert.equal(plan.records[0].linkedNotes[0].label,'Lo sviluppo sociale e le relazioni di gruppo');
 assert.equal(parseAreaRegister(source.replace(' +11:45',''),state.defaults.simple.areas).slots[0].start,null);
});

test('short activities and ranges use the original planners',()=>{
 const state=normalizeArchive({sessions:[]});
 const plan=source=>{
  let id=0;
  return prepareDailyPlan({state,source,date:'2026-11-24',blockId:'daily',now:new Date('2026-11-24T08:00:00'),id:()=>String(++id)});
 };
 const short='Studio 1h x2 11:45 [[Platone#Repubblica|Repubblica]] [[Bibliografia]]';
 const old='- [[Platone#Repubblica|Repubblica]] [[Bibliografia]] 1h = 2 +11:45 @Studio';
 const range='Personale 23:30-01:00 30m [[A]]';
 const oldRange='Personale +23:30-01:00 -30m [[A]]';
 assert.deepEqual(plan(short+'\n'+range).records,plan(old+'\n'+oldRange).records);
 assert.deepEqual(plan(range).sessions,plan(oldRange).sessions);
 assert.deepEqual(plan('Studio 30m [[A]]').records,plan('- [[A]] 30m @Studio').records);
 assert.throws(()=>plan('Studio 1h x0 [[A]]'));
 assert.throws(()=>plan('Studio 1h 25:00 [[A]]'));
});

test('time-first daily syntax preserves scheduling, credits, highlighting and range write-back',async()=>{
 const {serializeDailyPlan,parseDailySource}=await import('../obsidian/daily-plan.js');
 const {syntaxTokens}=await import('../obsidian/syntax.js');
 const state=normalizeArchive({sessions:[]}),date='2026-11-24';
 state.defaults.simple.areas[0].name='Studio greco';
 const plan=source=>{
  let id=0;
  return prepareDailyPlan({state,source,date,blockId:'daily',now:new Date(date+'T08:00:00'),id:()=>String(++id)});
 };
 const link='[[Platone#Repubblica|Repubblica]] [[Bibliografia]]';
 const range='23:30-01:00 30m Studio greco '+link;
 const legacy='Studio greco 23:30-01:00 30m '+link;
 const rows=['11:45 1h x2 Studio greco '+link,'30m Studio greco [[Latino]]',range];
 assert.deepEqual(plan(rows.join('\n')).records,
   plan(['Studio greco 1h x2 11:45 '+link,'Studio greco 30m [[Latino]]',legacy].join('\n')).records);
 assert.deepEqual(plan(range).sessions,plan(legacy).sessions);
 const written=serializeDailyPlan(plan(range).sessions,date,range);
 assert.match(written,/^23:30-00:00 30m Studio greco/);
 assert.deepEqual(parseDailySource(written,state.defaults.simple.areas).map(x=>[x.start,x.dayOffset||0]),
   [['23:30',0],['00:00',1],['00:30',1]]);
 for(const row of rows){
  const area=syntaxTokens(row).find(token=>token.kind==='area');
  assert.equal(row.slice(area.from,area.to),'Studio greco');
 }
 assert.equal(plan('14:00-16:00 30m Studio greco').sessions.length,4);
 assert.throws(()=>plan('25:00 30m Studio greco [[A]]'));
});

test('budget rows receive optional starts without giving credit for planned work',()=>{
 const state=normalizeArchive({sessions:[]}),date='2099-11-25';
 let id=0;
 const plan=source=>prepareDailyPlan({state,source,date,blockId:'daily',id:()=>String(++id)});
 const base=['Studio @8h',...Array.from({length:4},(_,i)=>'- [[Prova '+(i+1)+']] @90m'),'Personale @8h'].join('\n');
 const pending=plan(base);
 assert.equal(pending.budgets[0].assigned,6*3600);
 assert.equal(pending.sessions.length,0);
 applyDailyPlan(state,pending);
 assert.equal(creditedWork(state,()=>null,()=>null).size,0);
 const times=['15:30','17:00','21:00','22:30'];
 const timed=base.replace(/@90m/g,()=>('@90m +'+times.shift()));
 const scheduled=plan(timed);
 assert.deepEqual(scheduled.sessions.map(s=>[s.start,s.end]),[
  ['15:30','17:00'],['17:00','18:30'],['21:00','22:30'],['22:30','00:00']
 ]);
 assert.deepEqual(scheduled.sessions.map(s=>s.id),pending.records.map(r=>r.sessionId));
 applyDailyPlan(state,scheduled);
 assert.equal(creditedWork(state,()=>null,()=>null).size,0);
 state.sessions[0].actualSeconds=120;
 assert.equal(creditedWork(state,()=>null,()=>null).get('Prova 1.md'),120);
 assert.throws(()=>plan(timed.replace('+17:00','+16:45')),/sovrappongono/);
});

test('gross budgets reserve no time on the daily note date',()=>{
 const date='2099-11-25';
 const state=normalizeArchive({sessions:[
  {id:'today',title:'Studio',area:'Studio',date:'2099-11-24',start:'10:00',end:'11:00',workMinutes:25,breakEnabled:true}
 ]});
 const source=['Studio = 8h',...['60m +10:00','90m','60m','90m','60m','60m','60m'].map(
  (duration,index)=>'- [[Nota '+index+'|Lettura '+index+']] @'+duration),'Personale = 8h'].join('\n');
 const plan=text=>prepareDailyPlan({state,source:text,date,blockId:'daily',now:new Date('2099-11-24T09:00')});
 const result=plan(source);
 assert.deepEqual(result.budgets.map(b=>[b.area,b.seconds,b.assigned]),[
  ['Studio',28800,28800],['Personale',28800,0]
 ]);
 assert.equal(result.records.length,7);
 assert.deepEqual(result.sessions.map(s=>[s.date,s.start,s.end]),[[date,'10:00','11:00']]);
 assert.deepEqual(plan(source.replace(/ = /g,' @')).budgets,result.budgets);
 assert.equal(plan('Personale = 8h').records.length,0);
 assert.throws(()=>plan(source.replace('@90m','@90m +10:30')),/sovrappongono/);
});

test('fasce distinte della stessa attività, budget, credito e modifica',()=>{
 const state=normalizeArchive({sessions:[]});
 let next=0;
 const plan=source=>prepareDailyPlan({state,source,date:'2026-11-28',blockId:'daily',id:()=>String(++next)});
 const row='- [[Santrock|Psicologia: p. 110-119]] @1h = 2 ';
 const times='10:00-10:30; 12:30-13:00';
 const result=plan('Studio = 8h\n'+row+times);
 assert.deepEqual(result.sessions.map(s=>[s.start,s.end]),[['10:00','10:30'],['12:30','13:00']]);
 assert.equal(result.budgets[0].assigned,3600);
 applyDailyPlan(state,result);
 assert.equal(creditedWork(state,()=>null,()=>'daily.md',null,{dailyOnly:true}).get('Santrock.md'),3600);
 const moved=plan(row+'23:40-00:00; 00:20-01:00 @Personale');
 assert.deepEqual(moved.sessions.map(s=>[s.date,s.area,s.registerMinutes]),[
  ['2026-11-28','Personale',20],['2026-11-29','Personale',40]]);
 assert.equal(plan(row+times).sessions.length,2);
 const compact=plan(row+'15:00-16:00');
 assert.deepEqual(compact.records.map(r=>[r.start,r.end,r.minutes]),[['15:00','15:30',30],['15:30','16:00',30]]);
 assert.deepEqual(compact.sessions,plan(row+'+15:00').sessions);
 assert.deepEqual(plan(row+'23:45-00:45').records.map(r=>[r.date,r.start,r.end]),[
  ['2026-11-28','23:45','00:15'],['2026-11-29','00:15','00:45']]);
 assert.throws(()=>plan(row+'15:00-15:45'),/somma/);
 assert.throws(()=>plan(row+'15:00-15:20; 16:00-16:20; 17:00-17:20'),/una fascia per ciascuna/);
 assert.throws(()=>plan(row+'10:00-10:30; 12:30-12:40'),/somma/);
 assert.throws(()=>plan(row+'10:00-10:30; 10:20-10:50'),/sovrappongono/);
 assert.throws(()=>plan(row+'10:00-10:30; 25:00-25:30'),/HH:MM/);
});

test('inizi separati da spazi con ore o ore e minuti',()=>{
 const state=normalizeArchive({sessions:[]});
 let id=0;
 const plan=ending=>prepareDailyPlan({state,source:'-[[Studiare]] @2h = 2 '+ending,date:'2026-11-28',blockId:'daily',id:()=>String(++id)});
 const rows=ending=>plan(ending).records.map(r=>[r.start,r.end,r.minutes,r.linkedNotes[0].path]);
 assert.deepEqual(rows('+15 +18'),[['15:00','16:00',60,'Studiare'],['18:00','19:00',60,'Studiare']]);
 assert.deepEqual(rows('+1530 +1830'),rows('+15:30 +18:30'));
 assert.deepEqual(plan('+15').sessions.map(s=>s.start),['15:00','16:00']);
 assert.throws(()=>plan('+15 +18 +20'),/ciascuna/);
 assert.throws(()=>plan('+1560 +18'),/inizio/);
 assert.throws(()=>plan('+15 +1530'),/sovrappongono/);
});


test('sottorighe numerate: orari indipendenti, intervalli di sessioni e lacune',()=>{
 const state=normalizeArchive({sessions:[]}),areas=state.defaults.simple.areas;
 const source='- [[Nota]] @4h = 4\n  - 1 +13:00\n  - 2-3 +18:00\n  - 4 +20:00';
 let id=0;
 const plan=source=>prepareDailyPlan({state,source,date:'2099-12-01',blockId:'daily',id:()=>String(++id)});
 const full=plan(source);
 assert.deepEqual(full.records.map(r=>[r.sessionNumber,r.start,r.end,r.minutes]),[[1,'13:00','14:00',60],[2,'18:00','19:00',60],[3,'19:00','20:00',60],[4,'20:00','21:00',60]]);
 assert.equal(full.warnings.length,0);
 const partial=plan('- [[Nota]] @4h = 4\n\t- 3 +18:00\n  - 1 +13:00\n  - 2');
 assert.deepEqual(partial.records.map(r=>r.start),['13:00',null,'18:00',null]);
 assert.equal(partial.records.reduce((n,r)=>n+r.minutes,0),240);
 assert.ok(partial.warnings.some(w=>w.includes('2 sessioni senza orario')));
 const malformed=plan(source+'\n  - 5 +22:00\n  - 1 +12:00');
 assert.equal(malformed.records.length,4);assert.equal(malformed.records[0].start,'13:00');
 assert.ok(malformed.warnings.some(w=>w.includes('Numerazione fuori')));
 assert.ok(malformed.warnings.some(w=>w.includes('più volte')));
 const conflict=plan('- [[Nota]] @2h = 2\n  - 1 +13:00\n  - 2 +13:30');
 assert.equal(conflict.records.length,2);assert.equal(conflict.sessions.length,1);
 assert.ok(conflict.warnings.some(w=>w.includes('sovrapposta')));
 const midnight=plan('- [[Nota]] @2h = 2\n  - 1-2 +23:30');
 assert.deepEqual(midnight.records.map(r=>[r.date,r.start]),[['2099-12-01','23:30'],['2099-12-02','00:30']]);
 const inline=parseAreaRegister('- [[Nota]] @4h = 4 +13 +18',areas);
 assert.deepEqual(inline.slots.map(s=>s.start),['13:00','18:00',null,null]);
});

test('totali T: per heading, alias, sommario H1 e conservazione delle stime',async()=>{
 const {updateSectionLedgers}=await import('../obsidian/note-ledger.js');
 const state=normalizeArchive({sessions:[]});let id=0;
 const source='- [[Libro#Lettura|Leggi]] @2h = 2\n- [[Libro#Rielaborazione]] @1h = 2\n- [[Libro]] @30m = 1';
 const plan=prepareDailyPlan({state,source,date:'2099-12-01',blockId:'daily',id:()=>String(++id)});
 applyDailyPlan(state,plan);
 const totals=new Map(),sections=new Map();
 creditedWork(state,p=>p+'.md',()=> 'daily.md',totals,{dailyOnly:true,bySection:sections});
 const book=totals.get('Libro.md'),perHeading=sections.get('Libro.md');
 assert.equal(book.get(plan.records[0].area),12600);
 const fence=String.fromCharCode(96).repeat(3),area=plan.records[0].area;
 const md=['# Libro',fence+'TEMPVS','T: 0h @'+area,fence,'## Lettura',fence+'TEMPVS','T: 0/7h @'+area,fence,'## Rielaborazione',fence+'TEMPVS','T: 0/4h @'+area,fence,''].join('\n');
 const updated=updateSectionLedgers(md,book,perHeading);
 assert.ok(updated.includes('T: 210m @'+area));
 assert.ok(updated.includes('T: 2/7h @'+area));
 assert.ok(updated.includes('T: 1/4h @'+area));
 assert.equal(updateSectionLedgers(updated,book,perHeading),updated);
 const corrected=updateSectionLedgers(updated,new Map(),new Map());
 assert.ok(corrected.includes('T: 0/7h @'+area));
 assert.ok(corrected.includes('T: 0/4h @'+area));
});

test('area fences preserve prose and attach a note to the existing timer',async()=>{
 const {findDailyBlocks,replaceDailyBlock}=await import('../obsidian/daily-plan.js');
 const md=['~~~TEMPVS @Studio = 8h','@2h +10:00','~~~','Testo libero','~~~TEMPVS @Personale = 1h','@30m +15:00','~~~'].join('\n');
 const [block]=findDailyBlocks(md);
 const state=normalizeArchive({sessions:[]});
 const prepare=source=>prepareDailyPlan({source,state,date:'2026-12-03',blockId:'daily'});
 const first=prepare(block.source);
 assert.deepEqual(first.sessions.map(s=>[s.area,s.start,s.end]),[['Studio','10:00','12:00'],['Personale','15:00','15:30']]);
 applyDailyPlan(state,first);
 const edited=block.source.replace('@2h +10:00','@2h +10:00 [[Storia]]');
 assert.equal(replaceDailyBlock(md,block,edited),md.replace('@2h +10:00','@2h +10:00 [[Storia]]'));
 const next=prepare(edited);
 assert.equal(next.sessions[0].id,first.sessions[0].id);
 assert.equal(next.sessions[0].linkedNotes[0].path,'Storia');
});

test('split across midnight keeps the budget, note credit, focus and break schedule',async()=>{
 const {findDailyBlocks,replaceDailyBlock}=await import('../obsidian/daily-plan.js');
 const {splitRows,preserveSplitTimer}=await import('../obsidian/split-session.js');
 const {getPhase}=await import('../core/tempo-core.js');
 const md='~~~TEMPVS @Studio\n23:30-00:15 [[Libro#I|Libro]]\n~~~\nProsa\n~~~TEMPVS @Personale = 2h\n@30m +10:00\n~~~';
 const [block]=findDailyBlocks(md);
 const state=normalizeArchive({sessions:[]});
 const prepare=source=>prepareDailyPlan({state,source,date:'2026-12-03',blockId:'daily'});
 const plan=prepare(block.source);
 assert.deepEqual(plan.budgets.map(b=>[b.seconds,b.assigned]),[[null,2700],[7200,1800]]);
 applyDailyPlan(state,plan);
 const [original,other]=state.sessions;
 original.actualSeconds=1200;
 const {rows}=splitRows(original,'2026-12-03','00:01',true);
 assert.deepEqual(rows,['23:30-00:01 [[Libro#I|Libro]]','00:01-00:15 +1d']);
 assert.throws(()=>splitRows(original,'2026-12-03','00:15',true));
 const source=block.source.replace('23:30-00:15 [[Libro#I|Libro]]',rows.join('\n'));
 assert.equal(replaceDailyBlock(md,block,source),md.replace('23:30-00:15 [[Libro#I|Libro]]',rows.join('\n')));
 const changed=prepare(source);
 applyDailyPlan(state,changed);
 const [first,second,untouched]=state.sessions;
 preserveSplitTimer(original,first,second,+new Date('2026-12-04T00:05:00'));
 assert.equal(first.actualSeconds+second.actualSeconds,1200);
 assert.equal(untouched.id,other.id);
 assert.equal(second.date,'2026-12-04');
 assert.equal(second.linkedNotes.length,0);
 assert.deepEqual(changed.budgets,plan.budgets);
 for(const clock of ['00:02','00:10']){
   const now=new Date('2026-12-04T'+clock);
   assert.equal(getPhase(second,now).kind,getPhase(original,now).kind);
   assert.equal(+getPhase(second,now).end,+getPhase(original,now).end);
 }
 assert.throws(()=>prepare('@Studio\n14:15-14:15'));
});

test('tempo prima: budget lordo, assegnazioni, ripetizioni e mezzanotte',()=>{
 const state=normalizeArchive({sessions:[]});
 const plan=source=>prepareDailyPlan({state,source,date:'2026-12-04',blockId:'daily'});
 const daily=plan('Studio = 4h\n10:00 2h\n30m [[Tucidide]]\n15:00 2x30m [[Platone]]\n18:00-18:30 [[Ripasso]]');
 assert.equal(daily.budgets[0].assigned,4*3600);
 assert.deepEqual(daily.records.map(r=>r.start),['10:00',null,'15:00','15:30','18:00']);
 assert.equal(daily.records[1].linkedNotes[0].path,'Tucidide');
 assert.equal(daily.sessions[1].workMinutes,25);
 const late=plan('@Studio\n23:45 2x30m');
 assert.deepEqual(late.records.map(r=>[r.date,r.start]),[['2026-12-04','23:45'],['2026-12-05','00:15']]);
 assert.equal(plan('@Studio\n2x30m').sessions.length,0);
 for(const row of ['0x30m','2x0m','50x30m'])assert.throws(()=>plan('@Studio\n'+row));
});

test('one daily block: named areas, flexible clocks and incomplete rows',()=>{
 const state=normalizeArchive({sessions:[]});
 const plan=source=>prepareDailyPlan({state,source,date:'2026-12-05',blockId:'daily'});
 assert.equal(plan('Studio').budgets[0].seconds,null);
 assert.equal(plan('Studio 5h').budgets[0].assigned,0);
 const source='Studio 5h\n10:00 2x30m [[Tucidide]]\n1h [[Storia antica]] 14:00\n14:00 [[Platone]]\n15:00-16:30\n\nPersonale\n18:00 30m [[Routine]]';
 const result=plan(source);
 assert.deepEqual(result.budgets.map(b=>[b.area,b.seconds,b.assigned]),[['Studio',18000,12600],['Personale',null,1800]]);
 assert.deepEqual(result.sessions.map(s=>s.start),['10:00','10:30','14:00','15:00','15:30','16:00','18:00']);
 assert.equal(result.records[2].linkedNotes[0].path,'Storia antica');
 assert.match(result.warnings[0],/^Riga 4: Aggiungi una durata/);
 assert.equal(plan('Studio 5h\n30m [[12:00#1h|15:30]]').records[0].start,null);
});

test('budget giornalieri e fasce con precedenza xN conservano ogni secondo',()=>{
 const state=normalizeArchive({sessions:[]});
 const plan=source=>prepareDailyPlan({state,source,date:'2099-12-05',blockId:'daily'});
 const empty=plan('Studio 4h -30m\nLavoro 4h -30m\nPersonale 4h -30m');
 assert.deepEqual(empty.budgets.map(freeBudgetSessions),Array(3).fill([{count:8,seconds:1800}]));
 assert.equal(empty.records.length,0);
 const source='Studio 4h -30m\n09:00-11:00\n15:00-16:00 x1\nLavoro 4h -30m\n08:00-08:55 x2 [[Libro]]\nPersonale 4h -60m\n18:00-20:00';
 const p=plan(source);
 assert.deepEqual(p.budgets.map(b=>b.assigned),[10800,3300,7200]);
 assert.deepEqual(p.budgets.map(freeBudgetSessions),[[{count:2,seconds:1800}],[{count:6,seconds:1800},{count:1,seconds:300}],[{count:2,seconds:3600}]]);
 assert.deepEqual(p.records.map(r=>r.minutes),[30,30,30,30,60,27.5,27.5,60,60]);
 assert.deepEqual(p.records.filter(r=>r.area==='Lavoro').map(r=>[r.start,r.end]),[['08:00','08:27:30'],['08:27:30','08:55']]);
 for(const s of p.sessions.filter(s=>s.area==='Lavoro')){
  const {start,end}=sessionBounds(s);
  const focus=getPhase(s,start),pause=getPhase(s,focus.end);
  assert.deepEqual([focus.kind,focus.remaining,pause.kind,pause.remaining,+pause.end],['work',1375,'break',275,+end]);
 }
 applyDailyPlan(state,p);
 normalizeArchive(JSON.parse(JSON.stringify(state)));
 const again=plan(source);
 assert.deepEqual(again.sessions.map(s=>s.id),p.sessions.map(s=>s.id));
 applyDailyPlan(state,again);
 assert.equal(creditedWork(state,p=>p,()=>'daily.md',null,{dailyOnly:true}).get('Libro'),3300);
});

test('residui, mezzanotte, durata generale e divisioni non intere',()=>{
 const state=normalizeArchive({sessions:[],defaults:{workMinutes:40}});
 const plan=source=>prepareDailyPlan({state,source,date:'2099-12-05',blockId:'daily'});
 const p=plan('Studio 2h\n23:45-00:40\nLavoro 2h -30m\n08:00-08:01 x7');
 assert.deepEqual(p.records.slice(0,2).map(r=>[r.date,r.start,r.end,r.minutes]),[
  ['2099-12-05','23:45','00:33',48],['2099-12-06','00:33','00:40',7]]);
 assert.deepEqual(p.records.slice(2).map(r=>Math.round(r.minutes*60)),[9,9,9,9,8,8,8]);
 assert.equal(p.records.at(-1).end,'08:01');
 for(const [i,s] of p.sessions.entries()){
  const {start,end}=sessionBounds(s);
  const work=getPhase(s,start);
  assert.equal(work.remaining,Math.round((end-start)/1000*5/6));
  if(i>=3)assert.equal(+start,+sessionBounds(p.sessions[i-1]).end);
 }
 applyDailyPlan(state,p);normalizeArchive(state);
 const invalid=plan('Lavoro\n08:00-08:01 x0\n08:00-08:01 x61\n08:00-08:00\n09:00-09:48');
 assert.equal(invalid.warnings.length,3);
 assert.deepEqual(invalid.records.map(r=>r.minutes),[48]);
 assert.equal(plan('Studio\n+10:00 30m [[Libro]]').records[0].start,'10:00');
 assert.deepEqual(plan('Studio -45m\n+10:00 [[Libro]]\nLavoro\n+12:00').records.map(r=>[r.start,r.minutes]),[['10:00',45],['12:00',48]]);
 assert.deepEqual(plan('Studio = 1h\n21:00-22:00').records.map(r=>r.minutes),[60]);
});

test('anche un recinto per area può fissare la durata per la giornata',async()=>{
 const {findDailyBlocks,replaceDailyBlock}=await import('../obsidian/daily-plan.js');
 const md='~~~TEMPVS @Studio = 4h -30m\r\n09:00-10:10\r\n~~~\r\nAppunti';
 const [block]=findDailyBlocks(md);
 const p=prepareDailyPlan({state:normalizeArchive({sessions:[]}),source:block.source,date:'2099-12-05',blockId:'daily'});
 assert.deepEqual(p.records.map(r=>r.minutes),[30,30,10]);
 assert.equal(replaceDailyBlock(md,block,block.source+' x1'),md.replace('09:00-10:10','09:00-10:10 x1'));
});

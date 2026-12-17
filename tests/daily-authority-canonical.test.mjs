import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {retrospectiveTotals,expandCompletedRows} from '../obsidian/retrospective.js';
import {registerSummary} from '../obsidian/daily-summary.js';
const date='2026-12-17',blockId='daily-authority',state=()=>normalizeArchive({sessions:[]});
function replay(s,source,time,previousSource){
 let n=0;const now=new Date(date+'T'+time);
 const plan=prepareDailyPlan({source,date,blockId,state:s,previousSource,candidateGrammar:true,dailyAuthority:true,sourceAuthority:true,now,id:()=>time+'-id-'+(++n)});
 applyDailyPlan(s,plan);return plan;
}
const totals=s=>retrospectiveTotals(s,id=>id===blockId?'Daily.md':undefined,target=>target+'.md');
const credit=(s,n,a='Studio')=>totals(s).get(n+'.md')?.get(a)||0;
test('daily authority: B018 replacement of future plan with completely different text and Calendar lines',()=>{
 const s=state(),before='@Studio = 8h\n+11:45 30m [[gestione-zettelkasten|Gestione Zettelkasten]]\n@Personale = 8h';
 replay(s,before,'11:40:00');
 const id=s.sessions[0].id;
 const after='@Studio = 8h\n@Personale = 8h\n+14:00 2h (30m) [[gestione-parser-tempvs|TEMPVS — Gestione del progetto parser]]\nGoogle Calendar · 17:01–17:28 · Train to Rufina\nGoogle Calendar · 12:55–13:05 · Train to Pontassieve\nGoogle Calendar · 14:00–15:00 · SG\nGoogle Calendar · 11:30–11:55 · Train to Firenze Campo Di Marte';
 replay(s,after,'11:44:00',before);
 assert.equal(s.sessions.length,4);assert.ok(s.sessions.every(x=>x.area==='Personale'&&x.id!==id));
 assert.equal(s.history.length,4);assert.equal(totals(s).size,0);
 replay(s,after,'16:00:00',after);
 assert.equal(credit(s,'gestione-parser-tempvs','Personale'),7200);assert.equal(credit(s,'gestione-zettelkasten'),0);
});
test('daily authority: past gross is derived even with zero actual observations; correction and deletion supersede it',()=>{
 const s=state(),before='@Studio = 10h\n+08:00 10h (30m) [[Latino]]';
 let p=replay(s,before,'19:00:00');
 assert.equal(credit(s,'Latino'),36000);
 assert.ok(s.sessions.every(x=>x.finished&&x.completed&&!x.actualSeconds));
 assert.equal(registerSummary({budgets:p.budgets},s.history)[0].recorded,36000);
 const after='@Studio = 10h\n+08:00 4h (30m) [[Latino]]\n+14:00 3h (30m) [[Greco]]';
 replay(s,after,'19:01:00',before);
 assert.equal(credit(s,'Latino'),14400);assert.equal(credit(s,'Greco'),10800);
 assert.equal(s.history.length,14);
 replay(s,'@Studio = 10h','19:02:00',after);assert.equal(totals(s).size,0);assert.equal(s.history.length,0);assert.equal(s.sessions.length,0);
});
test('daily authority: only fully elapsed cycles count, explicit precise done and unchanged live timer survive',()=>{
 const s=state(),before='@Studio = 3h\n+08:00 1h (30m) [[A]]\n+09:00 30m done=1234s [[B]]';
 replay(s,before,'08:35:00');
 assert.equal(credit(s,'A'),1800);assert.equal(credit(s,'B'),1234);
 const live=s.sessions.find(x=>x.start==='08:30');live.actualSeconds=123.5;live.paused=true;const id=live.id;
 const after='@Studio = 4h\n+08:00 1h (30m) [[A]]\n+09:00 30m done=1234s [[B]]\n+12:00 30m [[C]]';
 replay(s,after,'08:36:00',before);
 const kept=s.sessions.find(x=>x.id===id);assert.equal(kept.actualSeconds,123.5);assert.equal(kept.paused,true);
 const correction=after.replace('[[A]]','[[D]]');
 replay(s,correction,'08:37:00',after);
 assert.equal(credit(s,'A'),0);assert.equal(credit(s,'D'),1800);assert.equal(credit(s,'B'),1234);
 assert.equal(s.sessions.find(x=>x.start==='08:30').actualSeconds,0);
 assert.ok(!s.sessions.some(x=>x.id===id));
});

test('daily authority: early finish of simple canonical cycle writes no slot IDs and preserves adjacent cycles',()=>{
 const s=state(),before='@Studio = 3h\n+08:00 2h (40m) [[A]]';
 replay(s,before,'08:05:00');
 const first=s.sessions[0];first.actualSeconds=200;first.finished=true;
 const selected=new Map([[first.id,300]]);
 const after=expandCompletedRows({source:before,date},s.history,s.sessions,selected,{dailyAuthority:true});
 assert.ok(!after.includes('tempvs-allocation:'));assert.ok(after.includes('done=300s'));
 const plan=prepareDailyPlan({source:after,date,blockId,state:s,previousSource:before,candidateGrammar:true,dailyAuthority:true,now:new Date(date+'T08:05:00'),registerCompletions:[...selected],id:()=>{throw Error('unexpected new ID');}});
 applyDailyPlan(s,plan);
 assert.equal(credit(s,'A'),300);assert.equal(s.sessions.length,3);assert.equal(s.sessions.find(x=>x.id===first.id).actualSeconds,200);
 assert.equal(s.history[1].minutes,40);assert.equal(s.history[1].linkedNotes[0].path,'A');
});

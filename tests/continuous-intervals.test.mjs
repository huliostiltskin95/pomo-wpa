import test from 'node:test';
import assert from 'node:assert/strict';
import {parseContinuousLine,continuousIntervals,intervalsForDay} from '../obsidian/continuous-intervals.js';
import {prepareDailyPlan,applyDailyPlan,serializeDailyPlan} from '../obsidian/daily-plan.js';
import {parseAreaRegister} from '../obsidian/area-register.js';
import {normalizeArchive} from '../core/tempo-simple.js';
import {isReminder} from '../obsidian/plain-syntax.js';
const date='2026-12-17',line='~20:00 16h Digiuno';
test('R008: midnight and multi-day intervals use elapsed durations',()=>{
 const t=parseContinuousLine(line,date);
 assert.equal(t.start,+new Date(date+'T20:00:00'));
 assert.equal(t.end,+new Date('2026-12-18T12:00:00'));
 assert.equal(t.minutes,960);
 assert.equal(parseContinuousLine('~12:00 1d2h30m Intervallo',date).minutes,1590);
 assert.equal(parseContinuousLine('~12:00 90m Intervallo',date).minutes,90);
 const bindings={a:{date,source:line+'\n~21:00 2d Altro',path:'a.md'}};
 assert.equal(intervalsForDay(bindings,date).intervals.length,2);
 assert.equal(intervalsForDay(bindings,'2026-12-18').intervals.length,2);
 assert.equal(intervalsForDay(bindings,'2026-12-19').intervals.length,1);
 assert.equal(intervalsForDay(bindings,'2026-12-20').intervals.length,0);
});
test('R008: DST duration is elapsed time; local nonexistent times rejected',()=>{
 const old=process.env.TZ;
 try{process.env.TZ='Europe/Rome';
 const spring=parseContinuousLine('~01:30 2h Intervallo','2026-03-29');
 assert.equal(new Date(spring.end).getHours(),4);
 assert.throws(()=>parseContinuousLine('~02:30 1h Intervallo','2026-03-29'),/inesistente/);
 const autumn=parseContinuousLine('~01:30 3h Intervallo','2026-10-25');
 assert.equal(new Date(autumn.end).getHours(),3);
 assert.equal(autumn.end-autumn.start,10800000);
 }finally{if(old===undefined)delete process.env.TZ;else process.env.TZ=old;}
});
test('R008: malformed intervals have separate diagnostics and never become work slots',()=>{
 const src=line+'\n~25:00 2h Errato\n~12:00 0h Errato\n~10:00 366d Errato\n~12:00 1h';
 const {intervals,errors}=continuousIntervals(src,date);
 assert.equal(intervals.length,1);assert.deepEqual(errors.map(x=>x.line),[2,3,4,5]);
 const s=normalizeArchive({sessions:[]}),base='@Studio = 8h\n+20:00 2h (30m) [[A]]';
 const full=src+'\n'+base;
 assert.deepEqual(parseAreaRegister(full,s.defaults.simple.areas,s.defaults,{candidate:true}).budgets,parseAreaRegister(base,s.defaults.simple.areas,s.defaults,{candidate:true}).budgets);
 const plan=prepareDailyPlan({source:full,date,blockId:'r008',state:s,candidateGrammar:true,dailyAuthority:true,sourceAuthority:true,now:new Date(date+'T19:00:00')});
 applyDailyPlan(s,plan);assert.equal(s.history.length,4);assert.equal(s.sessions.length,4);
 assert.equal(s.history.reduce((n,r)=>n+r.minutes,0),120);
 assert.ok(isReminder(line));assert.ok(!isReminder('+20:00 1h ~25m'));
});
test('R008: timer-only daily creates no work and legacy serializer preserves exact reminder text',()=>{
 const s=normalizeArchive({sessions:[]});
 const p=prepareDailyPlan({source:line,date,blockId:'r008',state:s,now:new Date(date+'T10:00:00')});
 applyDailyPlan(s,p);assert.equal(s.sessions.length,0);assert.equal(s.history.length,0);
 const src='Studio +14:00-15:00 -30m\n'+line;
 const work=prepareDailyPlan({source:src,date,blockId:'r008',state:s,now:new Date(date+'T10:00:00')});
 applyDailyPlan(s,work);
 assert.ok(serializeDailyPlan(s.sessions,date,src).split('\n').includes(line));
});

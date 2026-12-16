import test from 'node:test';
import assert from 'node:assert/strict';
import {decimalDurationMinutes,timeToMinutes,clockFromMinutes,clockIntervalMinutes,isCalendarDate,formatDiagnostic} from '../core/tempo-core.js';
import {parseQuick,parseQuickDetailed} from '../core/tempo-simple.js';

test('decimal primitive preserves fraction, comma and supported units without applying policy',()=>{
 assert.equal(decimalDurationMinutes('1,5','H'),90);
 assert.equal(decimalDurationMinutes('1.5','min'),1.5);
 assert.equal(decimalDurationMinutes('0','m'),0);
 assert.ok(Number.isNaN(decimalDurationMinutes('1h30','m')));
 assert.ok(Number.isNaN(decimalDurationMinutes('1','s')));
});
test('civil clock primitive preserves the existing 24-hour clock and separates offset',()=>{
 assert.equal(timeToMinutes('00:00'),0);
 assert.equal(timeToMinutes('23:59'),1439);
 assert.ok(Number.isNaN(timeToMinutes('25:00')));
 assert.equal(clockFromMinutes(1439),'23:59');
 assert.equal(clockFromMinutes(1440),'00:00');
 assert.equal(clockFromMinutes(1455),'00:15');
 assert.throws(()=>clockFromMinutes(-1));
 assert.throws(()=>clockFromMinutes(1.5));
});
test('parseQuick retains different decimal rounding policies and boundary diagnostics',()=>{
 const areas=[{id:'study',name:'Studio'}];
 assert.equal(parseQuick('Studio @0.5m',areas)[0].minutes,1);
 assert.equal(parseQuick('Studio @168h',areas)[0].minutes,10080);
 assert.throws(()=>parseQuick('Studio @0.49m',areas),/Riga 1/);
 assert.throws(()=>parseQuick('Studio @10081m',areas),/Riga 1/);
 assert.throws(()=>parseQuick('Studio +09:00-10:00 -1.5m',areas),/minuti interi/);
 assert.throws(()=>parseQuick('Studio +09:00-09:00 -30m',areas),/inizio e fine diversi/);
 const [first,second]=parseQuick('Studio +23:45-01:10 -30m',areas);
 assert.deepEqual([first.start,first.dayOffset,second.start,second.dayOffset,second.unusedMinutes],['23:45',undefined,'00:15',1,25]);
});

test('civil date and clock interval primitives keep resolution and equal-clock policies separate',()=>{
 assert.equal(isCalendarDate('2028-02-29'),true);
 assert.equal(isCalendarDate('2026-02-29'),false);
 assert.equal(isCalendarDate('2026-03-29'),true);
 assert.equal(isCalendarDate('2026-2-01'),false);
 assert.equal(clockIntervalMinutes('23:45','01:10'),85);
 assert.equal(clockIntervalMinutes('09:00','09:00'),0);
 assert.ok(Number.isNaN(clockIntervalMinutes('25:00','01:00')));
});
test('detailed quick diagnostics are atomic, deterministic and preserve UTF-16 source spans',()=>{
 const areas=[{id:'study',name:'Studio'},{id:'other',name:'📚 Studio'}];
 const input='Studio @30m\r\n\r\n  📚 Studio @1h +09:00 +10:00\r\nIgnoto @30m';
 const result=parseQuickDetailed(input,areas);
 assert.deepEqual(result.requests,[]);
 assert.deepEqual(result,parseQuickDetailed(input,areas));
 assert.deepEqual(result.diagnostics.map(d=>[d.code,d.line]),[['invalid_option',3],['unknown_area',4]]);
 const [first,second]=result.diagnostics;
 assert.equal(input.slice(first.span.start,first.span.end),'+10:00');
 assert.equal(first.column,input.split('\n')[2].indexOf('+10:00')+1);
 assert.equal(input.slice(second.span.start,second.span.end),'Ignoto');
 assert.throws(()=>parseQuick(input,areas),e=>e.message===formatDiagnostic(first));
 const valid='Studio @1,5h ~40m !5m\nStudio +23:45-01:10 -30m';
 assert.deepEqual(parseQuickDetailed(valid,areas),{requests:parseQuick(valid,areas),diagnostics:[]});
 assert.deepEqual(parseQuickDetailed(' \r\n',areas),{requests:[],diagnostics:[]});
});

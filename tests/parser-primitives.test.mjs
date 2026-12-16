import test from 'node:test';
import assert from 'node:assert/strict';
import {decimalDurationMinutes,timeToMinutes,clockFromMinutes} from '../core/tempo-core.js';
import {parseQuick} from '../core/tempo-simple.js';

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

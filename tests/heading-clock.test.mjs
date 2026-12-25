import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceHeadingClock,createHeadingClock,headingClockView,remainingHeadingBudget,selectHeadingSegment} from '../obsidian/heading-clock.js';

const start=+new Date('2098-02-02T09:00:00');
function session(breakEnabled=true){
 const s={id:'a',workMinutes:5,breakEnabled,timerStartedAt:new Date(start).toISOString(),timerEndsAt:new Date(start+720000).toISOString()};
 s.headingTimer=createHeadingClock(s,start,remainingHeadingBudget(s,start));
 return s;
}
const task=(label,seconds,mode='ordinary')=>({key:label,label,path:'Nota.md#^'+label,seconds,mode});
test('task spans two productive intervals with both original breaks and no extra phase on change',()=>{
 const s=session(),x=s.headingTimer;
 assert.equal(x.budget,600);
 selectHeadingSegment(x,task('a',420));
 advanceHeadingClock(s,start+310000);
 assert.equal(headingClockView(s,start+310000).phase.kind,'break');
 assert.equal(x.elapsed,300);
 advanceHeadingClock(s,start+480000);
 assert.equal(x.elapsed,420);
 advanceHeadingClock(s,start+495000);
 assert.equal(x.waitingMs,15000);
 assert.equal(x.current.label,'a');
 x.hold=true;
 advanceHeadingClock(s,start+525000);
 assert.equal(headingClockView(s,start+525000).overrun,30);
 selectHeadingSegment(x,task('b',180,'routine'));
 assert.equal(x.history[0].mode,'ordinary');
 assert.equal(x.current.mode,'routine');
 advanceHeadingClock(s,start+705000);
 assert.equal(x.current.seconds,180);
 selectHeadingSegment(x,null);
 advanceHeadingClock(s,start+765000);
 assert.equal(x.breakMs,120000);
 assert.equal(s.actualSeconds,630);
 assert.equal(x.doneAt,start+765000);
});
test('early end frees the unused reservation, suspension freezes work and the overtime clock',()=>{
 const s=session(false),x=s.headingTimer;
 assert.equal(x.budget,720);
 selectHeadingSegment(x,task('a',200));
 advanceHeadingClock(s,start+25000);
 s.paused=true;advanceHeadingClock(s,start+55000);
 assert.equal(headingClockView(s,start+55000).remaining,175);
 s.paused=false;selectHeadingSegment(x,task('b',50));
 assert.equal(x.allocated,75);
 advanceHeadingClock(s,start+105000);
 x.hold=true;
 advanceHeadingClock(s,start+110000);
 s.paused=true;advanceHeadingClock(s,start+120000);
 assert.equal(headingClockView(s,start+120000).overrun,5);
 s.paused=false;advanceHeadingClock(s,start+121000);
 assert.equal(headingClockView(s,start+121000).overrun,6);
 assert.equal(s.actualSeconds,81);
 assert.equal(x.breakMs,0);
 assert.equal(x.suspendedMs,40000);
});

test('suspending a scheduled break preserves its remaining duration and next task',()=>{
 const s=session(),x=s.headingTimer;
 selectHeadingSegment(x,task('a',420));
 advanceHeadingClock(s,start+310000);
 s.paused=true;advanceHeadingClock(s,start+325000);
 assert.equal(x.breakMs,10000);assert.equal(x.suspendedMs,15000);
 assert.equal(+headingClockView(s,start+325000).phase.end,start+375000);
 s.paused=false;advanceHeadingClock(s,start+375000);
 assert.equal(x.breakMs,60000);assert.equal(x.elapsed,300);
 advanceHeadingClock(s,start+495000);assert.equal(x.elapsed,420);
 selectHeadingSegment(x,task('b',180));assert.equal(x.current.seconds,180);
});

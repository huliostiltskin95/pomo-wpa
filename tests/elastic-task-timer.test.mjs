import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceSequence,sequenceView,sequenceNext,sequenceHold,skipCompletedSequence,remainingSequenceWork} from '../obsidian/task-sequence.js';
import {extensionNeeded,elasticChanges} from '../obsidian/elastic-timer.js';
import {prepareDailyPlan,applyDailyPlan,replayKey} from '../obsidian/daily-plan.js';
import {normalizeArchive} from '../core/tempo-simple.js';
import {sessionBounds} from '../core/tempo-core.js';
import {withMembers} from '../obsidian/shared-sessions.js';
import {canonicalSessionLine} from '../obsidian/canonical-session.js';
import {replaceSessionRows} from '../obsidian/session-edit.js';
const members=[{path:'r.md#^a',label:'⌚ A',seconds:600,noBreak:true},{path:'r.md#^b',label:'⌚ B',seconds:600,noBreak:true}];
test('skip, early completion, late completion and expiry never complete a task implicitly',()=>{
 const s={continuous:true,members:structuredClone(members)};
 advanceSequence(s,120);assert.equal(sequenceView(s).remaining,480);
 const done=new Set([members[0].path]);assert.equal(skipCompletedSequence(s,m=>done.has(m.path)),true);
 assert.equal(sequenceView(s).remaining,600);assert.equal(s.sequenceState.credited[0],120);
 assert.equal(skipCompletedSequence(s,m=>done.has(m.path)),false);
 advanceSequence(s,600);assert.equal(sequenceView(s).current,undefined);
 const next={continuous:true,members:structuredClone(members)};advanceSequence(next,10);sequenceNext(next);
 assert.equal(sequenceView(next).remaining,600);assert.equal(remainingSequenceWork(next),600);
});
test('explicit hold counts overrun and releasing hold advances without resetting credits',()=>{
 const s={continuous:true,members:structuredClone(members)};sequenceHold(s);advanceSequence(s,660);
 assert.equal(sequenceView(s).overrun,60);sequenceHold(s);assert.equal(sequenceView(s).remaining,600);
});
function fixture(){
 const state=normalizeArchive({sessions:[]}),date='2099-01-01',blockId='daily';
 const source='@Personale = 1h\n'+withMembers('+08:00 20m! (20m)','a',members,false,true)+'\n+08:20 10m! (10m)\n+08:32 10m! (10m)';
 const plan=prepareDailyPlan({source,date,blockId,state,candidateGrammar:true,now:new Date(date+'T07:00')});
 applyDailyPlan(state,plan);
 return {state,source,date,blockId,s:state.sessions.find(s=>s.id==='a')};
}
test('elastic transaction preserves IDs and task estimates; cascade consumes only overlapping free gaps',()=>{
 const {state,source,date,blockId,s}=fixture(),end=+sessionBounds(s).end,at=end-1000;
 sequenceHold(s);advanceSequence(s,1199);s.actualSeconds=1199;
 assert.equal(extensionNeeded(s,at),true);
 const edits=elasticChanges(state,blockId,s.id,60,at);assert.equal(edits.size,2);
 const records=state.history.slice(),replacements=new Map();
 for(const [key,c] of edits){const row=records.find(r=>r.sessionId===key);replacements.set(key,[canonicalSessionLine({...row,minutes:c.minutes},null,date,new Date(c.start))]);}
 const updated=replaceSessionRows({source,date},records,state.sessions,replacements);
 const plan=prepareDailyPlan({source:updated,date,blockId,state,previousSource:source,candidateGrammar:true,registerEdit:{kind:'elastic',id:s.id,seconds:60,at,before:replayKey(records.find(r=>r.sessionId===s.id))},now:new Date(at)});
 applyDailyPlan(state,plan);
 const live=state.sessions.find(s=>s.id==='a');assert.equal(+sessionBounds(live).end,end+60000);
 assert.equal(live.actualSeconds,1199);assert.equal(sequenceView(live).overrun,599);assert.deepEqual(live.members,s.members);
 assert.equal(+sessionBounds(state.sessions.find(x=>x.id!==s.id&&x.start==='08:21')).start,end+60000);
 assert.equal(state.sessions.filter(x=>x.start==='08:32').length,1);
});
test('locked next session rejects cascade without mutations',()=>{
 const {state,blockId,s}=fixture();const at=+sessionBounds(s).end-1000;
 state.history.find(r=>r.sessionId!==s.id).locked=true;
 const snapshot=JSON.stringify(state);
 assert.throws(()=>elasticChanges(state,blockId,s.id,60,at),/impedisce/);
 assert.equal(JSON.stringify(state),snapshot);
});

import {observeCycleWork} from '../obsidian/cycle-attribution.js';
import {calendarConflict} from '../obsidian/elastic-timer.js';
test('unobserved work advances the countdown without fabricating credits',()=>{
 const s={continuous:true,members:structuredClone(members),date:'2099-01-01',start:'08:00',end:'08:20',workMinutes:20,breakEnabled:false};
 const start=+sessionBounds(s).start;
 assert.equal(observeCycleWork(s,start,start+660000,15000),0);
 assert.equal(sequenceView(s).current.path,members[1].path);
 assert.equal(sequenceView(s).remaining,540);
 assert.deepEqual(s.sequenceState.credited,[0,0]);assert.deepEqual(s.sequenceState.elapsed,[600,60]);
 assert.equal(observeCycleWork(s,start+660000,start+670000,15000),10);
 assert.deepEqual(s.sequenceState.credited,[0,10]);
});
test('calendar conflict is visual only, detects timed overlap and not adjacent or all-day events',()=>{
 const {state,date}=fixture(),snapshot=JSON.stringify(state);
 assert.equal(calendarConflict({time:'08:10–08:15'},date,state.sessions),true);
 assert.equal(calendarConflict({time:'08:30–08:32'},date,state.sessions),false);
 assert.equal(calendarConflict({time:'Tutto il giorno'},date,state.sessions),false);
 assert.equal(JSON.stringify(state),snapshot);
});

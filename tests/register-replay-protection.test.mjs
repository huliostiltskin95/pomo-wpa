import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeArchive} from '../core/tempo-simple.js';
import {preserveSplitTimerParts} from '../obsidian/split-session.js';
import {prepareDailyPlan,applyDailyPlan,assertRegisterReplaySafe,replayKey} from '../obsidian/daily-plan.js';

const date='2090-10-10', blockId='register-protection';
const initial='@Studio = 1h\n+09:00 1h [[A]]';
const split='@Studio = 1h\n+09:00 30m [[A]]\n+09:30 30m [[A]]';
const omitted='@Studio = 1h';
const clock=time=>new Date(date+'T'+time);
function fixture(){
 const state=normalizeArchive({sessions:[]});let n=0;
 const plan=(source,time='08:00:00')=>prepareDailyPlan({source,date,blockId,state,previousSource:initial,protectRegisterReplay:true,now:clock(time),id:()=> 'guard-'+(++n)});
 applyDailyPlan(state,plan(initial));
 return {state,plan};
}
test('automatic register replay rejects resizing or omitting an active slot before mutation (B005/B007)',()=>{
 const {state,plan}=fixture();
 state.sessions[0].actualSeconds=420;state.sessions[0].paused=true;
 const before=JSON.stringify(state);
 for(const source of [split,omitted]){
  assert.throws(()=>plan(source,'09:10:00'),/sessione TEMPVS è in corso/);
  assert.equal(JSON.stringify(state),before);
 }
 assert.throws(()=>assertRegisterReplaySafe(state,{blockId,sessions:[],records:[],removeIds:[state.sessions[0].id]},clock('09:10:00')),/sessione TEMPVS è in corso/);
 assert.equal(JSON.stringify(state),before);
 const id=state.sessions[0].id;
 applyDailyPlan(state,plan(initial,'09:10:00'));
 assert.equal(state.sessions[0].id,id);assert.equal(state.sessions[0].end,'10:00');
 assert.equal(state.sessions[0].actualSeconds,420);assert.equal(state.sessions[0].paused,true);
 assert.ok(!state.syncDeleted.sessions.includes(id));assert.ok(!state.syncDeleted.history.includes(id));
});
test('automatic register replay detects running interval before first measured tick and allows untouched future plans',()=>{
 const {state,plan}=fixture();
 const before=JSON.stringify(state);
 assert.throws(()=>plan(split,'09:00:00'),/sessione TEMPVS è in corso/);
 assert.equal(JSON.stringify(state),before);
 const proposal=plan(split);
 assert.equal(proposal.sessions.length,2);
 applyDailyPlan(state,proposal);
 assert.equal(state.sessions.length,2);
});
test('register replay rechecks current state before applying a previously safe proposal',()=>{
 const {state,plan}=fixture();
 const proposal=plan(omitted);
 state.sessions[0].actualSeconds=1;
 const before=JSON.stringify(state);
 assert.throws(()=>applyDailyPlan(state,proposal),/sessione TEMPVS è in corso/);
 assert.equal(JSON.stringify(state),before);
});

test('protected active register replay refuses same-bounds attribution edits and retains the current timer object',()=>{
 const {state,plan}=fixture();
 const live=state.sessions[0];
 Object.assign(live,{actualSeconds:420,paused:true,actualSource:'timer',noteWork:{estimate:420},phaseSchedule:{date:live.date,start:live.start,end:live.end,workMinutes:live.workMinutes,breakEnabled:live.breakEnabled},sequenceState:{index:0},observedCycles:[{work:420}]});
 const snapshot=JSON.parse(JSON.stringify(live));
 const before=JSON.stringify(state);
 assert.throws(()=>plan(initial.replace('[[A]]','[[B]]'),'09:10:00'),/sessione TEMPVS è in corso/);
 assert.equal(JSON.stringify(state),before);
 // A source-position change is not a change of timer semantics.
 const proposal=plan(initial.replace('\n+','\n\n+'),'09:10:00');
 applyDailyPlan(state,proposal);
 assert.deepEqual(JSON.parse(JSON.stringify(state.sessions[0])),snapshot);
 assert.equal(state.history[0].sourceRow,2);
 assert.ok(!state.syncDeleted.sessions.includes(live.id));
 assert.ok(!state.syncDeleted.history.includes(live.id));
});

test('protected register replay refuses to adopt a running timer without a prior register record',()=>{
 const {state,plan}=fixture();
 state.history=[];
 Object.assign(state.sessions[0],{actualSeconds:420,paused:true});
 const before=JSON.stringify(state);
 assert.throws(()=>plan(initial,'09:10:00'),/sessione TEMPVS è in corso/);
 assert.equal(JSON.stringify(state),before);
});

test('equivalent completed replay preserves measured session data without forbidding intentional daily corrections',()=>{
 const {state,plan}=fixture();
 const done='@Studio = 1h\n+09:00 1h (1h) done=3599s [[A]]';
 applyDailyPlan(state,plan(done));
 const live=state.sessions[0];
 Object.assign(live,{actualSeconds:2700,actualSource:'timer',noteWork:{estimate:2700},observedCycles:[{work:2700}]});
 const snapshot=JSON.parse(JSON.stringify(live));
 applyDailyPlan(state,plan(done.replace('\n+','\n\n+')));
 assert.deepEqual(JSON.parse(JSON.stringify(state.sessions[0])),snapshot);
 assert.equal(state.history[0].sourceRow,2);
 assert.equal(state.history[0].completedSeconds,3599);
 assert.ok(!state.syncDeleted.sessions.includes(live.id));
 assert.ok(!state.syncDeleted.history.includes(live.id));
 applyDailyPlan(state,plan(done.replace('3599s','3500s')));
 assert.equal(state.history[0].completedSeconds,3500);
});

test('finished planned timer survives equivalent replay and refuses automatic changes before done is written',()=>{
 const {state,plan}=fixture();
 const live=state.sessions[0];
 Object.assign(live,{finished:true,actualSeconds:2700,actualSource:'timer',noteWork:{estimate:2700},observedCycles:[{work:2700}]});
 const snapshot=JSON.parse(JSON.stringify(live)),before=JSON.stringify(state);
 for(const source of [split,omitted,initial.replace('[[A]]','[[B]]'),'@Studio = 1h\n+09:00 1h (1h) done=3599s [[A]]']){
  assert.throws(()=>plan(source,'10:00:00'),/in attesa di registrazione/);
  assert.equal(JSON.stringify(state),before);
 }
 assert.throws(()=>assertRegisterReplaySafe(state,{blockId,sessions:[],records:[],removeIds:[live.id]},clock('10:00:00')),/in attesa di registrazione/);
 const proposal=plan(initial.replace('\n+','\n\n+'),'10:00:00');
 applyDailyPlan(state,proposal);
 assert.deepEqual(JSON.parse(JSON.stringify(state.sessions[0])),snapshot);
 assert.equal(state.history[0].sourceRow,2);
 assert.ok(state.history[0].planned);
 assert.ok(!state.syncDeleted.sessions.includes(live.id));assert.ok(!state.syncDeleted.history.includes(live.id));
});

test('scoped completion preserves other live timers and rejects changes outside the selected completion',()=>{
 const state=normalizeArchive({sessions:[]});let n=0;
 const source='@Studio = 1h\n+09:00 30m [[A]]\n+09:30 30m [[B]]';
 const base={date,blockId,state,protectRegisterReplay:true,now:clock('08:00:00'),id:()=> 'completion-'+(++n)};
 applyDailyPlan(state,prepareDailyPlan({...base,source}));
 const first=state.sessions[0],other=state.sessions[1];
 Object.assign(first,{finished:true,actualSeconds:1400,actualSource:'timer',noteWork:{estimate:1400}});
 Object.assign(other,{actualSeconds:300,paused:true,actualSource:'timer',noteWork:{estimate:300}});
 const original=JSON.stringify(state),otherSnapshot=JSON.parse(JSON.stringify(other));
 const completedSource='@Studio = 1h\n+09:00 30m done=1799s [[A]] <!-- tempvs-allocation:slot-'+first.id+' -->\n+09:30 30m [[B]]';
 const complete={...base,previousSource:source,source:completedSource,now:clock('09:40:00'),registerCompletions:[[first.id,1799]]};
 assert.throws(()=>prepareDailyPlan({...complete,source:completedSource.replace('[[B]]','[[C]]')}),/sessione TEMPVS è in corso/);
 assert.throws(()=>prepareDailyPlan({...complete,registerCompletions:[[first.id,1798]]}),/selezionata per la registrazione/);
 assert.equal(JSON.stringify(state),original);
 applyDailyPlan(state,prepareDailyPlan(complete));
 assert.deepEqual(JSON.parse(JSON.stringify(state.sessions.find(s=>s.id===other.id))),otherSnapshot);
 const done=state.sessions.find(s=>s.id===first.id);
 assert.equal(done.completed,true);assert.equal(done.actualSeconds,1400);assert.equal(done.actualSource,'timer');
 assert.deepEqual(done.noteWork,{estimate:1400});
 assert.equal(state.history.find(r=>r.sessionId===first.id).completedSeconds,1799);
 assert.ok(!state.syncDeleted.sessions.includes(other.id));assert.ok(!state.syncDeleted.history.includes(other.id));
});


test('planning-only register writers protect completed credits even without a live session',()=>{
 const {state,plan}=fixture();
 const done='@Studio = 1h\n+09:00 1h (1h) done=3599s [[A]]';
 applyDailyPlan(state,plan(done));
 state.sessions=[];
 const before=JSON.stringify(state);
 const prepare=source=>prepareDailyPlan({source,date,blockId,state,previousSource:done,protectRegisterReplay:true,preserveRegisterHistory:true,now:clock('08:00:00')});
 for(const source of [omitted,done.replace('3599s','3500s'),done.replace('[[A]]','[[B]]')]){
  assert.throws(()=>prepare(source),/consuntivo TEMPVS non selezionato/);
  assert.equal(JSON.stringify(state),before);
 }
 const proposed=prepare(done.replace('\n+','\n\n+'));
 assert.equal(proposed.records[0].completedSeconds,3599);
 assert.equal(JSON.stringify(state),before);
});


test('scoped split preserves identity and rejects collateral changes or collisions',()=>{
 const {state}=fixture();
 const live=state.sessions[0],previous=state.history[0];
 Object.assign(live,{actualSeconds:420,paused:true});
 const source='@Studio = 1h\n+09:00 30m [[A]] <!-- tempvs-allocation:slot-'+live.id+' -->\n+09:30 30m <!-- tempvs-allocation:slot-new-split -->';
 const candidate=prepareDailyPlan({source,date,blockId,state,previousSource:initial,now:clock('09:10:00')});
 const edit={kind:'split',id:live.id,parts:[live.id,'new-split'],before:replayKey(previous)};
 const before=JSON.stringify(state);
 assert.doesNotThrow(()=>assertRegisterReplaySafe(state,{...candidate,registerEdit:edit},clock('09:10:00')));
 assert.throws(()=>assertRegisterReplaySafe(state,{...candidate,registerEdit:{...edit,parts:[]}},clock('09:10:00')),/Operazione esplicita/);
 assert.throws(()=>assertRegisterReplaySafe(state,{...candidate,registerEdit:{...edit,parts:['new-split',live.id]}},clock('09:10:00')),/sessione selezionata/);
 assert.throws(()=>assertRegisterReplaySafe(state,{...candidate,records:[...candidate.records,{...previous,sessionId:'extra'}],registerEdit:edit},clock('09:10:00')),/altra sessione/);
 assert.equal(JSON.stringify(state),before);
});
test('explicit attribution is allowed only within the original measured break',()=>{
 const {state}=fixture();
 const live=state.sessions[0],previous=state.history[0];
 Object.assign(live,{actualSeconds:3000,paused:false});
 const proposal=prepareDailyPlan({source:initial.replace('[[A]]','[[B]] <!-- tempvs-allocation:slot-'+live.id+' -->'),date,blockId,state,previousSource:initial,now:clock('09:55:00')});
 const edit={kind:'attribution',id:live.id,parts:[live.id],before:replayKey(previous),work:3000,until:+clock('10:00:00')};
 const before=JSON.stringify(state);
 assert.doesNotThrow(()=>assertRegisterReplaySafe(state,{...proposal,registerEdit:edit},clock('09:55:00')));
 assert.throws(()=>assertRegisterReplaySafe(state,{...proposal,registerEdit:edit},clock('10:00:00')),/pausa o il consuntivo/);
 assert.throws(()=>assertRegisterReplaySafe(state,{...proposal,registerEdit:{...edit,work:3001}},clock('09:55:00')),/pausa o il consuntivo/);
 assert.equal(JSON.stringify(state),before);
});
test('intentional register corrections cannot rewrite unselected historical credits',()=>{
 const state=normalizeArchive({sessions:[]});let n=0;
 const source='@Studio = 1h\n+09:00 30m done=1799s [[A]]\n+09:30 30m done=1798s [[B]]';
 const args={date,blockId,state,now:clock('11:00:00'),id:()=> 'correction-'+(++n)};
 applyDailyPlan(state,prepareDailyPlan({...args,source}));
 const [first,other]=state.history;const before=JSON.stringify(state);
 const selected=source.replace('1799s','1790s');
 const prepare=next=>prepareDailyPlan({...args,source:next,previousSource:source,protectRegisterReplay:true,preserveRegisterHistory:true,registerCorrectionIds:[first.sessionId]});
 assert.throws(()=>prepare(selected.replace('1798s','1700s')),/altra sessione/);
 assert.equal(JSON.stringify(state),before);
 const corrected=prepare(selected);
 assert.equal(corrected.records.find(r=>r.sessionId===first.sessionId).completedSeconds,1790);
 assert.equal(corrected.records.find(r=>r.sessionId===other.sessionId).completedSeconds,1798);
});


test('split timer retains total measured work and individual note credits',()=>{
 const {state}=fixture();
 const live=state.sessions[0];
 Object.assign(live,{actualSeconds:2100,actualSource:'timer',noteWork:{a:1400,b:700}});
 const source='@Studio = 1h\n+09:00 30m [[A]] <!-- tempvs-allocation:slot-'+live.id+' -->\n+09:30 30m <!-- tempvs-allocation:slot-split-2 -->';
 const proposal=prepareDailyPlan({source,date,blockId,state,previousSource:initial,now:clock('09:40:00')});
 const parts=proposal.sessions;
 preserveSplitTimerParts(live,parts,+clock('09:40:00'));
 assert.equal(parts[0].id,live.id);
 assert.equal(parts.reduce((n,s)=>n+s.actualSeconds,0),2100);
 for(const key of ['a','b'])assert.equal(parts.reduce((n,s)=>n+(s.noteWork?.[key]||0),0),live.noteWork[key]);
 assert.equal(parts[0].actualSource,'timer');
 assert.equal(parts[1].actualSource,'timer');
 assert.equal(parts[0].actualSeconds,1800);
 assert.equal(parts[1].actualSeconds,300);
});


test('future split preserves measured sequence cursor and credits exactly, with no duplicated state',()=>{
 const {state}=fixture(),live=state.sessions[0];
 const members=[{path:'A.md#^a',label:'A',seconds:1200},{path:'B.md#^b',label:'B',seconds:1200}];
 Object.assign(live,{continuous:true,members,actualSeconds:1300,sequenceState:{paths:members.map(m=>m.path),credited:[1200,100],index:1,hold:true}});
 const parts=[{...live,timerEndsAt:clock('09:40:00').toISOString(),members:members.map(m=>({...m}))},
  {...live,id:'second',timerStartedAt:clock('09:40:00').toISOString(),members:[{...members[1]}]}];
 preserveSplitTimerParts(live,parts,+clock('09:25:00'));
 assert.deepEqual(parts[0].sequenceState,live.sequenceState);
 assert.equal(parts[1].sequenceState,undefined);
 assert.equal(parts.reduce((n,s)=>n+s.actualSeconds,0),1300);
 assert.equal(parts[1].actualSeconds,0);
});
test('split refuses unrepresentable sequence history rather than resetting or inventing task credit',()=>{
 const {state}=fixture(),live=state.sessions[0];
 const members=[{path:'A.md#^a',label:'A',seconds:600},{path:'B.md#^b',label:'B',seconds:1200}];
 Object.assign(live,{continuous:true,members,actualSeconds:700,sequenceState:{paths:members.map(m=>m.path),credited:[600,100],index:1,hold:false}});
 const first={...live,timerEndsAt:clock('09:30:00').toISOString(),members:[members[0]]};
 const second={...live,id:'second',timerStartedAt:clock('09:30:00').toISOString(),members:[members[1]]};
 const before=JSON.stringify([live,first,second]);
 assert.throws(()=>preserveSplitTimerParts(live,[first,second],+clock('09:15:00')),/non può preservare/);
 assert.equal(JSON.stringify([live,first,second]),before);
 assert.throws(()=>preserveSplitTimerParts(live,[{...first,members},second],+clock('09:40:00')),/non può preservare/);
});

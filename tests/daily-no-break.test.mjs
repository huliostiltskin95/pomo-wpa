import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalRow,canonicalSlots,formatCanonicalRow} from '../obsidian/canonical-daily.js';
import {parseAreaRegister} from '../obsidian/area-register.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {canonicalSessionLine} from '../obsidian/canonical-session.js';
import {withMembers} from '../obsidian/shared-sessions.js';
import {expandCompletedRows} from '../obsidian/retrospective.js';
import {normalizeArchive} from '../core/tempo-simple.js';
import {getPhase,sessionBounds} from '../core/tempo-core.js';
import {syntaxTokens} from '../obsidian/syntax.js';

const date='2090-10-10',now=new Date(date+'T07:00:00'),areas=[{id:'work',name:'Lavoro'}],header='@Lavoro = 4h\n';
function plan(source,state=normalizeArchive({sessions:[]})){
 let n=0;
 const p=prepareDailyPlan({source,date,blockId:'school',state,now,candidateGrammar:true,id:()=> 'school-'+(++n)});
 applyDailyPlan(state,p);return state;
}
test('visible ! is a duration suffix, never a budget, cycle or link modifier',()=>{
 for(const candidate of [false,true]){
  const r=canonicalRow('+10:55 15m!',{candidate});
  assert.equal(r.visibleNoBreak,true);
  assert.deepEqual(canonicalSlots(r).map(s=>[s.minutes,s.pauseMode]),[[15,'off']]);
  assert.equal(canonicalRow('+10:55 15m',{candidate}).visibleNoBreak,undefined);
  assert.equal(canonicalRow('+09:00 1h! (1h) [[A|A!]]',{candidate}).cycle,60);
  for(const s of ['+09:00 15m!!','+09:00 15m !','+09:00 15m (15m!)','+09:00 !15m','+09:00 15m! 10m'])assert.throws(()=>canonicalRow(s,{candidate}),s);
  assert.throws(()=>parseAreaRegister('@Lavoro = 1h!\n+09:00 15m',areas,undefined,{candidate}));
 }
});
test('all generated slots disable pauses without changing duration, start or gross budget',()=>{
 const source=header+'+08:00 2h!\n+10:00 1h! (1h) [[Latino]]\n+11:00 15m!\n+11:15 30m';
 const parsed=parseAreaRegister(source,areas,undefined,{candidate:true});
 assert.equal(parsed.budgets[0].assigned,225*60);
 const state=plan(source);
 assert.deepEqual(state.sessions.map(s=>s.breakEnabled),[false,false,false,false,false,false,true]);
 assert.deepEqual(state.history.map(r=>r.minutes),[30,30,30,30,60,15,30]);
 for(const s of state.sessions.slice(0,-1)){
  const {end}=sessionBounds(s);
  assert.equal(getPhase(s,new Date(+end-1000)).kind,'work');
 }
 assert.equal(getPhase(state.sessions.at(-1),new Date(date+'T11:44:00')).kind,'break');
});
test('writer roundtrip, UI off/auto, legacy hidden policy and visible removal',()=>{
 const state=plan(header+'+08:00 1h! (1h) [[Latino]]');
 const r=state.history[0],s=state.sessions[0];
 const written=canonicalSessionLine(r,s,date);
 assert.match(written,/1h!/);assert.doesNotMatch(written,/pause=off/);
 const restored=plan(header+written);
 assert.equal(restored.history[0].sessionId,r.sessionId);
 assert.equal(restored.history[0].pauseMode,'off');
 assert.equal(restored.sessions[0].breakEnabled,false);
 const off=canonicalSessionLine({...r,members:[],pauseMode:'off',visibleNoBreak:true},s,date);
 assert.match(off,/1h!/);assert.doesNotMatch(off,/pause=off/);
 const removed=plan(header+off.replace('1h!','1h'));
 assert.equal(removed.sessions[0].breakEnabled,true);
 const auto=canonicalSessionLine({...r,members:[],pauseMode:undefined,visibleNoBreak:undefined},s,date);
 assert.doesNotMatch(auto,/1h!|pause=off/);
 assert.equal(plan(header+auto).sessions[0].breakEnabled,true);
 const old=withMembers('+08:00 1h (1h)','legacy',[],false,false,'off');
 const legacy=plan(header+old);
 assert.equal(legacy.sessions[0].breakEnabled,false);
 assert.equal(legacy.history[0].visibleNoBreak,undefined);
 assert.match(canonicalSessionLine(legacy.history[0],legacy.sessions[0],date),/pause=off/);
});
test('retrospective completion and group remainder keep visible pause policy',()=>{
 const source=header+'+08:00 2h!';
 const state=plan(source);
 const written=expandCompletedRows({source,date},state.history,state.sessions,new Map([[state.history[0].sessionId,1700]]),{dailyAuthority:true});
 const restored=plan(written);
 assert.deepEqual(restored.history.map(r=>r.minutes),[30,30,30,30]);
 assert.equal(restored.history[0].completedSeconds,1700);
 assert.ok(restored.history.every(r=>r.visibleNoBreak&&r.pauseMode==='off'));
 assert.ok(restored.sessions.every(s=>!s.breakEnabled));
});
test('precision and syntax highlighting are retained',()=>{
 const row=formatCanonicalRow({minutes:27.5,cycleMinutes:27.5,start:'23:55',visibleNoBreak:true},{candidate:true});
 assert.match(row,/1650s!/);
 const parsed=canonicalRow(row,{candidate:true});
 assert.equal(parsed.minutes,27.5);assert.equal(parsed.visibleNoBreak,true);
 const line='+08:00 1h! (1h) [[Latino]]',spans=syntaxTokens(line,areas);
 assert.ok(spans.some(s=>s.kind==='punctuation'&&line.slice(s.from,s.to)==='!'));
});

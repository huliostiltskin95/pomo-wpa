// R011 research only. No plugin entrypoint, persistence, or migration.
import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {expandCompletedRows,retrospectiveTotals} from '../obsidian/retrospective.js';

// Shadow observation: completed register rows are facts; planned rows alone
// are not. Preserve the whole pair rather than guessing which fields matter.
// This is an experimental in-memory envelope, not an approved disk schema.
function shadowCompleted(state,blockId,source){
 const records=state.history.filter(r=>r.registerBlock===blockId);
 const seen=new Set(),facts=[];
 for(const r of records){
  if(typeof r.sessionId!=='string'||!r.sessionId||seen.has(r.sessionId))throw Error('Ambiguous register identity');
  seen.add(r.sessionId);
  if(!r.completed)continue;
  if(r.planned||!Number.isSafeInteger(r.completedSeconds)||r.completedSeconds<0||r.completedSeconds>Math.round(r.minutes*60))throw Error('Invalid completed fact');
  const live=state.sessions.filter(s=>s.id===r.sessionId);
  if(live.length>1)throw Error('Ambiguous live identity');
  facts.push({record:structuredClone(r),session:live.length?structuredClone(live[0]):null});
 }
 return {source,blockId,facts};
}
const date='2090-10-10',blockId='r011-fixture';
const original='@Studio = 3h\r\n+09:00 2h (30m) [[A|Titolo]]';
function fixture(source){
 const state=normalizeArchive({sessions:[]});let n=0;
 const plan=prepareDailyPlan({source,date,blockId,state,candidateGrammar:true,now:new Date(date+'T08:00:00'),id:()=> 'r011-'+(++n)});
 applyDailyPlan(state,plan);
 return state;
}
const totals=state=>retrospectiveTotals(state,id=>id===blockId?'daily.md':undefined,target=>target+'.md');
test('R011: actual completion writer materializes a source group; planned shadow gives no credit',()=>{
 const state=fixture(original);
 assert.equal(state.history.length,4);
 const before=structuredClone(state);
 const selected=new Map([[state.history[0].sessionId,1799]]);
 const written=expandCompletedRows({source:original,date},state.history,state.sessions,selected);
 assert.notEqual(written,original);
 assert.match(written,/done=1799s/);
 assert.equal(shadowCompleted(state,blockId,original).source,original);
 assert.equal(shadowCompleted(state,blockId,original).facts.length,0);
 assert.equal(totals(state).size,0);
 assert.deepEqual(state,before);
});
test('R011: shadow capture of actual legacy completed rows retains precision and credits without mutation',()=>{
 const historical='@Studio = 3h\n+09:00 30m done=1799s [[A|Titolo]]\n+09:30 30m [[A]]';
 const state=fixture(historical);
 const r=state.history.find(r=>r.completed);
 assert.ok(r);
 const s=state.sessions.find(s=>s.id===r.sessionId);
 Object.assign(s,{actualSeconds:1200,actualSource:'timer',noteWork:{estimate:1200},observedCycles:[{work:1200}]});
 const before=structuredClone(state);
 const snapshot=shadowCompleted(state,blockId,historical);
 assert.equal(snapshot.source,historical);
 assert.equal(snapshot.facts.length,1);
 assert.deepEqual(snapshot.facts[0].record,r);
 assert.deepEqual(snapshot.facts[0].session,s);
 assert.equal(snapshot.facts[0].record.completedSeconds,1799);
 assert.equal(snapshot.facts[0].session.actualSeconds,1200);
 const restored={history:snapshot.facts.map(f=>f.record)};
 assert.deepEqual(totals(restored),totals(state));
 assert.equal(totals(restored).get('A.md').get('Studio'),1799);
 assert.deepEqual(state,before);
 snapshot.facts[0].session.actualSeconds=0;
 assert.equal(s.actualSeconds,1200);
});
test('R011: ambiguous identity is rejected instead of silently merging facts',()=>{
 const state=fixture('@Studio = 1h\n+09:00 30m done=1799s [[A]]');
 state.history.push(structuredClone(state.history[0]));
 const before=structuredClone(state);
 assert.throws(()=>shadowCompleted(state,blockId,original),/Ambiguous register identity/);
 assert.deepEqual(state,before);
});

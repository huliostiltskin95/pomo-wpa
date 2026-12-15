import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {expandCompletedRows,retrospectiveTotals} from '../obsidian/retrospective.js';
import {updateAutomaticLedger} from '../obsidian/note-ledger.js';
const date='2026-12-10',blockId='daily',now=new Date(date+'T12:00:00');
let seq=0;
function plan(state,source,previousSource){return prepareDailyPlan({state,source,date,blockId,now,previousSource,id:()=>String(++seq)});}
const totals=state=>retrospectiveTotals(state,()=> 'daily.md',p=>p==='Alias'?'A.md':p.replace(/\.md$/,'')+'.md');
test('canonical group progressively expands and replays completed rows',()=>{
 const state=normalizeArchive({sessions:[]}),source='@Studio = 2h\n+09:00 2h';
 applyDailyPlan(state,plan(state,source));
 assert.equal(totals(state).size,0);
 const first=state.history[0].sessionId;
 const expanded=expandCompletedRows({source,date},state.history,state.sessions,new Map([[first,1800]]));
 assert.match(expanded,/\+09:00 30m done/);assert.match(expanded,/\+09:30 1h30m/);
 const linked=expanded.replace('done','done [[A]] [[B]] [[Alias]] [[A#Sezione]]');
 applyDailyPlan(state,plan(state,linked,source));
 assert.equal(state.history.length,4);assert.equal(state.history[0].completed,true);
 assert.equal(state.sessions.find(s=>s.id===first).finished,true);
 assert.equal(totals(state).get('A.md').get('Studio'),900);
 assert.equal(totals(state).get('B.md').get('Studio'),900);
 const restarted=normalizeArchive({sessions:[]});applyDailyPlan(restarted,plan(restarted,linked));
 assert.equal(totals(restarted).get('A.md').get('Studio'),900);
 applyDailyPlan(restarted,plan(restarted,linked.replace(' [[B]]',''),linked));
 assert.equal(totals(restarted).get('A.md').get('Studio'),1800);
});
test('unlinked completion is valid; planned references do not credit time',()=>{
 const state=normalizeArchive({sessions:[]});
 applyDailyPlan(state,plan(state,'@Studio = 2h\n+09:00 1h [[A]]'));assert.equal(totals(state).size,0);assert.equal(state.history[0].linkedNotes[0].path,'A');
 assert.throws(()=>plan(state,'@Studio = 2h\n+09:00 1h done [[A]]'));
 applyDailyPlan(state,plan(state,'@Studio = 2h\n+09:00 30m done'));
 assert.equal(totals(state).size,0);
});
test('compact repeated planning and individual completed row retain same duration',()=>{
 const state=normalizeArchive({sessions:[]}),source='- 30m = 3 +09:00 @Studio';
 applyDailyPlan(state,plan(state,source));
 const updated=expandCompletedRows({source,date},state.history,state.sessions,new Map([[state.history[0].sessionId,1799]]));
 assert.match(updated,/done=1799s/);assert.match(updated,/- 30m = 2 \+09:30 @Studio/);
 applyDailyPlan(state,plan(state,updated.replace('done=1799s','done=1799s [[A]] [[B]] [[C]]'),source));
 const sum=[...totals(state).values()].reduce((n,a)=>n+a.get('Studio'),0);assert.equal(sum,1799);
});
test('derived C: preserves manual T: estimate and actual and is idempotent',()=>{
 const markdown='Testo\n\n~~~TEMPVS\nT: 8/7h @Studio\n~~~\n';
 const result=updateAutomaticLedger(markdown,new Map([['Studio',450]]));
 assert.match(result,/T: 8\/7h @Studio\nC: 450s @Studio/);
 assert.equal(updateAutomaticLedger(result,new Map([['Studio',450]])),result);
 assert.equal(updateAutomaticLedger(result,new Map()),markdown);
});

test('early finish uses only recorded gross seconds and zero credit never creates a ledger',()=>{
 const state=normalizeArchive({sessions:[]});
 applyDailyPlan(state,plan(state,'@Studio = 2h\n+09:00 30m done=450s [[A]]'));
 assert.equal(totals(state).get('A.md').get('Studio'),450);
 assert.equal(state.history[0].end,'09:07:30');
 assert.throws(()=>plan(state,'@Studio = 2h\n+09:00 30m done=1801s [[A]]'));
 const initial=updateAutomaticLedger('Testo',new Map([['Studio',450]]));
 assert.match(initial,/C: 450s @Studio/);
 assert.doesNotMatch(updateAutomaticLedger(initial,new Map()),/TEMPVS/);
});
test('second progressive expansion preserves one completed row per cycle and compact remainder',()=>{
 const state=normalizeArchive({sessions:[]});
 const source='@Studio = 3h\n+23:30 2h (40m)';
 applyDailyPlan(state,plan(state,source));let first=state.history[0].sessionId;
 let text=expandCompletedRows({source,date},state.history,state.sessions,new Map([[first,2400]]));
 applyDailyPlan(state,plan(state,text,source));const second=state.history.find(r=>r.planned).sessionId;
 text=expandCompletedRows({source:text,date},state.history,state.sessions,new Map([[second,2400]]));
 applyDailyPlan(state,plan(state,text));assert.equal(state.history.filter(r=>r.completed).length,2);
 assert.equal(state.history.filter(r=>r.planned).length,1);assert.match(text,/\+24:10 40m \(40m\) done/);
});

test('panel-started timer preserves exact timestamp and custom pause on completion',()=>{
 const state=normalizeArchive({sessions:[]});
 const source='- @30m +09:00:12.345 ~25m !5m @Studio';
 applyDailyPlan(state,plan(state,source));const first=state.history[0].sessionId;
 const updated=expandCompletedRows({source,date},state.history,state.sessions,new Map([[first,450]]));
 assert.match(updated,/\+09:00:12\.345 ~25m !5m @Studio done=450s/);
 applyDailyPlan(state,plan(state,updated.replace('done=450s','done=450s [[A]]'),source));
 assert.equal(state.history[0].completedSeconds,450);assert.equal(totals(state).get('A.md').get('Studio'),450);
 assert.equal(state.sessions[0].finished,true);
 assert.match(state.sessions[0].timerStartedAt,/12\.345/);
});

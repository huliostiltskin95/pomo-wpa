import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {expandCompletedRows,retrospectiveTotals} from '../obsidian/retrospective.js';

const source='@Studio = 2h\n+09:00 1h (1h) [[Storia#Francia]]\n+10:00 1h (1h)';
const date='2098-01-03';
const start=+new Date(date+'T09:00:00');
const options={source,date,blockId:'day',dailyAuthority:true,candidateGrammar:true,sourceAuthority:true};
function archive(){
 const state=normalizeArchive({sessions:[]});
 applyDailyPlan(state,prepareDailyPlan({...options,state,now:new Date(start)}));
 return state;
}
test('elapsed heading can resume from matching live observations or a persisted clock',()=>{
 const state=archive(),session=state.sessions[0];
 session.headingTimer={cursor:start};
 const now=new Date(start+3900000);
 const replay=prepareDailyPlan({...options,state,now});
 applyDailyPlan(state,replay);
 assert.equal(state.history[0].planned,true);
 assert.equal(state.sessions[0].headingTimer.cursor,start);
 const empty=normalizeArchive({sessions:[]});
 const restored=prepareDailyPlan({...options,state:empty,now,keepHeadingOpen:s=>s.timerStartedAt===session.timerStartedAt&&s.linkedNotes[0]?.path==='Storia#Francia'});
 assert.equal(restored.records[0].planned,true);
 assert.equal(prepareDailyPlan({...options,state:empty,now}).records[0].elapsedFromDaily,true);
});
test('elastic completion replays one daily row with planned, measured and wall time',()=>{
 const state=archive(),session=state.sessions[0],id=session.id;
 const path='Storia.md#^lettura';
 session.actualSeconds=3600;
 session.headingTimer={budget:3000,breakMs:600000,waitingMs:12000,suspendedMs:30000,doneAt:start+4242000,
  history:[{path,label:'Lettura',seconds:3000,elapsed:3600,actual:3600}]};
 session.observedCycles={[start+3000000]:{work:3600,tasks:{[path]:{path,label:'Lettura',seconds:3600}}}};
 const selected=new Map([[id,4200]]);
 const written=expandCompletedRows({date,source},state.history,state.sessions,selected,{dailyAuthority:true});
 assert.equal(written.split('\n')[2],source.split('\n')[2]);
 const now=new Date(session.headingTimer.doneAt);
 const plan=prepareDailyPlan({...options,state,source:written,previousSource:source,sourceAuthority:false,registerCompletions:[...selected],now});
 applyDailyPlan(state,plan);
 for(let i=0;i<2;i++){
  const row=state.history.find(r=>r.sessionId===id);
  assert.equal(row.minutes,60);
  assert.equal(row.completedSeconds,4200);
  assert.equal(row.actualWorkSeconds,3600);
  assert.equal(row.cycleAttributions[0].headingTiming.wallMs,4242000);
  assert.equal(row.cycleAttributions[0].headingTiming.suspendedMs,30000);
  assert.equal(retrospectiveTotals(state,()=>date,()=> 'Storia.md').get('Storia.md').get('Studio'),3600);
  applyDailyPlan(state,prepareDailyPlan({...options,state,source:written,now}));
 }
});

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
  history:[{path,label:'Lettura',seconds:3000,elapsed:3600,actual:3600,mode:'ordinary'}]};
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
  assert.equal(row.cycleAttributions[0].headingTiming.segments[0].mode,'ordinary');
  assert.equal(row.cycleAttributions[0].headingTiming.suspendedMs,30000);
  assert.equal(retrospectiveTotals(state,()=>date,()=> 'Storia.md').get('Storia.md').get('Studio'),3600);
  applyDailyPlan(state,prepareDailyPlan({...options,state,source:written,now}));
 }
});

test('exact millisecond observations do not lose a second to floating point noise',async()=>{
 const {finalizeCycles}=await import('../obsidian/cycle-attribution.js');
 const path='Nota.md#^a';
 const s={actualSeconds:119.99999999999997,observedCycles:{123:{work:119.99999999999997,tasks:{[path]:{path,label:'A',seconds:119.99999999999997}}}}};
 const result=finalizeCycles({},s,120);
 assert.equal(result.work,120);assert.equal(result.cycles[0].tasks[0].seconds,120);
 s.actualSeconds=119.999;s.observedCycles[123].work=119.999;s.observedCycles[123].tasks[path].seconds=119.999;
 assert.equal(finalizeCycles({},s,120).work,119);
});


test('heading timers preserve distinct resource scopes and individual routine credits',async()=>{
 const {creditedWork}=await import('../obsidian/daily-register.js');
 const {fileCredits,individualTaskShares}=await import('../obsidian/shared-sessions.js');
 const {headingTiming}=await import('../obsidian/cycle-attribution.js');

 const state=normalizeArchive({sessions:[]});

 function row(id,section,seconds,mode){
  const task='Storia.md#^'+id;
  const note={path:'Storia#'+section,label:section};
  return {
   sessionId:id,
   registerBlock:'day',
   area:'Studio',
   completed:true,
   planned:false,
   minutes:1,
   completedSeconds:seconds,
   actualWorkSeconds:seconds,
   linkedNotes:[note],
   members:[{path:task,label:id,seconds}],
   cycleAttributions:[{
    end:100000,
    work:seconds,
    note,
    tasks:[{path:task,label:id,seconds}],
    headingTiming:{
     wallMs:seconds*1000,
     suspendedMs:0,
     waitingMs:0,
     breakMs:0,
     budget:seconds,
     segments:[{
      path:task,label:id,seconds,
      elapsed:seconds,actual:seconds,mode
     }]
    }
   }]
  };
 }

 const a=row('a','Francia',20,'ordinary');
 const b=row('b','Italia',30,'routine');

 assert.ok(headingTiming(a.cycleAttributions));
 assert.ok(headingTiming(b.cycleAttributions));

 state.history=[a,b];

 const byArea=new Map(),bySection=new Map();
 const totals=creditedWork(
  state,
  p=>p.replace(/\.md$/i,'')+'.md',
  ()=>'daily.md',
  byArea,
  {dailyOnly:true,bySection}
 );

 assert.equal(totals.get('Storia.md'),50);
 assert.equal(byArea.get('Storia.md').get('Studio'),50);

 const sections=bySection.get('Storia.md');
 assert.equal(sections.size,2);
 assert.equal(sections.get('Francia').get('Studio'),20);
 assert.equal(sections.get('Italia').get('Studio'),30);

 assert.deepEqual(fileCredits(a,20),[
  {path:'Storia#Francia',seconds:20}
 ]);
 assert.deepEqual(fileCredits(b,30),[
  {path:'Storia#Italia',seconds:30}
 ]);

 assert.deepEqual(individualTaskShares(a,20),[]);
 assert.equal(individualTaskShares(b,30)[0].share,30);
});

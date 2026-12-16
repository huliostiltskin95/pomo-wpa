import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const baseline=process.env.TEMPVS_BASELINE_ROOT;
assert.ok(baseline,'Set TEMPVS_BASELINE_ROOT to the checked-out 1.2.0 source tree');
async function load(root){
 const get=path=>import(pathToFileURL(resolve(root,path)).href);
 const [core,daily,writer,retro,shared,allocations]=await Promise.all([
  get('core/tempo-simple.js'),get('obsidian/daily-plan.js'),get('obsidian/canonical-session.js'),
  get('obsidian/retrospective.js'),get('obsidian/shared-sessions.js'),get('obsidian/daily-allocations.js')
 ]);
 return {...core,...daily,...writer,...retro,...shared,...allocations};
}
const old=await load(baseline),candidate=await load(process.cwd());
const date='2090-10-10',blockId='interop';
const input='@Studio = 1h\n+09:00 1h (1h) done=3599s [[A|Alias]] <!-- tempvs-start:12345 --> <!-- tempvs-allocation:slot-history -->';
const members=[{path:'A.md#^a',label:'A',seconds:1200,actualSeconds:1000,noBreak:true},{path:'B.md#^b',label:'B',seconds:1800,actualSeconds:1500,noBreak:true}];
const shared='@Studio = 1h\n'+old.withMembers('+09:00 1h (1h) done=3000s','shared-history',members,true,true,'off',2500);
function replay(api,source,archive){
 const state=api.normalizeArchive(archive?JSON.parse(JSON.stringify(archive)):{sessions:[]});
 const proposal=api.prepareDailyPlan({source,date,blockId,state,protectRegisterReplay:true,candidateGrammar:api===candidate,now:new Date(date+'T12:00:00'),id:()=>{throw Error('Unexpected new ID')}});
 api.applyDailyPlan(state,proposal);
 return state;
}
function snapshot(api,state){
 const r=state.history[0],s=state.sessions[0],totals=api.retrospectiveTotals(state,()=> 'daily.md',p=>p.endsWith('.md')?p:p+'.md');
 assert.equal(state.history.length,1);assert.equal(state.sessions.length,1);
 assert.ok(!state.syncDeleted.history?.includes(r.sessionId));assert.ok(!state.syncDeleted.sessions?.includes(s.id));
 return {id:r.sessionId,sessionId:s.id,gross:r.minutes,done:r.completedSeconds,actual:s.actualSeconds,work:r.actualWorkSeconds,links:r.linkedNotes,members:r.members,pause:r.pauseMode,breakEnabled:s.breakEnabled,locked:r.locked,continuous:r.continuous,start:s.timerStartedAt,end:s.timerEndsAt,credits:[...totals].map(([path,areas])=>[path,[...areas]]).sort((a,b)=>a[0].localeCompare(b[0]))};
}
for(const [label,source] of [['precise completed row',input],['shared completed row',shared]]){
 test('1.2.0 and candidate writer interoperability: '+label,()=>{
  const seed=replay(old,source);
  const expected=snapshot(old,seed);
  assert.equal(expected.gross,60);
  if(label.startsWith('precise')){
   assert.equal(expected.done,3599);assert.equal(expected.id,'history');assert.equal(expected.credits[0][1][0][1],3599);
   assert.equal(new Date(expected.start).getMilliseconds(),345);
  }else{
   assert.equal(expected.work,2500);assert.equal(expected.actual,2500);assert.equal(expected.breakEnabled,false);
   assert.deepEqual(expected.credits.map(x=>x[1][0][1]),[1000,1500]);
  }
  for(const [writer,reader] of [[old,candidate],[candidate,old]]){
   const origin=replay(writer,source);
   const written='@Studio = 1h\n'+writer.canonicalSessionLine(origin.history[0],origin.sessions[0],date);
   for(const archive of [undefined,origin]){
    const next=replay(reader,written,archive);
    assert.deepEqual(snapshot(reader,next),expected);
    assert.deepEqual(snapshot(reader,replay(reader,written,next)),expected);
   }
  }
 });
}


test('D004 candidate grouping writes individual rows readable by 1.2.0 without changing planned credit',()=>{
 const source='@Studio = 1h\n+09:00 1h [[A|Alias]]';
 const state=candidate.normalizeArchive({sessions:[]});let n=0;
 const plan=candidate.prepareDailyPlan({source,date,blockId,state,candidateGrammar:true,now:new Date(date+'T08:00:00'),id:()=> 'new-grammar-'+(++n)});
 candidate.applyDailyPlan(state,plan);
 assert.equal(state.history.length,2);
 const row=r=>({id:r.sessionId,start:r.start,minutes:r.minutes,links:r.linkedNotes,planned:r.planned,completed:r.completed});
 const expected=state.history.map(row);
 assert.deepEqual(expected.map(r=>r.minutes),[30,30]);
 assert.ok(expected.every(r=>r.planned&&!r.completed));
 const written='@Studio = 1h\n'+state.history.map(r=>candidate.canonicalSessionLine(r,state.sessions.find(s=>s.id===r.sessionId),date)).join('\n');
 for(const api of [old,candidate]){
  const rebuilt=replay(api,written);
  assert.deepEqual(rebuilt.history.map(row),expected);
  assert.deepEqual(replay(api,written,rebuilt).history.map(row),expected);
  assert.equal(api.retrospectiveTotals(rebuilt,()=> 'daily.md',p=>p).size,0);
 }
});

test('D009 actual candidate allocation writer is readable by 1.2.0 and candidate',()=>{
 const link={path:'A#Heading',label:'Alias'};
 const allocations=[{minutes:40,start:'23:30',dayOffset:0},{minutes:40,start:'00:10',dayOffset:1},{minutes:10,start:'00:50',dayOffset:1}];
 const markdown=allocations.reduce((body,a,i)=>candidate.appendUnifiedAllocation(body,{...a,cycleMinutes:a.minutes,area:'Studio',note:link,id:'slot-writer-'+i},candidate.normalizeArchive({sessions:[]}).defaults.simple.areas,{candidate:true}),'```TEMPVS\n@Studio = 1h30m\n```\n');
 const source=markdown.split('```TEMPVS\n')[1].split('\n```')[0];
 for(const api of [old,candidate]){
  const state=replay(api,source);
  const rows=s=>s.history.map(r=>({id:r.sessionId,start:r.start,minutes:r.minutes,links:r.linkedNotes,planned:r.planned,completed:r.completed}));
  assert.deepEqual(rows(state).map(r=>[r.id,r.start,r.minutes]),allocations.map((a,i)=>['writer-'+i,a.start,a.minutes]));
  assert.ok(rows(state).every(r=>r.planned&&!r.completed&&JSON.stringify(r.links)===JSON.stringify([link])));
  assert.deepEqual(rows(replay(api,source,state)),rows(state));
  assert.equal(api.retrospectiveTotals(state,()=> 'daily.md',p=>p).size,0);
 }
});

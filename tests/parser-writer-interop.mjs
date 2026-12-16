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


test('D009 actual heading writer across midnight preserves portions and slot identities in both checkouts',async()=>{
 const source='@Studio = 1h\n+23:30 1h [[Routine#Mattina|Alias]]';
 const state=candidate.normalizeArchive({sessions:[]});let n=0;
 const plan=candidate.prepareDailyPlan({source,date,blockId,state,candidateGrammar:true,now:new Date(date+'T08:00:00'),id:()=> 'heading-interop-'+(++n)});
 assert.deepEqual(plan.records.map(r=>r.minutes),[30,30]);
 const {materializeHeadings}=await import('../obsidian/heading-associations.js');
 const {fileTasks}=await import('../obsidian/task-syntax.js');
 const file={path:'Routine.md',text:'# Mattina\n- [ ] A ⌚️1x30m ^a\n- [ ] B ⌚️1x15m ^b\n# Sera\n- [ ] C ⌚️1x5m ^c'};
 const vault={getMarkdownFiles:()=>[file],getAbstractFileByPath:p=>p===file.path?file:null};
 let identified=0;
 const taskSync={index:(path,markdown)=>fileTasks(markdown,true).map(t=>({...t,path})),identify:async t=>{identified++;return t;}};
 const daily={plugin:{app:{vault},taskSync,state},readMarkdown:async f=>f.text};
 const written=await materializeHeadings(daily,plan,{file:{path:date+'.md'}});
 assert.equal(identified,2);
 assert.equal(written.split('\n').length,3);
 const ids=plan.records.map(r=>r.sessionId);
 const snapshot=s=>s.history.map(r=>{
  const session=s.sessions.find(x=>x.id===r.sessionId);
  assert.ok(session);
  assert.ok(!s.syncDeleted.history?.includes(r.sessionId));
  assert.ok(!s.syncDeleted.sessions?.includes(r.sessionId));
  return {id:r.sessionId,start:r.start,date:r.date,minutes:r.minutes,links:r.linkedNotes,
   members:r.members.map(m=>[m.path,m.seconds,m.portion]),continuous:r.continuous,
   planned:r.planned,completed:r.completed,timerStartedAt:session.timerStartedAt,timerEndsAt:session.timerEndsAt};
 });
 const expected=snapshot(replay(candidate,written));
 assert.deepEqual(expected.map(r=>r.id),ids);
 assert.deepEqual(expected.map(r=>r.minutes),[30,30]);
 assert.deepEqual(expected.map(r=>r.start),['23:30','00:00']);
 assert.deepEqual(expected.map(r=>r.date),[date,'2090-10-11']);
 assert.deepEqual(expected.map(r=>r.members),[
  [['Routine.md#^a',1500,true]],[['Routine.md#^a',300,true],['Routine.md#^b',900,true]]]);
 assert.ok(expected.every(r=>r.planned&&!r.completed&&r.continuous&&r.links[0].label==='Alias'));
 for(const api of [old,candidate]){
  const rebuilt=replay(api,written);
  assert.deepEqual(snapshot(rebuilt),expected);
  assert.deepEqual(snapshot(replay(api,written,rebuilt)),expected);
  assert.equal(api.retrospectiveTotals(rebuilt,()=> 'daily.md',p=>p).size,0);
  const rewritten='@Studio = 1h\n'+rebuilt.history.map(r=>api.canonicalSessionLine(r,rebuilt.sessions.find(s=>s.id===r.sessionId),date)).join('\n');
  const other=api===old?candidate:old;
  assert.deepEqual(snapshot(replay(other,rewritten)),expected);
  assert.deepEqual(snapshot(replay(other,rewritten,rebuilt)),expected);
 }
});


test('D009 group marker cannot simply be replaced by individual slot markers without losing legacy deduplication',()=>{
 const group='<!-- tempvs-allocation:group-marker -->';
 const a='<!-- tempvs-allocation:slot-marker-a -->',b='<!-- tempvs-allocation:slot-marker-b -->';
 const fence='\x60\x60\x60';
 const original='@Studio = 2h\n+ 1h '+group;
 const individual='@Studio = 2h\n+ 30m '+a+'\n+ 30m '+b;
 const markdown=source=>fence+'TEMPVS\n'+source+'\n'+fence+'\n\n'+fence+'TEMPVS-assegnazioni\nStudio @1h '+group+'\n'+fence+'\n';
 const extract=body=>body.split(fence+'TEMPVS\n')[1].split('\n'+fence)[0];
 for(const api of [old,candidate]){
  const state=api.normalizeArchive({sessions:[]});const areas=state.defaults.simple.areas;
  let n=0;
  const prepare=source=>api.prepareDailyPlan({source,date,blockId,state,candidateGrammar:api===candidate,id:()=> 'generated-'+(++n)});
  const merge=source=>extract(api.mergeAllocationBlocks(markdown(source),{path:date+'.md'},date,areas));
  assert.equal(prepare(merge(original)).budgets[0].assigned,3600);
  assert.equal(prepare(individual).budgets[0].assigned,3600);
  assert.equal(prepare(merge(individual)).budgets[0].assigned,7200);
  // A group marker on the first row avoids importing twice, but no longer
  // carries that row's individual identity on a fresh replay.
  const onlyGroup=individual.replace(a,group);
  const plan=prepare(merge(onlyGroup));
  assert.equal(plan.budgets[0].assigned,3600);
  assert.notEqual(plan.records[0].sessionId,'marker-a');
  assert.equal(plan.records[1].sessionId,'marker-b');
  // Both obvious ways to stack the existing suffixes are invalid syntax.
  for(const both of [a+' '+group,group+' '+a]){
   assert.throws(()=>prepare(individual.replace(a,both)));
  }
 }
});

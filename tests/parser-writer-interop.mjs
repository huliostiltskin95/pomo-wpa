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


test('Q06 historical heading import remains intact while an ordinary heading is materialized',async()=>{
 const marker='<!-- tempvs-allocation:group-q06 -->';
 const historic='+09:00 1h [[Historical#Mattina|Storico]] '+marker;
 const source='@Studio = 2h\n'+historic+'\n+11:00 30m [[Routine#Mattina|Alias]]\n+12:00 30m done=750s [[Credit]] <!-- tempvs-allocation:slot-q06-credit -->';
 const state=candidate.normalizeArchive({sessions:[]});let n=0;
 const plan=candidate.prepareDailyPlan({source,date,blockId,state,candidateGrammar:true,now:new Date(date+'T08:00:00'),id:()=> 'q06-'+(++n)});
 const {materializeHeadings}=await import('../obsidian/heading-associations.js');
 const {fileTasks}=await import('../obsidian/task-syntax.js');
 // No file for the historical heading: the excluded row must not be resolved.
 const file={path:'Routine.md',text:'# Mattina\n- [ ] A ⌚️1x20m ^a'};
 const vault={getMarkdownFiles:()=>[file],getAbstractFileByPath:p=>p===file.path?file:null};
 const identified=[],warnings=[];
 const taskSync={index:(path,markdown)=>fileTasks(markdown,true).map(t=>({...t,path})),identify:async t=>{identified.push(t.path);return t;}};
 const daily={plugin:{app:{vault},taskSync,state},readMarkdown:async f=>f.text};
 const written=await materializeHeadings(daily,plan,{file:{path:date+'.md'}},message=>warnings.push(message));
 assert.equal(written.split('\n')[1],historic);
 assert.match(written,/tempvs-tasks:/);assert.deepEqual(identified,['Routine.md']);
 assert.equal(warnings.length,1);assert.match(warnings[0],/Riga 2/);
 assert.equal(written.split('\n').at(-1),source.split('\n').at(-1));
 const fence='\x60\x60\x60';
 const body=fence+'TEMPVS\n'+written+'\n'+fence+'\n\n'+fence+'TEMPVS-assegnazioni\nStudio @1h '+marker+'\n'+fence+'\n';
 for(const api of [old,candidate]){
  const merged=api.mergeAllocationBlocks(body,{path:date+'.md'},date,state.defaults.simple.areas);
  const input=merged.split(fence+'TEMPVS\n')[1].split('\n'+fence)[0];
  assert.equal(input,written);
  let i=0;
  const seed=api.normalizeArchive({sessions:[]});
  const apply=()=>{
   const p=api.prepareDailyPlan({source:input,date,blockId,state:seed,candidateGrammar:api===candidate,now:new Date(date+'T08:00:00'),id:()=> 'q06-replay-'+(++i)});
   assert.equal(p.budgets[0].assigned,7200);
   api.applyDailyPlan(seed,p);
   return seed.history.map(r=>[r.sessionId,r.minutes,r.completedSeconds,r.linkedNotes,r.members]);
  };
  const expected=apply();
  assert.equal(expected.length,3);assert.deepEqual(expected.map(x=>x[1]),[60,30,30]);
  assert.equal(expected[2][2],750);
  assert.deepEqual(apply(),expected);
  assert.equal(api.retrospectiveTotals(seed,()=> 'daily.md',p=>p).get('Credit').get('Studio'),750);
 }
});

test('Q08 second-exact legacy allocation cannot be inserted into a 1.2.0 canonical budget',async()=>{
 for(const [api,root] of [[old,baseline],[candidate,process.cwd()]]){
  const {parseAreaRegister}=await import(pathToFileURL(resolve(root,'obsidian/area-register.js')).href);
  const areas=api.normalizeArchive({sessions:[]}).defaults.simple.areas;
  const allocation={area:'Studio',minutes:27.5,cycleMinutes:27.5,start:'18:00',offsetMs:12345,note:{path:'A',label:'Alias'},id:'slot-q08'};
  const row=api.unifiedAllocationRow(allocation);
  assert.match(row,/@1650s/);assert.match(row,/18:00:12\.345/);
  const legacy=parseAreaRegister('Studio = 2h\n'+row,areas);
  assert.equal(legacy.slots.length,1);
  assert.equal(legacy.slots[0].minutes*60,1650);
  assert.equal(legacy.slots[0].offset,12.345);
  assert.deepEqual(legacy.slots[0].linkedNotes,[allocation.note]);
  assert.throws(()=>parseAreaRegister('@Studio = 2h\n'+row,areas,{},{candidate:api===candidate}));
  const write=()=>api.appendUnifiedAllocation('~~~TEMPVS\n@Studio = 2h\n~~~',allocation,areas,{candidate:api===candidate});
  if(api===old)assert.throws(write,/minuti interi/);
  else{
   const source=write().split('~~~TEMPVS\n')[1].split('\n~~~')[0];
   assert.match(source,/1650s/);
   assert.equal(parseAreaRegister(source,areas).slots[0].minutes*60,1650);
  }
 }
});


test('Q08 legacy register has an exact existing representation using an explicit member and completion writer',()=>{
 const allocation={area:'Studio',minutes:27.5,cycleMinutes:27.5,start:'18:00',offsetMs:12345,id:'slot-q08-legacy',note:{path:'A.md#^a',label:'⌚ A',seconds:1650}};
 const markdown='~~~TEMPVS\nStudio = 2h\n~~~';
 const areas=candidate.normalizeArchive({sessions:[]}).defaults.simple.areas;
 const written=candidate.appendUnifiedAllocation(markdown,allocation,areas);
 const source=written.split('~~~TEMPVS\n')[1].split('\n~~~')[0];
 for(const api of [old,candidate]){
  const state=replay(api,source);
  const row=state.history[0],session=state.sessions[0];
  assert.equal(row.sessionId,'q08-legacy');
  assert.equal(row.minutes*60,1650);assert.equal(session.id,row.sessionId);
  assert.equal(+new Date(session.timerEndsAt)- +new Date(session.timerStartedAt),1650000);
  assert.equal(new Date(session.timerStartedAt).getMilliseconds(),345);
  assert.equal(row.members[0].path,allocation.note.path);
  assert.equal(row.members[0].seconds,1650);
  assert.equal(api.retrospectiveTotals(state,()=> 'daily.md',p=>p).size,0);
  const completed=api.expandCompletedRows({source,date},state.history,state.sessions,new Map([[row.sessionId,1650]]));
  for(const reader of [old,candidate]){
   const done=replay(reader,completed);
   const record=done.history[0];
   assert.equal(record.sessionId,row.sessionId);assert.equal(record.minutes*60,1650);
   assert.equal(record.completedSeconds,1650);assert.equal(record.members[0].path,allocation.note.path);
   assert.equal(reader.retrospectiveTotals(done,()=> 'daily.md',p=>p).get('A.md').get('Studio'),1650);
   assert.deepEqual(snapshot(reader,replay(reader,completed,done)),snapshot(reader,done));
  }
 }
});


test('Q09 canonical exact seconds preserve IDs and timing through actual writer, completion and replay',()=>{
 const allocation={area:'Studio',minutes:27.5,cycleMinutes:27.5,start:'18:00',offsetMs:12345,id:'slot-q09',note:{path:'A.md#^a',label:'⌚ A'}};
 const original='~~~TEMPVS\n@Studio = 2h\n~~~';
 const areas=candidate.normalizeArchive({sessions:[]}).defaults.simple.areas;
 for(const mode of [false,true]){
  const markdown=candidate.appendUnifiedAllocation(original,allocation,areas,{candidate:mode});
  const source=markdown.split('~~~TEMPVS\n')[1].split('\n~~~')[0];
  assert.match(source,/1650s/);
  assert.throws(()=>replay(old,source));
  const state=replay(candidate,source),row=state.history[0],session=state.sessions[0];
  assert.equal(row.sessionId,'q09');assert.equal(row.minutes*60,1650);
  assert.equal(session.id,row.sessionId);
  assert.equal(+new Date(session.timerEndsAt)- +new Date(session.timerStartedAt),1650000);
  assert.equal(new Date(session.timerStartedAt).getMilliseconds(),345);
  assert.deepEqual(row.linkedNotes,[allocation.note]);
  assert.equal(candidate.retrospectiveTotals(state,()=> 'daily.md',p=>p).size,0);
  const individual='@Studio = 2h\n'+candidate.canonicalSessionLine(row,session,date);
  assert.deepEqual(snapshot(candidate,replay(candidate,individual)),snapshot(candidate,state));
  const completed=candidate.expandCompletedRows({source,date},state.history,state.sessions,new Map([[row.sessionId,1649]]));
  const done=replay(candidate,completed);
  assert.equal(done.history[0].sessionId,row.sessionId);
  assert.equal(done.history[0].minutes*60,1650);assert.equal(done.history[0].completedSeconds,1649);
  assert.equal(candidate.retrospectiveTotals(done,()=> 'daily.md',p=>p).get('A.md').get('Studio'),1649);
  assert.deepEqual(snapshot(candidate,replay(candidate,completed,done)),snapshot(candidate,done));
 }
});

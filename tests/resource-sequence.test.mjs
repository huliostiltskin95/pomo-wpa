import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createResourceSequence,activeResource,addResource,recordResourceObservation,completeResource,resourceSequenceTotals,resourceSessionIdentity,resourceSessionSignature,createResourceTransition,reconcileResourceTransition} from '../obsidian/resource-sequence.js';
import {resourceSequenceRow,readResourceSequenceRow} from '../obsidian/resource-sequence-syntax.js';
const A={path:'A#Lettura',label:'Lettura'}, B={path:'B',label:'B'};
const start=()=>createResourceSequence(A);
const work=(id,resource,ms,mode='ordinary',task=null)=>({id,resource,ms,mode,task,cycle:1});
test('single active resource, no auto completion on empty/unknown/blocked models',()=>{
 let s=start();
 assert.throws(()=>addResource(s,B));
 for(const units of [[],[{task:{done:false,availability:'unknown'}}],[{task:{done:false,availability:'blocked'}}],[{task:{done:false,availability:'future'}}]])assert.throws(()=>completeResource(s,{model:{units}}));
 s=completeResource(s,{model:{units:[{task:{done:true}}]}});
 assert.equal(activeResource(s),null);s=addResource(s,B);
 assert.deepEqual(activeResource(s),B);assert.throws(()=>addResource(completeResource(s,{manual:true}),A));
});
test('mixed resources, exact measured accounting and replay idempotency',()=>{
 let s=start();
 const o=work('1',A.path,1500,'ordinary','B#^same');
 s=recordResourceObservation(s,o);assert.deepEqual(recordResourceObservation(s,o),s);
 assert.throws(()=>recordResourceObservation(s,{...o,ms:1501}));
 s=addResource(completeResource(s,{manual:true}),B);
 assert.throws(()=>recordResourceObservation(s,work('2',A.path,1000)));
 s=recordResourceObservation(s,work('2',B.path,1500,'routine','B#^same'));
 const t=resourceSequenceTotals(s);
 assert.equal(t.work,3);assert.deepEqual(t.resources.map(r=>r.seconds),[1,2]);assert.deepEqual(t.individual,[{path:'B#^same',seconds:2}]);assert.equal(t.cycles[0].work,3);
});
test('versioned visible syntax round trip, legacy unchanged, tamper rejected',()=>{
 let s=start();s=recordResourceObservation(s,work('1',A.path,1200000));s=addResource(completeResource(s,{manual:true}),B);
 const line=resourceSequenceRow('+09:00 60m <!-- tempvs-allocation:slot-1 -->',s);
 assert.match(line,/\[\[A#Lettura\|Lettura\]\] rdone=1200s \[\[B\]\]/);
 assert.deepEqual(readResourceSequenceRow(line).sequence,s);
 assert.equal(readResourceSequenceRow('+09:00 60m [[A]] [[B]] done'),null);
 assert.throws(()=>readResourceSequenceRow(line.replace('rdone=1200s','rdone=1201s')));
 assert.throws(()=>readResourceSequenceRow('+09:00 60m [[A]] rdone=0s'));
});
test('stable identity, signature changes, recovery at each boundary',()=>{
 const before=start(),after=completeResource(before,{manual:true});
 const identity=resourceSessionIdentity('block','slot');
 assert.notEqual(resourceSessionSignature({},before),resourceSessionSignature({},after));
 const j=createResourceTransition({id:'1',identity,beforeSource:'old',afterSource:'new',beforeState:before,afterState:after});
 assert.equal(reconcileResourceTransition(j,'old',before).action,'write-source');
 assert.deepEqual(reconcileResourceTransition(j,'new',before),{action:'apply-state',state:after});
 assert.equal(reconcileResourceTransition(j,'new',after).action,'close');
 assert.throws(()=>reconcileResourceTransition(j,'changed',before));
 assert.throws(()=>reconcileResourceTransition(j,'old',after));
});
import {createResourceClock,advanceResourceClock} from '../obsidian/resource-sequence-clock.js';
import {beginResourceTransition,recoverResourceTransition} from '../obsidian/resource-sequence-transaction.js';
test('ordinary cadence freezes in routine and inter-resource waiting, including due break',()=>{
 let sequence=start(),clock=createResourceClock({budgetMs:16000,focusMs:5000,breakMs:1000,at:0});
 ({clock,sequence}=advanceResourceClock(clock,sequence,{to:5000}));
 assert.equal(clock.cadenceMs,5000);
 sequence=completeResource(sequence,{manual:true});
 ({clock,sequence}=advanceResourceClock(clock,sequence,{to:8000}));
 assert.equal(clock.waitingMs,3000);assert.equal(clock.remainingMs,11000);
 sequence=addResource(sequence,B);
 ({clock,sequence}=advanceResourceClock(clock,sequence,{to:11000,mode:'routine',task:'B#^x'}));
 assert.equal(clock.cadenceMs,5000);assert.equal(clock.ordinaryBreakMs,0);
 sequence=addResource(completeResource(sequence,{manual:true}),{path:'C',label:'C'});
 ({clock,sequence}=advanceResourceClock(clock,sequence,{to:12000}));
 assert.equal(clock.ordinaryBreakMs,1000);assert.equal(clock.cadenceMs,0);
 ({clock,sequence}=advanceResourceClock(clock,sequence,{to:30000}));
 assert.equal(clock.remainingMs,0);assert.equal(activeResource(sequence).path,'C');
 assert.equal(resourceSequenceTotals(sequence).milliseconds+clock.ordinaryBreakMs,16000);
});
test('completed row retains rdone before global done, invalid global total rejected',()=>{
 const s=completeResource(recordResourceObservation(start(),work('1',A.path,1500)),{manual:true});
 const line=resourceSequenceRow('+09:00 60m',s,{completed:true,completedSeconds:2});
 assert.match(line,/rdone=1s done=2s/);
 assert.deepEqual(readResourceSequenceRow(line).sequence,s);
 assert.throws(()=>readResourceSequenceRow(line.replace('done=2s','done=0s')));
});
test('durable transition adapter recovers failure after every write',async()=>{
 for(const failure of ['journal','source','state','clear']){
  const before=start(),after=completeResource(before,{manual:true});
  let source='old',state=before,journal=null,fail=true;
  const cut=k=>{if(fail&&k===failure){fail=false;throw Error('interruzione simulata');}};
  const adapter={
   readSource:async()=>source,readState:async()=>state,readJournal:async()=>journal,
   writeJournal:async j=>{journal=j;cut('journal');},
   compareWriteSource:async (a,b)=>{assert.equal(source,a);source=b;cut('source');},
   compareWriteState:async (a,b)=>{assert.deepEqual(state,a);state=b;cut('state');},
   clearJournal:async j=>{assert.deepEqual(journal,j);journal=null;cut('clear');}
  };
  await assert.rejects(beginResourceTransition(adapter,{id:'1',identity:'slot',beforeSource:'old',afterSource:'new',beforeState:before,afterState:after}),/interruzione/);
  await recoverResourceTransition(adapter);
  assert.equal(source,'new');assert.deepEqual(state,after);assert.equal(journal,null);
  assert.equal(await recoverResourceTransition(adapter),null);
 }
});
import {canonicalRow} from '../obsidian/canonical-daily.js';
import {completionSuffix} from '../obsidian/retrospective.js';
test('syntax adapter interoperates with the existing canonical reader without reinterpreting global done',()=>{
 let s=completeResource(recordResourceObservation(start(),work('1',A.path,1200000)),{manual:true});
 s=completeResource(recordResourceObservation(addResource(s,B),work('2',B.path,1800000)),{manual:true});
 const line=resourceSequenceRow('+09:00 60m',s,{completed:true});
 const {planning}=readResourceSequenceRow(line),completion=completionSuffix(planning);
 assert.equal(completion.seconds,null);
 const parsed=canonicalRow(completion.base);
 assert.equal(parsed.minutes,60);
 assert.deepEqual(parsed.linkedNotes,[A,B]);
 assert.throws(()=>resourceSequenceRow(line,s));
});
test('unmeasured time and suspension cannot fabricate resource credit',()=>{
 let sequence=start(),clock=createResourceClock({budgetMs:10000,focusMs:5000,breakMs:1000,at:0});
 ({clock,sequence}=advanceResourceClock(clock,sequence,{to:1000,paused:true}));
 ({clock,sequence}=advanceResourceClock(clock,sequence,{to:9000,measured:false}));
 assert.equal(clock.suspendedMs,1000);assert.equal(clock.ordinaryBreakMs,1000);assert.equal(clock.unmeasuredMs,7000);
 assert.equal(clock.remainingMs,2000);assert.equal(resourceSequenceTotals(sequence).work,0);
});

test('daily replay preserves sequence identity and credits after the scheduled end',async()=>{
 const {normalizeArchive}=await import('../core/tempo-simple.js');
 const {prepareDailyPlan,applyDailyPlan,replayKey}=await import('../obsidian/daily-plan.js');
 const {expandCompletedRows,retrospectiveTotals}=await import('../obsidian/retrospective.js');
 const date='2098-01-03';
 const startAt=+new Date(date+'T09:00:00');
 const state=normalizeArchive({sessions:[]});
 const base='+09:00 1h (1h) <!-- tempvs-allocation:slot-seq -->';
 const fresh=start();
 const initial='@Studio = 1h\n'+resourceSequenceRow(base,fresh);
 const options={date,blockId:'day',state,dailyAuthority:true,candidateGrammar:true};
 const apply=extra=>applyDailyPlan(state,prepareDailyPlan({...options,...extra}));
 apply({source:initial,sourceAuthority:true,now:new Date(startAt-1000)});
 const live=state.sessions[0];
 live.resourceSequence=recordResourceObservation(fresh,work('1',A.path,1500));
 const next=completeResource(live.resourceSequence,{manual:true});
 const checkpoint='@Studio = 1h\n'+resourceSequenceRow(base,next);
 apply({source:checkpoint,previousSource:initial,now:new Date(startAt+2000),
  registerEdit:{kind:'resource',id:'seq',before:replayKey(state.history[0]),next}});
 assert.equal(state.sessions[0].id,'seq');
 assert.equal(state.history[0].resourceSequence.resources[0].completed,true);
 apply({source:checkpoint,sourceAuthority:true,now:new Date(startAt+7200000)});
 assert.equal(state.history[0].planned,true);
 const completed=new Map([['seq',1]]);
 const source=expandCompletedRows({source:checkpoint,date},state.history,state.sessions,completed,{dailyAuthority:true});
 apply({source,previousSource:checkpoint,registerCompletions:[...completed],now:new Date(startAt+7200000)});
 assert.equal(state.history[0].completed,true);
 assert.equal(retrospectiveTotals(state,()=>date+'.md',path=>path).get('A').get('Studio'),1);
});

test('legacy heading and continuous routine import measured credits without adding the gross reservation',async()=>{
 const {importLegacyResource}=await import('../obsidian/resource-sequence-legacy.js');
 const date='2098-01-03',start=+new Date(date+'T09:00:00');
 const note={path:'A.md#Lettura',label:'Lettura'}, task='A.md#^uno';
 const row={planned:true,linkedNotes:[note]};
 const session={date,start:'09:00',end:'10:00',workMinutes:50,breakEnabled:true,
  actualSeconds:12,observedCycles:{[start+3000000]:{work:12,tasks:{[task]:{path:task,seconds:10}}}},
  headingTimer:{cursor:start+15000,history:[],current:{path:task,mode:'ordinary'},breakMs:0}};
 const sequence=importLegacyResource(row,session,note,start+16000);
 const totals=resourceSequenceTotals(sequence);
 assert.equal(totals.work,12);
 assert.deepEqual(totals.individual,[]);
 assert.equal(sequence.clock.remainingMs,3585000);
 assert.equal(sequence.clock.unmeasuredMs,3000);
 const file={path:'A.md',label:'A'};
 const legacyRoutine={planned:true,linkedNotes:[file],continuous:true,members:[{path:task,noBreak:true,seconds:60}]};
 const routine=importLegacyResource(legacyRoutine,{...session,headingTimer:undefined,continuous:true,breakEnabled:false},file,start+16000);
 const result=resourceSequenceTotals(routine);
 assert.equal(result.work,12);
 assert.deepEqual(result.individual,[{path:task,seconds:10}]);
 assert.equal(routine.clock.cadenceMs,0);
 assert.throws(()=>importLegacyResource({...row,linkedNotes:[note,{path:'A.md#Schemi',label:'Schemi'}]},session,note,start+16000),/attribuzione ambigua/);
 assert.throws(()=>importLegacyResource({...row,planned:false,completed:true},session,note,start+16000),/non aperta/);
});

test('legacy attribution converts a uniquely reconstructible destination automatically',async()=>{
 const {inspectLegacyResource,importLegacyResource}=await import('../obsidian/resource-sequence-legacy.js');
 const at=+new Date('2098-01-03T09:00:16'),note={path:'A.md#Lettura',label:'Lettura'};
 const row={planned:true,linkedNotes:[note]};
 const live={date:'2098-01-03',start:'09:00',end:'10:00',workMinutes:50,actualSeconds:2,
  observedCycles:{[at]:{work:2,tasks:{}}},headingTimer:{cursor:at,lastAt:at,history:[],current:null,breakMs:0}};
 const inspected=inspectLegacyResource(row,live,at);
 assert.equal(inspected.status,'unique');assert.equal(inspected.note.path,note.path);
 const sequence=importLegacyResource(row,live,inspected.note,at);
 assert.equal(resourceSequenceTotals(sequence).work,2);
 assert.deepEqual(sequence.legacyResolution,{version:1,method:'unique',resource:note.path,sourceLinks:[note.path]});
});

test('multiple compatible headings stay ambiguous and preserve source and measured credits',async()=>{
 const {inspectLegacyResource}=await import('../obsidian/resource-sequence-legacy.js');
 const notes=[{path:'A.md#Lettura',label:'Lettura'},{path:'A.md#Schemi',label:'Schemi'}];
 const row={planned:true,linkedNotes:notes},at=+new Date('2098-01-03T09:00:16');
 const live={date:'2098-01-03',start:'09:00',end:'10:00',workMinutes:50,actualSeconds:2,
  observedCycles:{[at]:{work:2,tasks:{}}},headingTimer:{cursor:at,lastAt:at,history:[],current:null,breakMs:0}};
 const before=JSON.stringify({row,live});
 const inspected=inspectLegacyResource(row,live,at);
 assert.equal(inspected.status,'ambiguous');assert.deepEqual(inspected.candidates,notes);
 assert.equal(JSON.stringify({row,live}),before);
});

test('explicit legacy resolution records provenance and is idempotent',async()=>{
 const {importLegacyResource}=await import('../obsidian/resource-sequence-legacy.js');
 const notes=[{path:'A.md#Lettura',label:'Lettura'},{path:'A.md#Schemi',label:'Schemi'}];
 const row={planned:true,linkedNotes:notes},at=+new Date('2098-01-03T09:00:16');
 const live={date:'2098-01-03',start:'09:00',end:'10:00',workMinutes:50,actualSeconds:2,
  observedCycles:{[at]:{work:2,tasks:{}}},headingTimer:{cursor:at,lastAt:at,history:[],current:null,breakMs:0}};
 const choice={note:notes[1],reason:'La sessione era dedicata agli schemi.'};
 const first=importLegacyResource(row,live,choice.note,at,choice);
 const repeated=importLegacyResource(row,live,choice.note,at,choice);
 assert.deepEqual(repeated,first);
 assert.equal(resourceSequenceTotals(first).work,2);
 assert.deepEqual(first.legacyResolution,{version:1,method:'user',resource:notes[1].path,
  sourceLinks:notes.map(note=>note.path),reason:choice.reason});
});

test('persisted legacy totals that cannot be represented without semantic change stop adaptation',async()=>{
 const {inspectLegacyResource,importLegacyResource}=await import('../obsidian/resource-sequence-legacy.js');
 const note={path:'A.md#Lettura',label:'Lettura'},row={planned:true,linkedNotes:[note],actualWorkSeconds:7};
 const at=+new Date('2098-01-03T09:00:16');
 const live={date:'2098-01-03',start:'09:00',end:'10:00',workMinutes:50,actualSeconds:7,
  observedCycles:{[at]:{work:2,tasks:{}}},headingTimer:{cursor:at,lastAt:at,history:[],current:null,breakMs:0}};
 const inspected=inspectLegacyResource(row,live,at);
 assert.equal(inspected.status,'blocked');assert.match(inspected.reason,/consuntivo persistito/);
 assert.throws(()=>importLegacyResource(row,live,note,at),/consuntivo persistito/);
});

test('task estimates pause exactly at zero and routine work does not advance ordinary cadence',()=>{
 const sequence=start();
 const clock={...createResourceClock({budgetMs:30000,focusMs:5000,breakMs:1000,at:0}),
  task:{path:'A#^prima',label:'Prima',estimateMs:2000,elapsedMs:0,hold:false}};
 const first=advanceResourceClock(clock,sequence,{to:4000});
 assert.equal(first.clock.task.elapsedMs,2000);
 assert.equal(first.clock.waitingMs,2000);
 const paused=advanceResourceClock(first.clock,first.sequence,{to:6000,paused:true});
 assert.equal(paused.clock.suspendedMs,2000);
 const second=advanceResourceClock({...paused.clock,task:{path:'A#^seconda',estimateMs:3000,elapsedMs:0,hold:false}},paused.sequence,{to:9000,mode:'routine'});
 assert.equal(second.clock.cadenceMs,2000);
 assert.deepEqual(second.sequence.observations.map(o=>[o.task,o.ms]),[['A#^prima',2000],['A#^seconda',3000]]);
 assert.deepEqual(resourceSequenceTotals(second.sequence).individual,[{path:'A#^seconda',seconds:3}]);
});

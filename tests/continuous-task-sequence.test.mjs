import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceSequence,sequenceView,sequenceNext,sequenceHold,sequenceSnapshot} from '../obsidian/task-sequence.js';
import {withMembers,readMembers,recordedShares,splitCredit,taskWorkSeconds,sequenceCapacity,pausePolicy} from '../obsidian/shared-sessions.js';
import {normalizeArchive,measuredFocus} from '../core/tempo-simple.js';
import {prepareDailyPlan} from '../obsidian/daily-plan.js';
import {getPhase,sessionBounds} from '../core/tempo-core.js';
const members=[30,40,20,50,40].map((seconds,i)=>({path:'routine.md#^t'+i,label:'⌚ T'+i,seconds}));
test('five tasks occupy three minutes; 27 minutes remain available and no pause is inserted',()=>{
 const line=withMembers('+09:00 30m','test',members.map(m=>({...m,noBreak:true})),false,true);
 const plan=prepareDailyPlan({source:'@Personale = 1h\n'+line,date:'2090-10-10',state:normalizeArchive({sessions:[]}),blockId:'daily'});
 const s=plan.sessions[0],row=plan.records[0],bounds=sessionBounds(s);
 assert.equal(row.continuous,true);assert.equal(s.breakEnabled,false);
 assert.equal(getPhase(s,new Date(+bounds.end-1000)).kind,'work');
 assert.equal(measuredFocus(s,+bounds.start,+bounds.end,Infinity),1800);
 assert.equal(splitCredit(1800,row.members).residual,1620);
 assert.equal(taskWorkSeconds({count:1,minutes:3,seconds:null}),180);
 advanceSequence(s,180);assert.equal(sequenceView(s).current,undefined);
 assert.deepEqual(sequenceSnapshot(s,members,1800).map(m=>m.actualSeconds),[30,40,20,50,40]);
});
test('advance, skip, and hold record observed work only; residual stays unassigned',()=>{
 const s={continuous:true,members};advanceSequence(s,10);sequenceNext(s);
 sequenceHold(s);advanceSequence(s,100);assert.equal(sequenceView(s).current.path,members[1].path);
 sequenceHold(s);assert.equal(sequenceView(s).current.path,members[2].path);
 advanceSequence(s,20);const actual=sequenceSnapshot(s,members,130);
 const read=readMembers(withMembers('+09:00 30m done=130s','test',actual,false,true));
 const result=recordedShares({...read,minutes:30},130);
 assert.deepEqual(result.shares.map(m=>m.share),[10,100,20,0,0]);assert.equal(result.residual,0);
 assert.equal(recordedShares({members,minutes:30,continuous:true},130).residual,130);
});
test('historical shared session retains traditional credit and legacy metadata',()=>{
 const row=readMembers(withMembers('+09:00 30m','old',members));
 assert.equal(row.continuous,undefined);
 assert.equal(recordedShares({...row,minutes:30},900).shares[0].share,15);
});

test('runtime cursor cannot credit a different task after a stale snapshot',()=>{
 const s={continuous:true,members};advanceSequence(s,20);
 const reversed=[...members].reverse();
 assert.equal(sequenceSnapshot(s,reversed,20).reduce((n,m)=>n+m.actualSeconds,0),0);
});

import {parseTask,taskNote} from '../obsidian/task-syntax.js';
import {appendUnifiedAllocation} from '../obsidian/daily-allocations.js';
test('explicit ! is parsed with estimates, quotas and clocks; ordinary syntax unchanged',()=>{
 const t=parseTask('- [ ] T ⌚️3x30m=5m! +09:00 @Studio');
 assert.equal(t.noBreak,true);assert.equal(t.seconds,300);assert.equal(t.count,3);assert.deepEqual(t.times,['09:00']);assert.equal(t.area,'Studio');
 assert.equal(parseTask('- [ ] T ⌚️1x30m').noBreak,undefined);
 assert.ok(parseTask('- [ ] T ⌚️1x30m!!').error);
 assert.equal(taskNote({...t,path:'a.md',id:'t'}).noBreak,true);
});
test('mixed or ordinary task sequences retain pause regardless of their length; only unanimous exemption or override removes it',()=>{
 for(const [list,mode,expected] of [[members,undefined,true],[members.map((m,i)=>({...m,noBreak:i===0})),undefined,true],[members.map(m=>({...m,noBreak:true})),undefined,false],[members,'off',false],[members.map(m=>({...m,noBreak:true})),'on',true]]){
  const source='@Personale = 1h\n'+withMembers('+09:00 30m','test',list,false,true,mode);
  const plan=prepareDailyPlan({source,date:'2090-10-10',state:normalizeArchive({sessions:[]}),blockId:'daily'});
  const s=plan.sessions[0],r=plan.records[0],b=sessionBounds(s);
  assert.equal(s.breakEnabled,expected);assert.equal(getPhase(s,new Date(+b.end-1000)).kind,expected?'break':'work');
  assert.equal(measuredFocus(s,+b.start,+b.end,Infinity),expected?1500:1800);
  assert.equal(sequenceCapacity(r,1800),expected?1500:1800);
  assert.equal(r.pauseMode,mode);
 }
 assert.equal(pausePolicy({members:[]}),undefined);
});
test('a mixed sequence cannot silently consume its break; explicit override permits the full duration',()=>{
 const list=[{...members[0],seconds:1200,noBreak:true},{...members[1],seconds:600}];
 const prepare=mode=>prepareDailyPlan({source:'@Personale = 1h\n'+withMembers('+09:00 30m','test',list,false,true,mode),date:'2090-10-10',state:normalizeArchive({sessions:[]}),blockId:'daily'});
 assert.throws(()=>prepare(undefined),/Capacità insufficiente/);
 assert.equal(prepare('off').sessions[0].breakEnabled,false);
});
test('standalone exempt task survives canonical write-back with no pause',()=>{
 const state=normalizeArchive({sessions:[]}),areas=state.defaults.simple.areas;
 const md=appendUnifiedAllocation('~~~TEMPVS\n@Personale = 1h\n~~~\n',{area:'Personale',minutes:30,cycleMinutes:30,start:'09:00',note:{...members[0],seconds:undefined,noBreak:true}},areas);
 const source=md.split('~~~')[1].replace(/^TEMPVS\n/,'').trim();
 const plan=prepareDailyPlan({source,date:'2090-10-10',state,blockId:'daily'});
 assert.equal(plan.sessions[0].breakEnabled,false);assert.equal(plan.records[0].members[0].seconds,1800);
});
test('gross elapsed and net observed work remain distinct after completion',()=>{
 const line=withMembers('+09:00 30m done','test',members.map(m=>({...m,actualSeconds:m.seconds})),false,true,undefined,1500);
 const read=readMembers(line),r=recordedShares({...read,minutes:30},1800);
 assert.equal(read.actualWorkSeconds,1500);assert.equal(r.residual,1320);
});

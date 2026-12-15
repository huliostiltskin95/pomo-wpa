import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceSequence,sequenceView,sequenceNext,sequenceHold,sequenceSnapshot} from '../obsidian/task-sequence.js';
import {withMembers,readMembers,recordedShares,splitCredit,taskWorkSeconds} from '../obsidian/shared-sessions.js';
import {normalizeArchive,measuredFocus} from '../core/tempo-simple.js';
import {prepareDailyPlan} from '../obsidian/daily-plan.js';
import {getPhase,sessionBounds} from '../core/tempo-core.js';
const members=[30,40,20,50,40].map((seconds,i)=>({path:'routine.md#^t'+i,label:'⌚ T'+i,seconds}));
test('five tasks occupy three minutes; 27 minutes remain available and no pause is inserted',()=>{
 const line=withMembers('+09:00 30m','test',members,false,true);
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

import test from 'node:test';
import assert from 'node:assert/strict';
import {resourceOrderKey,orderedResourceNodes,moveResourceNode} from '../obsidian/resource-task-order.js';
import {readMembers,withMembers} from '../obsidian/shared-sessions.js';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan} from '../obsidian/daily-plan.js';
import {canonicalSessionLine} from '../obsidian/canonical-session.js';
const node=(id,index,depends=[])=>({task:{path:'A.md',id,index,tasksId:id,tasksDependsOn:depends,priorityRank:index},children:[]});
test('session-local order survives canonical replay without task quotas',()=>{
 const nodes=[node('a',0),node('b',1)],order=moveResourceNode(nodes,1,-1);
 assert.deepEqual(orderedResourceNodes(nodes,order).map(n=>n.task.id),['b','a']);
 const line=withMembers('+09:00 30m [[A]]','ordered',[],false,false,undefined,undefined,undefined,order);
 assert.deepEqual(readMembers(line).resourceOrder,order);
 const state=normalizeArchive({sessions:[]}),date='2099-01-01';
 const plan=prepareDailyPlan({source:'@Studio = 1h\n'+line,date,blockId:'day',state,candidateGrammar:true});
 assert.deepEqual(plan.records[0].resourceOrder,order);
 assert.equal(plan.records[0].members.length,0);
 assert.equal(plan.records[0].minutes,30);
 assert.deepEqual(readMembers(canonicalSessionLine(plan.records[0],plan.sessions[0],date)).resourceOrder,order);
});
test('moving siblings cannot invert an explicit dependency or duplicate indistinguishable task',()=>{
 assert.throws(()=>moveResourceNode([node('a',0),node('b',1,['a'])],1,-1),/dipendenza/);
 assert.throws(()=>moveResourceNode([node('a',0),node('a',1)],1,-1),/indistinguibili/);
 assert.equal(resourceOrderKey(node('a',0).task),resourceOrderKey(node('a',7).task));
});

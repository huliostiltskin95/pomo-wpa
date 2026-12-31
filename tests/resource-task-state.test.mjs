import test from 'node:test';
import assert from 'node:assert/strict';
import {queryResourceTaskState} from '../obsidian/resource-task-state.js';
const path='Folder/a+b.md', day='2099-01-01';
const indexed=[0,1,2,3,4,5].map(index=>({index,path,line:'- [ ] T'+index+' ⌚️5m',done:false}));
const snapshots=indexed.map(t=>({path,lineNumber:t.index,originalMarkdown:t.line,status:{type:t.index===4?'DONE':'TODO'},id:'id'+t.index,dependsOn:[]}));
test('Tasks owns eligibility and priority; exact indexed lines are mandatory',()=>{
 const api={queryTasks(q){
  assert.match(q,/^path regex matches \/\^Folder\\\/a\\\+b\\\.md\$\//);
  if(q.endsWith('sort by priority'))return [snapshots[1],snapshots[0],snapshots[2],snapshots[3],snapshots[4],{...snapshots[5],originalMarkdown:'changed'}];
  if(q.endsWith('not done'))return snapshots.filter(t=>t.lineNumber!==4);
  if(q.endsWith('is blocked'))return [snapshots[2]];
  if(q.endsWith('has start date'))return [snapshots[3]];
  if(q.endsWith('has scheduled date'))return [];
  if(q.endsWith('starts after '+day))return [snapshots[3]];
  if(q.endsWith('scheduled after '+day))return [];
  if(q.endsWith('due before '+day))return [snapshots[0]];
  throw Error(q);
 }};
 const result=queryResourceTaskState(api,path,day,indexed);
 assert.deepEqual(result.tasks.map(t=>t.availability),['ready','ready','blocked','future','done','unknown']);
 assert.equal(result.tasks[0].overdue,true);
 assert.equal(result.tasks[1].priorityRank,0);
 assert.equal(result.tasks[4].done,true);
 assert.equal(result.issues.length,1);
});
test('missing or failing Tasks API never enables a checkbox',()=>{
 for(const api of [null,{queryTasks(){throw Error('cache unavailable');}}]){
  const result=queryResourceTaskState(api,path,day,indexed);
  assert.equal(result.issues.length,1);
  assert.ok(result.tasks.every(t=>t.availability==='unknown'));
 }
});
test('Tasks cache may lag behind only the TEMPVS identity added while starting a segment',()=>{
 const indexedLine={...indexed[0],id:'tv-new',line:indexed[0].line+' ^tv-new'};
 const api={queryTasks:q=>q.endsWith('sort by priority')||q.endsWith('not done')?[snapshots[0]]:[]};
 assert.equal(queryResourceTaskState(api,path,day,[indexedLine]).tasks[0].availability,'ready');
 const changed={...indexedLine,line:indexedLine.line.replace('[ ]','[-]')};
 assert.equal(queryResourceTaskState(api,path,day,[changed]).tasks[0].availability,'unknown');
});

test('undated tasks returned by starts-after remain ready',()=>{
 const api={queryTasks(q){
  if(q.endsWith('sort by priority'))return snapshots;
  if(q.endsWith('not done'))return snapshots.filter(t=>t.lineNumber!==4);
  if(q.endsWith('has start date'))return [snapshots[3]];
  if(q.endsWith('has scheduled date'))return [snapshots[2]];
  if(q.endsWith('starts after '+day))return snapshots;
  if(q.endsWith('scheduled after '+day))return [snapshots[2]];
  if(q.endsWith('is blocked'))return [];
  if(q.endsWith('due before '+day))return [];
  throw Error(q);
 }};
 const result=queryResourceTaskState(api,path,day,indexed);
 assert.deepEqual(result.tasks.map(t=>t.availability),
  ['ready','ready','future','future','done','ready']);
 assert.deepEqual(result.issues,[]);
});

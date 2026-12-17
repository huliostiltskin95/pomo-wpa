import test from 'node:test';
import assert from 'node:assert/strict';
import {fileTasks} from '../obsidian/task-syntax.js';
import {resourceTaskModel} from '../obsidian/resource-task-model.js';
const pos=(line)=>({start:{line}});
const h=(heading,level,line)=>({heading,level,position:pos(line)});
const l=(line,parent=-1)=>({position:pos(line),parent});
const parse=text=>fileTasks(text,true,{candidate:true});
test('resource scope includes subheadings, excludes unrelated headings and plain tasks',()=>{
 const tasks=parse('# A\n- [ ] One ⌚️30m\n## Sub\n- [ ] Two ⌚️15m\n- [ ] Plain\n# B\n- [ ] Three ⌚️1h');
 const headings=[h('A',1,0),h('Sub',2,2),h('B',1,5)];
 const model=resourceTaskModel(tasks,headings,[],'A');
 assert.equal(model.remainingSeconds,2700);
 assert.deepEqual(model.units.map(n=>n.task.title),['One','Two']);
 assert.equal(resourceTaskModel(tasks,headings,[],'Sub').remainingSeconds,900);
 assert.equal(resourceTaskModel(tasks,headings,[],'missing').issues.length,1);
 assert.equal(resourceTaskModel(tasks,[...headings,h('A',1,8)],[],'A').issues.length,1);
});
test('routine classification does not depend on completed ordinary work',()=>{
 const tasks=parse('- [x] Ordinary ⌚️30m\n- [ ] Routine ⌚️5m!');
 assert.equal(resourceTaskModel(tasks).mode,'ordinary');
 assert.equal(resourceTaskModel(tasks).remainingSeconds,300);
 assert.equal(resourceTaskModel(parse('- [x] One ⌚️5m!\n- [ ] Two ⌚️10m!')).mode,'routine');
 assert.equal(resourceTaskModel(parse('- [ ] Plain')).mode,'ordinary');
 assert.equal(resourceTaskModel(parse('- [ ] Invalid ⌚️bad\n- [ ] Two ⌚️10m!')).mode,'ordinary');
});
test('nested estimates do not double count or revive an estimate when children are done',()=>{
 const tasks=parse('- [ ] Parent ⌚️1h\n  - [ ] Child ⌚️15m\n    - [x] Grandchild ⌚️5m!\n  - [ ] Child 2 ⌚️10m!');
 const model=resourceTaskModel(tasks,[],[l(0),l(1,0),l(2,1),l(3,0)]);
 assert.equal(model.mode,'routine');
 assert.equal(model.remainingSeconds,600);
 assert.deepEqual(model.units.map(n=>n.task.title),['Grandchild','Child 2']);
 assert.equal(model.roots[0].remainingSeconds,600);
 assert.equal(model.roots[0].workUnit,false);
});
test('plain intermediary preserves hierarchy without becoming a TEMPVS task',()=>{
 const tasks=parse('- [ ] Parent ⌚️1h\n  - [ ] Plain\n    - [ ] Child ⌚️5m');
 const model=resourceTaskModel(tasks,[],[l(0),l(1,0),l(2,1)]);
 assert.equal(model.remainingSeconds,300);
 assert.equal(model.roots[0].children[0].task.title,'Child');
});

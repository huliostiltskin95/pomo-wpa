import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHierarchy,proportionalShares,proposeTaskPlan} from '../obsidian/hierarchical-planning.js';
test('hierarchy, overrides, areas, headings and fences',()=>{
 const nodes=parseHierarchy(['---','title: note','---','```TEMPVS','@Studio 2h','```','## A','- [ ] Parent','    - [ ] Reading ⌚30m','    - [ ] Notes ⌚15m @Lavoro','    - [ ] Zettel ⌚15m','- [ ] Override ⌚2h','    - [ ] Child ⌚15m','```md','- [ ] Example ⌚30m','```'].join('\n'),{areas:['Studio','Lavoro']});
 assert.equal(nodes.length,6);assert.equal(nodes[0].estimateSeconds,3600);assert.equal(nodes[1].area,'Studio');assert.equal(nodes[2].area,'Lavoro');assert.equal(nodes[4].estimateSeconds,7200);assert.deepEqual(nodes[1].headingPath,['A']);
});
test('allocation preserves exact seconds, explicit override and remainder',()=>{
 const a=proportionalShares(61,[{key:'a',remaining:2},{key:'b',remaining:1},{key:'c',seconds:10}]);
 assert.deepEqual(a.shares.map(x=>x.share),[34,17,10]);assert.equal(a.residual,0);
 assert.throws(()=>proportionalShares(5,[{key:'a',seconds:6}]));
});
test('packing respects area, priority, dependencies and capacity',()=>{
 const tasks=[{key:'p',children:[1],estimateSeconds:60,area:'Studio'},{key:'a',taskId:'a',done:true},{key:'b',priority:3,depends:['a'],estimateSeconds:15,area:'Studio'},{key:'c',priority:1,estimateSeconds:30,area:'Studio'},{key:'d',priority:5,depends:['missing'],estimateSeconds:30,area:'Studio'}];
 const result=proposeTaskPlan(tasks,[{seconds:30,area:'Studio'},{seconds:30,area:'Studio'}]);
 assert.deepEqual(result.map(r=>r.assignments),[[{key:'b',seconds:15},{key:'c',seconds:15}],[{key:'c',seconds:15}]]);
});

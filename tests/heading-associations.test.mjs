import test from 'node:test';
import assert from 'node:assert/strict';
import {headingTasks,headingRange} from '../obsidian/heading-associations.js';
const md=['---','title: Test','---','# Prima','- [ ] A ⌚️1x3m!','## Figlia','- [ ] B ⌚️1x5m!','~~~md','# Prima','- [ ] Esempio ⌚️1x2m','~~~','# Dopo','- [ ] C ⌚️1x5m'].join('\n');
test('heading contains only its section and nested headings, not code or sibling sections',()=>{
 assert.deepEqual(headingTasks(md,'Prima').map(t=>t.title),['A','B']);
 assert.deepEqual(headingTasks(md,'Figlia').map(t=>t.title),['B']);
 assert.throws(()=>headingRange('# A\n# A','A'),/ambiguo/);
 assert.equal(headingTasks('Titolo\n======\n- [ ] A ⌚️1x1m','Titolo').length,1);
});

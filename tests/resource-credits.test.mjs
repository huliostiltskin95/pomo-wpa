import test from 'node:test';
import assert from 'node:assert/strict';
import {resourceCredits} from '../obsidian/resource-credits.js';
import {fileCredits} from '../obsidian/shared-sessions.js';
import {retrospectiveTotals} from '../obsidian/retrospective.js';
const notes=(...paths)=>paths.map(path=>({path,label:path}));
const resolve=p=>p==='Alias'?'A.md':p.replace(/\.md$/i,'')+'.md';
test('resource scopes divide integer seconds exactly and deduplicate aliases and whole file overlaps',()=>{
 assert.deepEqual(resourceCredits(notes('A','Alias','A#X','B'),1799,resolve),[{path:'A.md',seconds:900},{path:'B.md',seconds:899}]);
 assert.deepEqual(resourceCredits(notes('A#X','Alias#X','A#Y','B'),5,resolve),[{path:'A.md#X',seconds:2},{path:'A.md#Y',seconds:2},{path:'B.md',seconds:1}]);
});
test('empty member metadata cannot suppress ordinary multi-resource credit',()=>{
 const row={completed:true,completedSeconds:1799,minutes:30,registerBlock:'day',area:'Studio',members:[],linkedNotes:notes('A','B')};
 assert.deepEqual(fileCredits(row,1799,resolve),[{path:'A.md',seconds:900},{path:'B.md',seconds:899}]);
 const totals=retrospectiveTotals({history:[row]},()=> 'daily.md',resolve);
 assert.equal(totals.get('A.md').get('Studio'),900);
 assert.equal(totals.get('B.md').get('Studio'),899);
});

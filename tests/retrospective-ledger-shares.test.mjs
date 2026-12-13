import test from 'node:test';
import assert from 'node:assert/strict';
import {creditedWork} from '../obsidian/daily-register.js';
import {updateLedger} from '../obsidian/note-ledger.js';

const links=(...paths)=>paths.map(path=>({path}));
const ledger=(rows,resolve=()=>null)=>{
 const state={sessions:[],history:rows,defaults:{simple:{}}},areas=new Map();
 const totals=creditedWork(state,resolve,id=>id==='daily'?'day.md':undefined,areas,{dailyOnly:true});
 return {totals,areas};
};
const row=(minutes,linkedNotes)=>({sessionId:'s',registerBlock:'daily',area:'Studio',minutes,linkedNotes});

test('one or several notes receive their shares without double credit',()=>{
 for(const n of [1,2,3,4,7]){
  const {totals}=ledger([row(30,links(...Array.from({length:n},(_,i)=>'N'+i)))]);
  assert.equal(totals.size,n);
  assert.equal([...totals.values()].reduce((a,b)=>a+b,0),1800);
  assert(Math.max(...totals.values())-Math.min(...totals.values())<=1);
  if(n===4)assert.equal(totals.get('N0.md'),450);
 }
});
test('aliases, sections and duplicate links resolve to one destination',()=>{
 const {totals,areas}=ledger([row(30,links('A','Alias','A#Section','B','B'))],p=>p==='Alias'||p==='A'?'folder/A.md':null);
 assert.deepEqual(Object.fromEntries(totals),{'B.md':900,'folder/A.md':900});
 assert.equal(areas.get('folder/A.md').get('Studio'),900);
});
test('editing or removing links rebuilds totals without changing the estimate',()=>{
 const first=ledger([row(30,links('A','B'))]).areas.get('A.md');
 const markdown='Testo\n\n```TEMPVS\nT: 0/7h @Studio\n```\n';
 const initial=updateLedger(markdown,first);
 assert.match(initial,/T: 15m\/7h @Studio/);
 const second=ledger([row(30,links('A'))]).areas.get('A.md');
 const updated=updateLedger(initial,second);
 assert.match(updated,/T: 30m\/7h @Studio/);
 assert.equal(updateLedger(updated,second),updated);
 assert.match(updateLedger(updated,new Map()),/T: 0\/7h @Studio/);
 assert.equal(ledger([row(30,[])]).totals.size,0);
});

test('a standalone estimate remains untouched when a derived ledger is added',()=>{
 const markdown='Testo\n\n```TEMPVS\n@Studio 4 -30m\n```\n';
 const areas=ledger([row(30,links('A'))]).areas.get('A.md');
 const updated=updateLedger(markdown,areas);
 assert.ok(updated.startsWith(markdown));
 assert.match(updated,/T: 30m @Studio/);
 assert.equal(updateLedger(updated,areas),updated);
});

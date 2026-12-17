import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeArchive} from '../core/tempo-simple.js';
import {inspectGroupRows,proposeGroupIdentities} from '../obsidian/group-identity.js';

const defaults=normalizeArchive({sessions:[]}).defaults,areas=defaults.simple.areas;
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002',c='00000000-0000-4000-8000-000000000003';
const marker=id=>' <!-- tempvs-group:'+id+' -->';
const inspect=source=>inspectGroupRows(source,areas,defaults);
const propose=(source,options)=>proposeGroupIdentities(source,areas,defaults,options);
const header='@Studio = 8h';
const row='+09:00 2h (30m) [[A|Titolo]]';
test('R011 group identity: exact source projection, genuine parser slots and idempotent replay',()=>{
 const original=header+'\r\n'+row+'  \n\n';
 const result=propose(original,{knownIds:[],newRows:[1],makeId:()=>a});
 assert.equal(result.source,header+'\r\n'+row+'  '+marker(a)+'\n\n');
 assert.equal(inspect(result.source).source,original);
 assert.equal(inspect(result.source).rows[0].slots.length,4);
 assert.deepEqual(inspect(result.source).plan,inspect(original).plan);
 const replay=propose(result.source,{knownIds:[a],makeId:()=>{throw Error('must not allocate');}});
 assert.equal(replay.source,result.source);
 assert.deepEqual(replay.ids,[a]);
 assert.deepEqual(replay.assigned,[]);
});
test('R011 group identity: duration, link, start, row reordering and shrink retain group UUID',()=>{
 const original=header+'\n'+row+marker(a)+'\n+12:00 1h'+marker(b);
 const edited=header+'\n+12:00 1h'+marker(b)+'\n\n+08:30 3h (30m) [[B]]'+marker(a);
 assert.equal(inspect(original).rows[0].slots.length,4);
 const result=propose(edited,{knownIds:[a,b]});
 assert.deepEqual(result.rows.map(r=>[r.id,r.index,r.slots.length]),[[b,1,2],[a,3,6]]);
 assert.equal(result.source,edited);
 const small=header+'\n+08:30 30m [[B]]'+marker(a)+'\n+12:00 1h'+marker(b);
 assert.equal(propose(small,{knownIds:[a,b]}).rows[0].id,a);
});
test('R011 group identity: identical unclocked rows have separate identities and move independently',()=>{
 const same='+ 1h (30m) [[A]]';
 let n=0;
 const source=header+'\n'+same+'\n'+same;
 const result=propose(source,{knownIds:[],newRows:[1,2],makeId:()=>[a,b][n++]});
 assert.equal(inspect(result.source).source,source);
 assert.deepEqual(result.rows.map(r=>r.id),[a,b]);
 const reversed=header+'\n'+same+marker(b)+'\n'+same+marker(a);
 assert.deepEqual(propose(reversed,{knownIds:[a,b]}).rows.map(r=>r.id),[b,a]);
});
test('R011 group identity: copied marker, malformed marker, stripped marker and unknown inventory fail closed',()=>{
 assert.throws(()=>inspect(header+'\n'+row+marker(a)+'\n'+row+marker(a)),/Duplicate group identity/);
 assert.throws(()=>inspect(header+'\n'+row+' <!-- tempvs-group:bad -->'),/Malformed/);
 assert.throws(()=>inspect(header+'\n'+row+marker(a)+marker(b)),/Malformed/);
 assert.throws(()=>propose(header+'\n'+row,{knownIds:[a],newRows:[1],makeId:()=>b}),/Missing known/);
 assert.throws(()=>propose(header+'\n'+row+marker(a),{knownIds:[]}),/Unexpected group/);
 assert.throws(()=>propose(header+'\n'+row,{newRows:[1],makeId:()=>a}),/Invalid group identity inventory/);
 assert.throws(()=>propose(header+'\n'+row+marker(a),{knownIds:[a],reservedIds:[a]}),/collides/);
 assert.throws(()=>propose(header+'\n'+row,{knownIds:[],newRows:[1],reservedIds:[a],makeId:()=>a}),/duplicate generated/);
});
test('R011 group identity: explicit insertion only, no implicit adoption of historical or invalid rows',()=>{
 const source=header+'\n'+row+marker(a)+'\n+12:00 30m done=1799s [[A]]\n+13:00 1h';
 const result=propose(source,{knownIds:[a],newRows:[3],makeId:()=>c});
 assert.deepEqual(result.ids,[a,c]);
 assert.equal(inspect(result.source).source,inspect(source).source);
 assert.throws(()=>propose(source,{knownIds:[a],newRows:[2],makeId:()=>b}),/Cannot assign/);
 assert.throws(()=>inspect(header+marker(a)+'\n'+row),/unsupported row/);
 assert.throws(()=>inspect(header+'\n+12:00 30m done=1799s [[A]]'+marker(a)),/unsupported row/);
 assert.throws(()=>propose(header+'\n+invalid',{knownIds:[],newRows:[1],makeId:()=>b}),/Riga 2/);
});

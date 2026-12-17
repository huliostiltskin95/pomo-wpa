import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,lstat,readdir,mkdir,readFile,open,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createShadowVaultAdapter,createShadowCheckpointIO} from '../obsidian/shadow-vault-adapter.js';
import {shadowDayStore,canonicalShadowJSON} from '../obsidian/shadow-day-store.js';

const h='a'.repeat(64),next='b'.repeat(64),date='2090-10-10',path='.tempvs/'+date+'/r-'+h+'.json';
const digest=s=>createHash('sha256').update(s).digest('hex');
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'tempvs-adapter-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const file=p=>join(root,p);
 const adapter={
  async stat(p){try{const s=await lstat(file(p));return {type:s.isFile()?'file':s.isDirectory()?'folder':'unsupported'};}catch(e){if(e.code==='ENOENT')return null;throw e;}},
  async list(p){const es=await readdir(file(p),{withFileTypes:true});return {files:es.filter(e=>!e.isDirectory()).map(e=>p+'/'+e.name),folders:es.filter(e=>e.isDirectory()).map(e=>p+'/'+e.name)};},
  read:p=>readFile(file(p),'utf8'),mkdir:p=>mkdir(file(p))
 };
 // This is a Node fixture, not evidence that Obsidian mobile exposes these
 // capabilities. Explicit file fsync and directory fsync on the test host.
 const exclusiveCreate=async(p,data)=>{
  const f=await open(file(p),'wx');
  try{await f.writeFile(data,'utf8');await f.sync();}finally{await f.close();}
  const d=await open(file(p.slice(0,p.lastIndexOf('/'))),'r');try{await d.sync();}finally{await d.close();}
 };
 return {adapter,exclusiveCreate,file};
}
test('R011 vault adapter: no implicit write fallback, validated relative paths and immutable creation',async t=>{
 const f=await fixture(t),readonly=createShadowVaultAdapter({adapter:f.adapter});
 assert.deepEqual(await readonly.list('.tempvs'),[]);assert.equal(await readonly.read(path),undefined);
 await assert.rejects(readonly.create(path,'abc'),/read-only/);
 assert.equal(await f.adapter.stat('.tempvs'),null);
 const a=createShadowVaultAdapter(f);
 await assert.rejects(a.create('../'+path,'abc'),/invalid file creation/);
 await assert.rejects(a.list('.tempvs/../'),/invalid directory/);
 await a.create(path,'abc');assert.equal(await a.read(path),'abc');
 assert.deepEqual(await a.list('.tempvs'),[date]);
 await assert.rejects(a.create(path,'different'),/already exists/);
 assert.equal(await a.read(path),'abc');
 await writeFile(f.file('.tempvs/'+date+'/sync-conflict.json'),'conflict');
 assert.ok((await a.list('.tempvs/'+date)).includes('sync-conflict.json'));
});
test('R011 vault adapter: actual day-store round trip and partial publication fail closed',async t=>{
 const f=await fixture(t),a=createShadowVaultAdapter(f),store=shadowDayStore(a,digest,date);
 const revision=await store.stage({expectedHead:null,allowCreate:true,groups:[],detachedFacts:[]});
 assert.equal((await store.inspect({expectedHead:null,allowCreate:true})).pending,revision);
 await store.publish({expectedHead:null,allowCreate:true,revision});
 assert.equal((await store.inspect({expectedHead:revision})).status,'ready');
 const damaged=createShadowVaultAdapter({adapter:f.adapter,exclusiveCreate:async(p,s)=>f.exclusiveCreate(p,s.slice(0,1))});
 const another='.tempvs-global/r-'+h+'.json';
 await assert.rejects(damaged.create(another,'full data'),/written bytes differ/);
 assert.equal(await a.read(another),'f');
 await assert.rejects(a.create(another,'full data'),/already exists/);
});
test('R011 vault adapter: permissions and exclusive creation races do not fall back to ordinary write',async t=>{
 const f=await fixture(t);let writes=0;
 const a=createShadowVaultAdapter({adapter:{...f.adapter,write:async()=>{writes++;}},exclusiveCreate:async()=>{throw Object.assign(Error('permission denied'),{code:'EACCES'});}});
 await assert.rejects(a.create(path,'abc'),/permission denied/);assert.equal(writes,0);
 const racing=createShadowVaultAdapter({adapter:f.adapter,exclusiveCreate:async(p,s)=>{await f.exclusiveCreate(p,'concurrent');await f.exclusiveCreate(p,s);}});
 await assert.rejects(racing.create(path,'abc'),/EEXIST/);
 assert.equal(await racing.read(path),'concurrent');
});
test('R011 checkpoint: exact trusted transitions, no invented initialization, CAS and acknowledgement checked',async()=>{
 let raw=canonicalShadowJSON({head:h,pending:null});
 const io=createShadowCheckpointIO({readLocal:async()=>raw,compareAndSwapLocal:async(expected,replacement)=>{if(raw!==expected)return false;raw=replacement;return true;}});
 assert.deepEqual(await io.readCheckpoint(),{head:h,pending:null});
 await assert.rejects(io.writeCheckpoint({head:next,pending:null}),/invalid checkpoint transition/);
 await io.writeCheckpoint({head:h,pending:next});
 await assert.rejects(io.writeCheckpoint({head:h,pending:'c'.repeat(64)}),/invalid checkpoint transition/);
 await io.writeCheckpoint({head:next,pending:null});
 assert.deepEqual(await io.readCheckpoint(),{head:next,pending:null});
 const stale=createShadowCheckpointIO({readLocal:async()=>raw,compareAndSwapLocal:async()=>false});
 await assert.rejects(stale.writeCheckpoint({head:next,pending:h}),/changed during update/);
 const lost=createShadowCheckpointIO({readLocal:async()=>raw,compareAndSwapLocal:async()=>true});
 await assert.rejects(lost.writeCheckpoint({head:next,pending:h}),/acknowledgement not verified/);
 const readonly=createShadowCheckpointIO({readLocal:async()=>raw});
 await assert.rejects(readonly.writeCheckpoint({head:next,pending:h}),/read-only/);
 raw=undefined;await assert.rejects(io.readCheckpoint(),/checkpoint missing/);
 raw='{}';await assert.rejects(io.readCheckpoint(),/invalid local checkpoint/);
});

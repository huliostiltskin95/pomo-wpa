// R011 candidate adapter for Obsidian DataAdapter. Only injected hosts use it.
// DataAdapter.write/rename are NOT assumed to be exclusive or durable.
// The host must provide verified exclusiveCreate and local checkpoint CAS;
// without those capabilities the candidate deliberately cannot write.
import {canonicalShadowJSON} from './shadow-day-store.js';
import {isCalendarDate} from '../core/tempo-core.js';

const fail=m=>{throw Error('R011 vault adapter: '+m);};
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const roots=new Set(['.tempvs','.tempvs-global','.tempvs-intents']);
function dirOK(p){
 if(typeof p!=='string')return false;
 if(roots.has(p))return true;
 const m=/^\.tempvs\/(\d{4}-\d{2}-\d{2})$/.exec(p);
 return Boolean(m&&isCalendarDate(m[1]));
}
function fileOK(p){
 if(typeof p!=='string')return false;
 const slash=p.lastIndexOf('/'),dir=p.slice(0,slash),name=p.slice(slash+1);
 if(!dirOK(dir)||dir==='.tempvs')return false;
 return dir==='.tempvs-intents'?/^[a-f0-9]{64}\.json$/.test(name):/^[rc]-[a-f0-9]{64}\.json$/.test(name);
}
// Expose direct names only, never normalize away invalid entries. The
// underlying inventory protocol must see unexpected sync/conflict files.
export function createShadowVaultAdapter({adapter,exclusiveCreate}){
 if(!adapter||!['stat','list','read'].every(k=>typeof adapter[k]==='function'))fail('DataAdapter capability unavailable');
 async function stat(path){
  const s=await adapter.stat(path);
  if(s===null||s===undefined)return null;
  if(s.type!=='file'&&s.type!=='folder')fail('unknown file type: '+path);
  return s;
 }
 async function list(dir){
  if(!dirOK(dir))fail('invalid directory');
  const before=await stat(dir);
  if(!before)return [];
  if(before.type!=='folder')fail('expected directory: '+dir);
  const items=await adapter.list(dir);
  if(!Array.isArray(items?.files)||!Array.isArray(items?.folders))fail('invalid directory listing');
  const prefix=dir+'/',names=[...items.files,...items.folders].map(path=>{
   if(typeof path!=='string'||!path.startsWith(prefix)||!path.slice(prefix.length)||/[\\/]/.test(path.slice(prefix.length)))fail('non-direct entry: '+path);
   return path.slice(prefix.length);
  });
  if(new Set(names).size!==names.length)fail('duplicate directory entry');
  if((await stat(dir))?.type!=='folder')fail('directory changed during listing');
  return names;
 }
 async function read(path){
  if(!fileOK(path))fail('invalid file path');
  const before=await stat(path);
  if(!before)return undefined;
  if(before.type!=='file')fail('expected file: '+path);
  const data=await adapter.read(path);
  if(typeof data!=='string'||(await stat(path))?.type!=='file')fail('file changed during read: '+path);
  return data;
 }
 async function ensureDir(dir){
  if(!dirOK(dir))fail('invalid directory');
  const before=await stat(dir);
  if(before){if(before.type!=='folder')fail('expected directory: '+dir);return;}
  const slash=dir.lastIndexOf('/');
  if(slash>=0)await ensureDir(dir.slice(0,slash));
  try{await adapter.mkdir(dir);}
  catch(e){if((await stat(dir))?.type!=='folder')throw e;}
  if((await stat(dir))?.type!=='folder')fail('directory creation failed: '+dir);
 }
 async function create(path,data){
  if(!fileOK(path)||typeof data!=='string')fail('invalid file creation');
  if(typeof exclusiveCreate!=='function'||typeof adapter.mkdir!=='function')fail('exclusive durable creation unavailable; read-only');
  if(await stat(path))fail('immutable file already exists: '+path);
  await ensureDir(path.slice(0,path.lastIndexOf('/')));
  // Contract: fail if destination exists, never overwrite, do not acknowledge
  // before durable publication. A platform lacking it must stay read-only.
  await exclusiveCreate(path,data);
  if(await read(path)!==data)fail('written bytes differ: '+path);
 }
 return {list,read,create};
}
function decodeCheckpoint(raw){
 if(typeof raw!=='string')fail('trusted local checkpoint missing');
 let c;try{c=JSON.parse(raw);}catch{fail('invalid local checkpoint');}
 if(!c||Object.keys(c).length!==2||!hash(c.head)||!(c.pending===null||hash(c.pending))||c.pending===c.head||canonicalShadowJSON(c)!==raw)fail('invalid local checkpoint');
 return c;
}
// The local checkpoint is separate from the synchronized archive, not inferred
// from the newest file. Atomic CAS is a host capability, not DataAdapter.write.
export function createShadowCheckpointIO({readLocal,compareAndSwapLocal}){
 if(typeof readLocal!=='function')fail('trusted checkpoint reader unavailable');
 async function readCheckpoint(){return decodeCheckpoint(await readLocal());}
 async function writeCheckpoint(next){
  if(typeof compareAndSwapLocal!=='function')fail('local checkpoint CAS unavailable; read-only');
  const raw=await readLocal(),old=decodeCheckpoint(raw),nextRaw=canonicalShadowJSON(next),c=decodeCheckpoint(nextRaw);
  const staging=old.pending===null&&c.head===old.head&&c.pending!==null;
  const finishing=old.pending!==null&&c.head===old.pending&&c.pending===null;
  if(!staging&&!finishing)fail('invalid checkpoint transition');
  if(await compareAndSwapLocal(raw,nextRaw)!==true)fail('checkpoint changed during update');
  if(await readLocal()!==nextRaw)fail('checkpoint acknowledgement not verified');
 }
 return {readCheckpoint,writeCheckpoint};
}

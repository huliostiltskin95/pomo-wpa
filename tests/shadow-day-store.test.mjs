import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,readFile,readdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {shadowDayStore} from '../obsidian/shadow-day-store.js';

const date='2090-10-10',groupId='11111111-1111-4111-8111-111111111111',dir='.tempvs/'+date;
const digest=s=>createHash('sha256').update(s).digest('hex');
const r=h=>dir+'/r-'+h+'.json', c=h=>dir+'/c-'+h+'.json';
function memory(){
 const files=new Map();
 return {files,async list(d){return [...files.keys()].filter(k=>k.startsWith(d+'/')).map(k=>k.slice(d.length+1));},
  async read(p){return files.get(p);},
  async create(p,s){if(files.has(p))throw Error('EEXIST');files.set(p,s);}};
}
function payload(){
 const slot={areaId:'Studio',minutes:30,planned:true,linkedNotes:[{path:'A',alias:'Titolo'}]};
 const record={sessionId:'one',areaId:'Studio',minutes:30,completed:true,planned:false,completedSeconds:1799,linkedNotes:[{path:'A',alias:'Titolo'}],actualWorkSeconds:1200};
 const session={id:'one',areaId:'Studio',actualSeconds:1200,noteWork:{estimate:1200},actualSource:'timer',observedCycles:[{work:1200}]};
 return {groups:[{id:groupId,entries:[{id:'one',groupId,slot,record,session}]}],detachedFacts:[]};
}
const open=adapter=>shadowDayStore(adapter,digest,date);
const initial={expectedHead:null,allowCreate:true};
async function commit(store,expectedHead,p=payload()){
 const allowCreate=expectedHead===null;
 const revision=await store.stage({expectedHead,allowCreate,...p});
 const state=await store.publish({expectedHead,allowCreate,revision});
 return {revision,state};
}
const rejects=(promise,code)=>assert.rejects(promise,e=>e.code===code);

test('R011 disk prototype: explicit initialization and exact round trip on real temporary files',async t=>{
 const root=await mkdtemp(join(tmpdir(),'tempvs-shadow-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const adapter={
  async list(d){try{return await readdir(join(root,d));}catch(e){if(e.code==='ENOENT')return [];throw e;}},
  async read(p){try{return await readFile(join(root,p),'utf8');}catch(e){if(e.code==='ENOENT')return undefined;throw e;}},
  async create(p,s){await mkdir(join(root,dir),{recursive:true});await writeFile(join(root,p),s,{flag:'wx'});}
 };
 const store=open(adapter);
 await rejects(store.inspect({expectedHead:null}),'missing');
 assert.equal((await store.inspect(initial)).status,'new');
 const p=payload(),{revision,state}=await commit(store,null,p);
 assert.equal(state.status,'ready');
 const reopened=await open(adapter).inspect({expectedHead:revision});
 assert.deepEqual(reopened.body,{schema:1,date,parent:null,...p});
 assert.equal(reopened.body.groups[0].entries[0].record.completedSeconds,1799);
 assert.equal(reopened.body.groups[0].entries[0].session.actualSeconds,1200);
 assert.equal((await adapter.list(dir)).length,2);
});
test('R011 disk prototype: pending revision cannot replace last committed head; explicit replay is idempotent',async()=>{
 const a=memory(),store=open(a),{revision:first}=await commit(store,null);
 const p=payload();p.groups[0].entries.push({id:'two',groupId,slot:{areaId:'Studio',minutes:30,planned:true},record:null,session:null});
 const second=await store.stage({expectedHead:first,...p});
 const pending=await open(a).inspect({expectedHead:first});
 assert.equal(pending.status,'pending');assert.equal(pending.pending,second);
 assert.deepEqual(pending.body.groups,payload().groups);
 assert.equal(await store.stage({expectedHead:first,...p}),second);
 const done=await open(a).publish({expectedHead:first,revision:second});
 assert.equal(done.head,second);assert.equal(done.body.groups[0].entries[1].record,null);
 const replay=await store.publish({expectedHead:first,revision:second});
 assert.deepEqual(replay,done);assert.equal(a.files.size,4);
 await rejects(store.inspect({expectedHead:first}),'conflict');
});
test('R011 disk prototype: loss and out-of-order delivery never initialize a known archive',async()=>{
 const a=memory(),store=open(a),{revision:first}=await commit(store,null);
 const {revision:second}=await commit(store,first);
 const b=memory();b.files.set(c(second),a.files.get(c(second)));
 await rejects(open(b).inspect({expectedHead:first}),'missing');
 b.files.set(r(second),a.files.get(r(second)));
 await rejects(open(b).inspect({expectedHead:first}),'missing');
 b.files.set(r(first),a.files.get(r(first)));b.files.set(c(first),a.files.get(c(first)));
 assert.equal((await open(b).inspect({expectedHead:second})).head,second);
 await rejects(open(memory()).inspect({expectedHead:first,allowCreate:true}),'missing');
});
test('R011 disk prototype: corrupt data, unsupported schema and sync conflict file fail closed',async()=>{
 const a=memory(),store=open(a),{revision:first}=await commit(store,null);
 const original=a.files.get(r(first));
 a.files.set(r(first),original+' ');
 await rejects(store.inspect({expectedHead:first}),'corrupt');
 a.files.set(r(first),original);
 a.files.set(dir+'/day.sync-conflict-20261217.json','{}');
 await rejects(store.inspect({expectedHead:first}),'conflict');
 a.files.delete(dir+'/day.sync-conflict-20261217.json');
 const newer=original.replace('"schema":1','"schema":2'),h=digest(newer);
 a.files.set(r(h),newer);
 await rejects(store.inspect({expectedHead:first}),'unsupported');
});
test('R011 disk prototype: completed facts cannot disappear or change; duplicate and non-JSON data rejected',async()=>{
 const a=memory(),store=open(a),{revision:first}=await commit(store,null),before=[...a.files];
 const p=payload();p.groups[0].entries[0].record.completedSeconds--;
 await rejects(store.stage({expectedHead:first,...p}),'conflict');
 await rejects(store.stage({expectedHead:first,groups:[],detachedFacts:[]}),'conflict');
 const duplicate=payload();const {record,session}=duplicate.groups[0].entries[0];duplicate.detachedFacts.push({record,session});
 await rejects(store.stage({expectedHead:first,...duplicate}),'invalid');
 const bad=payload();bad.groups[0].entries[0].session.extra=undefined;
 await rejects(store.stage({expectedHead:first,...bad}),'invalid');
 assert.deepEqual([...a.files],before);
});
test('R011 disk prototype: I/O failure before marker and lost acknowledgement after marker recover exactly',async()=>{
 const a=memory(),store=open(a),{revision:first}=await commit(store,null);
 const p=payload();p.groups[0].entries.push({id:'two',groupId,slot:{areaId:'Studio',minutes:30,planned:true},record:null,session:null});
 const second=await store.stage({expectedHead:first,...p});
 const create=a.create;
 a.create=async()=>{throw Error('simulated I/O');};
 await assert.rejects(store.publish({expectedHead:first,revision:second}),/simulated I\/O/);
 assert.equal((await store.inspect({expectedHead:first})).pending,second);
 a.create=async(p,s)=>{await create(p,s);throw Error('lost acknowledgement');};
 await assert.rejects(store.publish({expectedHead:first,revision:second}),/lost acknowledgement/);
 a.create=create;
 assert.equal((await open(a).publish({expectedHead:first,revision:second})).head,second);
 assert.equal(a.files.size,4);
});
test('R011 disk prototype: two offline branches are detected rather than overwritten',async()=>{
 const a=memory(),{revision:first}=await commit(open(a),null);
 const b=memory();for(const [k,v] of a.files)b.files.set(k,v);
 const left=payload(),right=payload();
 left.groups[0].entries.push({id:'left',groupId,slot:{areaId:'Studio',minutes:30,planned:true},record:null,session:null});
 right.groups[0].entries.push({id:'right',groupId,slot:{areaId:'Studio',minutes:30,planned:true},record:null,session:null});
 const l=await commit(open(a),first,left),rr=await commit(open(b),first,right);
 for(const [k,v] of b.files)a.files.set(k,v);
 await rejects(open(a).inspect({expectedHead:l.revision}),'conflict');
 assert.notEqual(l.revision,rr.revision);assert.equal(a.files.size,6);
});

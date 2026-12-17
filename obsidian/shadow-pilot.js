// Opt-in BRAT experiment. Never migrate automatically. Single writer/device;
// no claim of cross-device atomicity or durable fsync on mobile.
// A failed vault.create or storage acknowledgement blocks further writes.
import {createShadowVaultAdapter,createShadowCheckpointIO} from './shadow-vault-adapter.js';
import {shadowDayStore,canonicalShadowJSON} from './shadow-day-store.js';
import {shadowGlobalStore} from './shadow-global-store.js';
import {createShadowRuntime,projectShadowDay,hasShadowGroups} from './shadow-runtime.js';
import {inspectGroupRows,proposeGroupIdentities} from './group-identity.js';
import {blockIdentity,findDailyBlocks,replaceDailyBlock} from './daily-plan.js';
import {sessionBounds} from '../core/tempo-core.js';
import {proposeShadowRowEdit} from './shadow-row-edit.js';

const key='tempo-pomodoro:r011-pilot-v1';
const fail=m=>{throw Error('TEMPVS beta R011: '+m);};
const json=x=>JSON.parse(JSON.stringify(x));
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
async function digest(s){
 if(!globalThis.crypto?.subtle)fail('SHA-256 non disponibile su questo dispositivo');
 return [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function storage(app){
 if(typeof app.loadLocalStorage!=='function'||typeof app.saveLocalStorage!=='function')fail('checkpoint locale non disponibile');
 const read=()=>app.loadLocalStorage(key)??null;
 const write=(value)=>{app.saveLocalStorage(key,value);if(JSON.stringify(read())!==JSON.stringify(value))fail('checkpoint non confermato');};
 return {read,write};
}
function host(plugin,binding){
 const {app}=plugin,vault=app.vault,local=storage(app);
 if(typeof vault.create!=='function')fail('creazione file Vault non disponibile');
 const adapter=createShadowVaultAdapter({adapter:vault.adapter,exclusiveCreate:async(path,data)=>{
  // Vault.create must reject an existing destination; do not fall back to
  // DataAdapter.write. The candidate adapter checks stat and reads bytes back.
  await vault.create(path,data);
 }});
 let bootstrapSource=null;
 const readSource=async date=>{
  if(date!==binding.date)fail('giornata fuori dal collaudo');
  if(bootstrapSource!==null)return bootstrapSource;
  const context=await plugin.daily.context(binding.path);
  if(!context||context.kind||context.date!==date||blockIdentity(context.block.source)!==binding.blockId)fail('daily del collaudo non disponibile');
  return context.block.source;
 };
 const store=shadowGlobalStore({adapter,digest,readSource,defaults:plugin.state.defaults});
 const checkpoint=createShadowCheckpointIO({
  readLocal:async()=>{const c=local.read();return c&&c.path===binding.path&&c.date===binding.date&&c.blockId===binding.blockId?c.checkpoint:null;},
  compareAndSwapLocal:async(expected,replacement)=>{
   const c=local.read();
   if(!c||c.path!==binding.path||c.date!==binding.date||c.blockId!==binding.blockId||c.checkpoint!==expected)return false;
   local.write({...c,checkpoint:replacement});return true;
  }
 });
 return {adapter,store,runtime:createShadowRuntime({store,...checkpoint}),setBootstrap:s=>{bootstrapSource=s;},local};
}
export function restoreShadowPilot(plugin){
 // Ordinary startup does not need storage capability unless already opted in.
 const binding=plugin.app.loadLocalStorage?.(key);
 if(!binding)return null;
 if(typeof binding.path!=='string'||typeof binding.date!=='string'||typeof binding.blockId!=='string'||typeof binding.checkpoint!=='string')fail('configurazione locale non valida');
 return host(plugin,binding).runtime;
}
async function backupDaily(vault,context){
 const dir='.tempvs-pilot-backup',path=dir+'/'+context.date+'-'+await digest(context.markdown)+'.txt';
 if(!await vault.adapter.stat(dir))await vault.adapter.mkdir(dir);
 const existing=await vault.adapter.stat(path);
 if(!existing)await vault.create(path,context.markdown);
 if(await vault.adapter.read(path)!==context.markdown)fail('backup non verificato');
 return path;
}
export async function activateShadowPilot(plugin,file,{now=new Date()}={}){
 if(!file?.path)fail('apri una daily note');
 const local=storage(plugin.app);
 if(local.read())fail('un collaudo è già associato a questo dispositivo');
 await plugin.daily.ready;
 await plugin.daily.syncFile(file.path,{force:true});
 return plugin.daily.queue(async()=>{
  const context=await plugin.daily.context(file.path),state=plugin.state;
  if(!context||context.kind||context.block.parts||hasShadowGroups(context.block.source))fail('serve una daily canonica con un solo blocco');
  const blockId=plugin.daily.bindingId(file.path),binding=plugin.daily.bindings[blockId];
  if(!blockId||binding?.source!==context.block.source||binding.date!==context.date)fail('daily non sincronizzata');
  const defaults=state.defaults,source=context.block.source,parsed=inspectGroupRows(source,defaults.simple.areas,defaults);
  if(!parsed.rows.length||parsed.plan.slots.length!==parsed.rows.reduce((n,r)=>n+r.slots.length,0))fail('giornata mista: scegli una daily con sole sessioni pianificate canoniche');
  const records=state.history.filter(r=>r.registerBlock===blockId),timers=state.sessions.filter(s=>s.noteBlockId===blockId);
  if(records.length!==parsed.plan.slots.length||records.some(r=>!r.planned||r.completed||r.measured||r.conflict)||timers.some(s=>s.completed||s.finished||s.paused||s.actualSeconds>0||+sessionBounds(s).start<=+now))fail('prima attivazione consentita solo su sessioni future non avviate');
  const proposal=proposeGroupIdentities(source,defaults.simple.areas,defaults,{knownIds:[],newRows:parsed.rows.map(r=>r.index)});
  const physicalId=blockIdentity(source);
  if(physicalId&&physicalId!==blockId)fail('identità blocco divergente');
  const prefix=physicalId?'':'<!-- tempvs-block:'+blockId+' -->'+(source.includes('\r\n')?'\r\n':'\n');
  const marked=prefix+proposal.source,checked=inspectGroupRows(marked,defaults.simple.areas,defaults);
  const groups=json(checked.rows.map(row=>{
   const original=records.filter(r=>r.sourceRow===row.index-(prefix?1:0)).sort((a,b)=>a.slotIndex-b.slotIndex);
   if(original.length!==row.slots.length)fail('record della riga non corrispondenti');
   return {id:row.id,entries:row.slots.map((slot,i)=>{
    const record=original[i],session=timers.find(s=>s.id===record.sessionId)??null;
    if(record.minutes!==slot.minutes||record.areaId!==slot.areaId||Boolean(slot.start)!==Boolean(session)||record.start!==slot.start)fail('slot non corrispondente al timer');
    return {id:record.sessionId,groupId:row.id,slot,record:{...record,sourceRow:row.index},session};
   })};
  }));
  const body={schema:1,date:context.date,parent:null,groups,detachedFacts:[]};
  projectShadowDay({day:{date:context.date,body},source:marked,blockId,state});
  const config={path:file.path,date:context.date,blockId},h=host(plugin,config),vault=plugin.app.vault;
  for(const dir of ['.tempvs','.tempvs-global','.tempvs-intents'])if((await h.adapter.list(dir)).length)fail('archivio già presente: nessuna sovrascrittura');
  const backupPath=await backupDaily(vault,context);
  // Stage before marking the live note. A failure before vault.process
  // leaves the original daily intact and the partial archive visible.
  h.setBootstrap(marked);
  const ds=shadowDayStore(h.adapter,digest,context.date);
  const head=await ds.stage({expectedHead:null,allowCreate:true,groups,detachedFacts:[]});
  await ds.publish({expectedHead:null,allowCreate:true,revision:head});
  const own=new Set(records.map(r=>r.sessionId));
  const reservedIds=[...new Set([...state.history.map(r=>r.sessionId),...state.sessions.map(s=>s.id),...(state.syncDeleted?.history||[]),...(state.syncDeleted?.sessions||[])].filter(id=>!own.has(id)))];
  const root=await h.store.bootstrap({heads:[{date:context.date,head}],retiredIds:[],reservedIds});
  local.write({...config,checkpoint:canonicalShadowJSON({head:root.head,pending:null}),backupPath});
  await vault.process(file,current=>{
   if(current!==context.markdown)fail('daily modificata durante la preparazione; nessuna modifica applicata');
   for(const leaf of plugin.app.workspace.getLeavesOfType?.('markdown')||[]){
    if(leaf.view?.file?.path===file.path&&leaf.view.editor&&leaf.view.editor.getValue()!==current)fail('salva la nota prima di attivare');
   }
   if(plugin.state!==state||timers.some(s=>s.actualSeconds>0||s.finished||s.paused||+sessionBounds(s).start<=Date.now()))fail('timer cambiato durante la preparazione');
   const blocks=findDailyBlocks(current);
   if(blocks.length!==1||blocks[0].source!==source)fail('blocco modificato');
   return replaceDailyBlock(current,blocks[0],marked);
  });
  h.setBootstrap(null);
  plugin.daily.shadowRuntime=h.runtime;
  const fresh=await plugin.daily.context(file.path);
  await plugin.daily.applyShadowDay(fresh,blockId,await h.runtime.readDay(context.date));
  return {backupPath,head:root.head,date:context.date};
 });
}
export function shadowPilotStatus(plugin){
 const b=plugin.app.loadLocalStorage?.(key);
 if(!b)return null;
 const c=JSON.parse(b.checkpoint);
 if(!hash(c.head))fail('checkpoint non valido');
 return {...b,...c};
}

async function pilotContext(plugin){
 const b=shadowPilotStatus(plugin);
 if(!b||!plugin.daily.shadowRuntime)fail('attiva prima l’archivio della giornata');
 await plugin.daily.ready;
 const context=await plugin.daily.context(b.path);
 if(!context||context.kind||context.date!==b.date||blockIdentity(context.block.source)!==b.blockId)fail('daily del collaudo non disponibile');
 return {b,context,day:await plugin.daily.shadowRuntime.readDay(b.date)};
}
export async function shadowPilotRows(plugin){
 const {context}=await pilotContext(plugin);
 const rows=inspectGroupRows(context.block.source,plugin.state.defaults.simple.areas,plugin.state.defaults).rows.filter(r=>r.id);
 return {source:context.block.source,rows:rows.map(r=>({id:r.id,raw:r.raw}))};
}
export async function previewShadowPilotRow(plugin,{source,groupId,replacement}){
 const {b,context,day}=await pilotContext(plugin);
 return proposeShadowRowEdit({source:context.block.source,expectedSource:source,groupId,replacement,day,state:plugin.state,blockId:b.blockId,now:new Date()});
}
export async function applyShadowPilotRow(plugin,args){
 const result=await plugin.daily.queue(async()=>{
  const {b,context,day}=await pilotContext(plugin),state=plugin.state;
  const p=proposeShadowRowEdit({source:context.block.source,expectedSource:args.source,groupId:args.groupId,replacement:args.replacement,day,state,blockId:b.blockId,now:new Date()});
  const old=inspectGroupRows(context.block.source,state.defaults.simple.areas,state.defaults).rows.find(r=>r.id===args.groupId);
  const next=inspectGroupRows(p.source,state.defaults.simple.areas,state.defaults).rows.find(r=>r.id===args.groupId);
  const keys=slots=>canonicalShadowJSON(json(slots.map(s=>Object.fromEntries(Object.entries(s).filter(([k])=>k!=='sourceRow')))));
  if(p.removed||!p.created||next.slots.length<=old.slots.length||keys(old.slots)!==keys(next.slots.slice(0,old.slots.length)))fail('beta: sono ammesse soltanto estensioni della durata senza modificare i cicli precedenti');
  const vault=plugin.app.vault,backupPath=await backupDaily(vault,context);
  await vault.process(context.file,current=>{
   if(current!==context.markdown||plugin.state!==state)fail('daily o stato cambiato durante il salvataggio');
   for(const leaf of plugin.app.workspace.getLeavesOfType?.('markdown')||[]){
    if(leaf.view?.file?.path===b.path&&leaf.view.editor&&leaf.view.editor.getValue()!==current)fail('salva la nota prima di applicare');
   }
   const blocks=findDailyBlocks(current);
   if(blocks.length!==1||blocks[0].source!==args.source)fail('blocco modificato');
   return replaceDailyBlock(current,blocks[0],p.source);
  });
  return {path:b.path,backupPath};
 });
 // Never restore Markdown blindly if an intent might already exist.
 // On failure preserve the edited source, backup and explicit recovery.
 await plugin.daily.syncFile(result.path,{force:true});
 return result;
}

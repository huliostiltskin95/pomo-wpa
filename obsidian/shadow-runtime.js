// R011 runtime integration boundary. No vault adapter, activation setting,
// bootstrap, migration or Markdown writes. Injected only by an experimental host.
import {inspectGroupRows} from './group-identity.js';
import {sameShadowRecord,sameShadowTimer} from './shadow-completion.js';
import {normalizeArchive} from '../core/tempo-simple.js';
import {sessionsOverlap} from '../core/tempo-core.js';

const fail=m=>{throw Error('TEMPVS R011: '+m);};
export const hasShadowGroups=source=>typeof source==='string'&&/<!--\s*tempvs-group\b/i.test(source);
const clone=x=>structuredClone(x);
const stable=x=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const slotKey=x=>stable(Object.fromEntries(Object.entries(x).filter(([k])=>k!=='sourceRow')));
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function guardLegacyShadowWrite(...sources){
 if(sources.some(hasShadowGroups))fail('riga aggregata protetta; writer storico non autorizzato');
}
// Project one verified archive day through the actual daily parser. The first
// integration intentionally supports fully marked, fully materialized days;
// mixed registers, detached facts and group onboarding remain separate gates.
export function projectShadowDay({day,source,blockId,state}){
 if(!day||day.body?.schema!==1||day.body.date!==day.date||!hasShadowGroups(source))fail('giornata archivio non valida');
 const parsed=inspectGroupRows(source,state.defaults.simple.areas,state.defaults);
 const rows=parsed.rows.filter(r=>r.id),groups=day.body.groups;
 if(day.body.detachedFacts.length||rows.length!==groups.length||parsed.plan.slots.length!==rows.reduce((n,r)=>n+r.slots.length,0))fail('registro misto o consuntivi scollegati non ancora supportati');
 const records=[],sessions=[],ids=new Set();
 for(const row of rows){
  const g=groups.find(g=>g.id===row.id);
  if(!g||g.entries.length!==row.slots.length)fail('pianificazione non riconciliata');
  for(const [i,slot] of row.slots.entries()){
   const e=g.entries[i],r=e.record,s=e.session;
   if(e.groupId!==row.id||slotKey(slot)!==slotKey(e.slot)||!r||r.registerBlock!==blockId||r.registerDay!==day.date||r.sessionId!==e.id||ids.has(e.id)||Boolean(slot.start)!==Boolean(s))fail('identità o slot non materializzato');
   ids.add(e.id);
   const old=state.history.find(x=>x.sessionId===e.id),live=state.sessions.find(x=>x.id===e.id);
   if(old&&old.registerBlock!==blockId||live&&live.noteBlockId!==blockId)fail('collisione con sessione esterna');
   if(!old&&!live&&((state.syncDeleted?.history||[]).includes(e.id)||(state.syncDeleted?.sessions||[]).includes(e.id)))fail('identità locale già dismessa');
   if(old&&!r.completed&&!sameShadowRecord(old,r))fail('record locale divergente');
   if(old?.completed&&(!r.completed||!sameShadowRecord(old,r)))fail('consuntivo locale divergente');
   let timer=s;
   if(live&&s){
    if(r.completed){
     if(live.completed&&!sameShadowTimer(live,s))fail('timer concluso divergente');
     if((live.actualSeconds??0)>(s.actualSeconds??0))fail('osservazioni locali più recenti del consuntivo');
    }else{
     if(!sameShadowTimer(live,s)||(live.actualSeconds??0)<(s.actualSeconds??0)||s.finished&&!live.finished)fail('timer locale divergente');
     timer=live; // never reset still-active measured state on a daily rescan
    }
   }
   records.push({...clone(r),sourceRow:row.index,slotIndex:records.length});
   if(timer)sessions.push(clone(timer));
  }
 }
 if(state.history.some(r=>r.registerBlock===blockId&&!ids.has(r.sessionId))||state.sessions.some(s=>s.noteBlockId===blockId&&!ids.has(s.id)))fail('sessioni locali non riconciliate');
 // New timers may also collide with ordinary local sessions outside the
 // shadow inventory. Do not silently adopt or displace those sessions.
 for(const s of sessions){
  if(state.sessions.some(old=>old.id===s.id))continue;
  if(state.sessions.some(old=>old.noteBlockId!==blockId&&!old.dailyRetired&&!old.manualSuperseded&&sessionsOverlap(s,old))||
   sessions.some(other=>other.id!==s.id&&sessionsOverlap(s,other)))fail('nuova sessione sovrapposta al piano locale');
 }
 const next=normalizeArchive({...state,history:[...state.history.filter(r=>r.registerBlock!==blockId),...records],sessions:[...state.sessions.filter(s=>s.noteBlockId!==blockId),...sessions]});
 return {state:next,records,sessions,budgets:parsed.plan.budgets,warnings:parsed.plan.warnings||[]};
}
// Checkpoint storage is provided by the test/experimental host. It must keep
// the trusted head and pending intent together; no default vault implementation.
export function createShadowRuntime({store,readCheckpoint,writeCheckpoint}){
 async function checkpoint(){
  const c=await readCheckpoint();
  if(!c||!hash(c.head)||!(c.pending===null||hash(c.pending)))fail('checkpoint globale non verificato');
  return c;
 }
 async function dayAt(head,date){
  const snapshot=await store.read(head),day=snapshot.days.find(d=>d.date===date);
  if(!day)fail('giornata non presente nell’archivio verificato');
  return day;
 }
 async function readDay(date){
  const c=await checkpoint();
  if(c.pending)fail('transazione pendente: recupero esplicito richiesto');
  return dayAt(c.head,date);
 }
 async function complete({date,source,blockId,state,sessionId,seconds,now=new Date()}){
  const c=await checkpoint();
  if(c.pending)fail('transazione pendente: recupero esplicito richiesto');
  const day=await dayAt(c.head,date);
  projectShadowDay({day,source,blockId,state});
  const group=day.body.groups.find(g=>g.entries.some(e=>e.id===sessionId));
  if(!group)fail('sessione senza gruppo verificato');
  const record=state.history.find(r=>r.sessionId===sessionId),session=state.sessions.find(s=>s.id===sessionId);
  if(!record||!session)fail('sessione locale non disponibile');
  const p=await store.prepare({expectedHead:c.head,now,completion:{date,groupId:group.id,sessionId,seconds,live:{record:clone(record),session:clone(session)}}});
  if(p.already)return dayAt(c.head,date);
  await writeCheckpoint({head:c.head,pending:p.revision});
  const result=await store.resume(p.revision);
  await writeCheckpoint({head:result.head,pending:null});
  return dayAt(result.head,date);
 }
 // First integrated source reconciliation: an explicitly edited row may
 // only append new slots while retaining every existing slot and identity.
 // Reductions, moves and mixed legacy registers remain separate gates.
 async function reconcileExtension({date,previousSource,source,blockId,state,makeId,now=new Date()}){
  const c=await checkpoint();
  if(c.pending)fail('transazione pendente: recupero esplicito richiesto');
  const day=await dayAt(c.head,date);
  try{projectShadowDay({day,source,blockId,state});return day;}catch{}
  projectShadowDay({day,source:previousSource,blockId,state});
  const before=inspectGroupRows(previousSource,state.defaults.simple.areas,state.defaults);
  const after=inspectGroupRows(source,state.defaults.simple.areas,state.defaults);
  const a=previousSource.split(/(\r?\n)/),b=source.split(/(\r?\n)/);
  if(a.length!==b.length)fail('modifica di gruppo non supportata');
  const changed=a.flatMap((line,i)=>line===b[i]?[]:[i]);
  if(changed.length!==1||changed[0]%2!==0)fail('modifica di gruppo non supportata');
  const row=before.rows.find(r=>r.id&&r.index===changed[0]/2),target=after.rows.find(r=>r.id===row?.id&&r.index===row?.index);
  if(!row||!target||target.slots.length<=row.slots.length||row.slots.some((slot,i)=>slotKey(slot)!==slotKey(target.slots[i])))fail('modifica non append-only: sessioni precedenti protette');
  const p=await store.prepare({expectedHead:c.head,now,makeId,materializeNew:true,extension:{date,groupId:row.id,source},
   validateProjection:day=>projectShadowDay({day,source,blockId,state})});
  if(p.already)return dayAt(c.head,date);
  await writeCheckpoint({head:c.head,pending:p.revision});
  const result=await store.resume(p.revision);
  await writeCheckpoint({head:result.head,pending:null});
  return dayAt(result.head,date);
 }
 // A missing local pending field is not evidence that no intent exists.
 // Inspect the trusted direct successor; an orphan needs explicit revision
 // confirmation, rather than automatically adopting another device's work.
 async function inspectRecovery(){
  const c=await checkpoint(),candidate=await store.recoveryCandidate(c.head);
  if(c.pending&&candidate?.revision!==c.pending)fail('intento del checkpoint divergente o non sincronizzato');
  return candidate?{...candidate,orphan:!c.pending}:null;
 }
 async function recover(revision){
  const c=await checkpoint(),candidate=await store.recoveryCandidate(c.head);
  if(!candidate)fail('nessuna transazione da recuperare');
  if(c.pending&&candidate.revision!==c.pending)fail('intento del checkpoint divergente');
  if(revision!==undefined&&revision!==candidate.revision)fail('identità del recupero divergente');
  if(!c.pending){
   if(revision!==candidate.revision)fail('intento orfano: conferma esplicita della revisione richiesta');
   await writeCheckpoint({head:c.head,pending:revision});
  }
  const result=await store.resume(candidate.revision);
  await writeCheckpoint({head:result.head,pending:null});
  return result.head;
 }
 return {readDay,complete,reconcileExtension,inspectRecovery,recover};
}

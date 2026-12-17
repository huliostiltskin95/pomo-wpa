// R011 global shadow preflight. No writes, no automatic merge, no timer imports.
import {shadowDayStore} from './shadow-day-store.js';
import {reconcileGroup} from './group-reconciliation.js';
import {dateTime,localDateString,isCalendarDate,sessionBounds} from '../core/tempo-core.js';

const fail=m=>{throw Error('R011 global: '+m);};
const id=x=>typeof x==='string'&&x.length>0;
const dateOK=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&isCalendarDate(x);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const clone=x=>structuredClone(x);
function unique(xs,label,check=id){
 if(!Array.isArray(xs)||xs.some(x=>!check(x))||new Set(xs).size!==xs.length)fail('invalid '+label+' inventory');
 return new Set(xs);
}
function headsMap(heads){
 if(!Array.isArray(heads)||heads.some(x=>!x||!dateOK(x.date)||!hash(x.head)))fail('invalid trusted heads');
 unique(heads.map(x=>x.date),'day',dateOK);
 return new Map(heads.map(x=>[x.date,x.head]));
}
function sameNames(a,b){
 return a.size===b.size&&[...a].every(x=>b.has(x));
}
// Expected heads must come from an independently trusted manifest. A directory
// listing alone cannot distinguish a fresh vault from an incompletely synced one.
export async function inspectShadowInventory(adapter,digest,expectedHeads){
 const expected=headsMap(expectedHeads);
 async function scan(){
  const actual=unique(await adapter.list('.tempvs'),'directory',dateOK);
  if(!sameNames(actual,new Set(expected.keys())))fail('missing or unexpected day directory');
  const days=[];
  for(const [date,head] of [...expected].sort(([a],[b])=>a.localeCompare(b))){
   const state=await shadowDayStore(adapter,digest,date).inspect({expectedHead:head});
   if(state.status!=='ready')fail('pending revision: '+date);
   days.push({date,head,body:state.body});
  }
  return days;
 }
 const days=await scan();
 // Best-effort second observation, not an atomic snapshot or distributed CAS.
 await scan();
 if(!sameNames(unique(await adapter.list('.tempvs'),'directory',dateOK),new Set(expected.keys())))fail('directory changed during inspection');
 inventory(days,[],[]);
 return days;
}
function inventory(days,reservedIds,retiredIds){
 const used=unique(reservedIds,'external session');
 for(const x of unique(retiredIds,'retired session')){
  if(used.has(x))fail('retired/external collision: '+x);
  used.add(x);
 }
 const groups=new Map(),sessions=new Map(),dates=new Map();
 function add(entry,date,groupId){
  const key=entry.id;
  if(!id(key)||used.has(key))fail('duplicate or reserved session identity: '+key);
  used.add(key);sessions.set(key,{date,groupId,entry});
 }
 for(const day of days){
  if(!day||!dateOK(day.date)||!hash(day.head)||dates.has(day.date)||day.body?.schema!==1||day.body.date!==day.date||!Array.isArray(day.body.groups)||!Array.isArray(day.body.detachedFacts))fail('invalid day snapshot');
  dates.set(day.date,day);
  for(const g of day.body.groups){
   if(!g||!uuid(g.id)||groups.has(g.id)||!Array.isArray(g.entries))fail('duplicate or invalid group identity: '+g?.id);
   groups.set(g.id,{date:day.date,group:g});
   for(const e of g.entries){
    if(!e||e.groupId!==g.id||!e.slot||(e.record!==null&&e.record?.sessionId!==e.id)||(e.session!==null&&(e.record===null||e.session?.id!==e.id)))fail('invalid group entry binding');
    add(e,day.date,g.id);
   }
  }
  for(const f of day.body.detachedFacts){
   if(!f?.record?.completed||(f.session!==null&&f.session?.id!==f.record.sessionId))fail('invalid detached fact');
   add({...f,id:f.record.sessionId},day.date,null);
  }
 }
 return {used,groups,sessions,dates};
}
function interval(e,date){
 // For materialized sessions use real bounds, including individual overrides.
 if(e.session){
  const b=sessionBounds(e.session);
  if(!Number.isFinite(+b.start)||!Number.isFinite(+b.end)||+b.end<=+b.start)fail('invalid materialized bounds');
  return [+b.start,+b.end];
 }
 const s=e.slot||e.record;
 if(!s||s.start==null)return null;
 const day=new Date(date+'T12:00:00');day.setDate(day.getDate()+(s.dayOffset||0));
 const start=+dateTime(localDateString(day),s.start)+(s.offset||0)*1000,end=start+Math.round(s.minutes*60000);
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)fail('invalid proposed bounds');
 return [start,end];
}
// Only edits to explicitly identified existing groups on the same day.
// Cross-day move/deletion, new group onboarding and unresolved materialization
// require distinct operations; no inference from disappearance or matching text.
// Caller supplies complete verified days and the external/retired inventories.
export function reconcileShadowInventory({days,expectedHeads,changes,reservedIds,retiredIds,now,makeId}){
 if(!Array.isArray(days)||!Array.isArray(changes)||!(now instanceof Date)||!Number.isFinite(+now))fail('invalid reconciliation input');
 const expected=headsMap(expectedHeads);
 const before=inventory(days,reservedIds,retiredIds);
 if(!sameNames(new Set(expected.keys()),new Set(before.dates.keys()))||days.some(d=>expected.get(d.date)!==d.head))fail('stale or incomplete day snapshot');
 unique(changes.map(c=>c?.groupId),'edited group',uuid);
 const ordered=[...changes].sort((a,b)=>a.groupId.localeCompare(b.groupId));
 for(const c of ordered){
  const old=before.groups.get(c.groupId);
  if(!old||old.date!==c.date||!Array.isArray(c.slots)||!c.slots.length)fail('unknown, moved or removed group');
  if(old.group.entries.some(e=>e.record===null))fail('unmaterialized previous request');
 }
 const output=clone(days),after=inventory(output,reservedIds,retiredIds);
 const used=new Set(before.used),created=[],removed=[],kept=[];
 for(const c of ordered){
  const old=before.groups.get(c.groupId).group;
  const own=new Set(old.entries.map(e=>e.id));
  const result=reconcileGroup({previous:{id:old.id,slots:old.entries.map(e=>e.slot)},next:{id:old.id,slots:c.slots},entries:old.entries,date:c.date,now,
   reservedIds:[...used].filter(x=>!own.has(x)),makeId});
  for(const x of result.created)used.add(x);
  created.push(...result.created);removed.push(...result.removed);kept.push(...result.kept);
  after.groups.get(c.groupId).group.entries=result.entries;
 }
 const retired=[...retiredIds,...removed].sort();
 const final=inventory(output,reservedIds,retired);
 // Existing overlaps are not repaired or reinterpreted here. Reject only
 // overlaps involving a new request, across dates and midnight boundaries.
 const all=[...final.sessions].map(([key,v])=>({key,...v,interval:interval(v.entry,v.date)}));
 const newIds=new Set(created);
 for(const a of all){
  if(!newIds.has(a.key)||!a.interval)continue;
  for(const b of all){
   if(a.key===b.key||!b.interval)continue;
   if(a.interval[0]<b.interval[1]&&b.interval[0]<a.interval[1])fail('new request overlaps '+b.key);
  }
 }
 return {expectedHeads:clone(expectedHeads),days:output,created,removed,kept,retiredIds:retired};
}

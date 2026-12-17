// R011 shadow reconciliation only. Does not write Markdown, runtime state or disk.
// Group identity and the previous parser snapshot must come from a verified binding.
import {dateTime,localDateString,sessionBounds,isCalendarDate} from '../core/tempo-core.js';

const clone=value=>structuredClone(value);
const stable=value=>JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const slotKey=slot=>stable(Object.fromEntries(Object.entries(slot).filter(([key])=>key!=='sourceRow')));
const validId=id=>typeof id==='string'&&id.length>0;
const fail=message=>{throw Error('R011: '+message);};
function bounds(slot,date){
 if(slot.start==null)return null;
 const day=new Date(date+'T12:00:00');day.setDate(day.getDate()+(slot.dayOffset||0));
 const start=+dateTime(localDateString(day),slot.start)+(slot.offset||0)*1000;
 const end=start+Math.round(slot.minutes*60000);
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)fail('invalid slot bounds');
 return [start,end];
}
function slotCheck(slot,date){
 if(!slot||!slot.planned||slot.completed||!slot.canonical||!slot.singleCycle||!Number.isSafeInteger(slot.minutes*60)||slot.minutes<=0||!validId(slot.areaId))fail('unsupported planning slot');
 return bounds(slot,date);
}
function protectedEntry(entry,slot,interval,now){
 const r=entry.record,s=entry.session;
 const links=slot.linkedNotes||[];
 // A future slot may already carry an individual assignment or pause override.
 // Do not discard it merely because its clock has not started yet.
 const exception=stable(r.linkedNotes||[])!==stable(links)||r.focusMinutes!==undefined||r.customBreakMinutes!==undefined||r.pauseMode!==undefined||
  (s&&(stable(s.linkedNotes||[])!==stable(links)||s.customBreakMinutes!==undefined||s.breakEnabled!==true||s.cycleMinutes!==slot.minutes||s.workMinutes!==slot.minutes*5/6));
 // Never infer credit from a clock; elapsed unrecorded slots are protected,
 // but remain unrecorded. Unrecognized attribution state is not discarded.
 return exception||!r.planned||r.completed||r.measured||r.locked||r.members!==undefined||r.cycleAttributions!==undefined||
  r.actualWorkSeconds!==undefined||r.continuous||r.conflict||
  (s&&(s.completed||s.finished||s.paused||s.actualSeconds>0||s.actualSource!==undefined||s.noteWork!==undefined||s.observedCycles!==undefined||s.phaseSchedule!==undefined||s.sequenceState!==undefined||s.members!==undefined||s.locked||s.continuous||s.dailyRetired||s.manualSuperseded))||
  (interval&&interval[0]<=now);
}
function checkEntry(entry,slot,interval,groupId){
 const r=entry?.record,s=entry?.session;
 if(!entry||entry.groupId!==groupId||!validId(entry.id)||!r||r.sessionId!==entry.id||r.areaId!==slot.areaId||r.minutes!==slot.minutes)fail('invalid previous binding');
 if(s){
  if(s.id!==entry.id||s.areaId!==slot.areaId||!interval)fail('invalid session binding');
  const actual=sessionBounds(s);
  if(+actual.start!==interval[0]||+actual.end!==interval[1])fail('individual exception requires explicit reconciliation');
 }else if(interval&&!r.conflict&&!r.completed)fail('missing timed session');
}
// One group, same daily date. Other groups and cross-day changes must be
// validated by a caller before a combined plan is committed. No commit here.
export function reconcileGroup({previous,next,entries,date,now,reservedIds=[],makeId}){
 if(!isCalendarDate(date)||!(now instanceof Date)||!Number.isFinite(+now))fail('invalid reference date or clock');
 if(!previous||!next||!validId(previous.id)||previous.id!==next.id)fail('missing or changed group identity');
 if(!Array.isArray(entries)||!Array.isArray(previous.slots)||!Array.isArray(next.slots)||entries.length!==previous.slots.length||!next.slots.length)fail('incomplete previous binding');
 if(!Array.isArray(reservedIds)||reservedIds.some(id=>!validId(id))||new Set(reservedIds).size!==reservedIds.length)fail('invalid identity inventory');
 const used=new Set(reservedIds),prior=[];
 for(const [index,slot] of previous.slots.entries()){
  const entry=entries[index],interval=slotCheck(slot,date);
  checkEntry(entry,slot,interval,previous.id);
  if(used.has(entry.id))fail('duplicate session identity');
  used.add(entry.id);
  prior.push({entry,slot,interval,protected:!!protectedEntry(entry,slot,interval,+now)});
 }
 const targets=next.slots.map(slot=>({slot,interval:slotCheck(slot,date)}));
 const matched=new Map(),claimed=new Set();
 // Stable ordinal is only used within the same identified group. In the
 // conservative first version a protected slot must still exist unchanged.
 // Future identical timed slots may be reused even if their ordinal moves.
 for(const [i,p] of prior.entries()){
  if(!p.protected)continue;
  const target=targets[i];
  if(!target||slotKey(target.slot)!==slotKey(p.slot))fail('protected slot '+p.entry.id+' cannot be reconciled');
  matched.set(i,i);claimed.add(i);
 }
 for(const [i,t] of targets.entries()){
  if(matched.has(i))continue;
  const same=j=>!claimed.has(j)&&!prior[j].protected&&slotKey(prior[j].slot)===slotKey(t.slot);
  let index=i<prior.length&&same(i)?i:-1;
  if(index<0&&t.interval){
   const candidates=prior.map((_,j)=>j).filter(same);
   if(candidates.length>1)fail('ambiguous future slot identity');
   if(candidates.length===1)index=candidates[0];
  }
  if(index>=0){matched.set(i,index);claimed.add(index);}
  else if(t.interval&&t.interval[0]<=+now)fail('new slot would start in the past or now');
 }
 // Allocation is deliberately deferred until every protected slot and
 // target has passed preflight. The generator is injected by the caller.
 const result=[],created=[],kept=[],removed=[];
 for(const [i,t] of targets.entries()){
  if(matched.has(i)){
   const old=prior[matched.get(i)].entry;
   result.push({id:old.id,groupId:next.id,slot:clone(t.slot),record:clone(old.record),session:old.session==null?null:clone(old.session)});
   kept.push(old.id);continue;
  }
  if(typeof makeId!=='function')fail('missing session ID generator');
  const id=makeId();
  if(!validId(id)||used.has(id))fail('duplicate generated session identity');
  used.add(id);created.push(id);
  // New requests are not history and have no completion or measured credit.
  result.push({id,groupId:next.id,slot:clone(t.slot),record:null,session:null});
 }
 for(const [i,p] of prior.entries())if(!claimed.has(i))removed.push(p.entry.id);
 return {groupId:next.id,entries:result,kept,created,removed};
}

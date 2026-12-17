// R011 isolated materialization boundary. Never writes the daily or live state.
// The caller has already reconciled group identity and global ID inventory.
// Mixed legacy days, detached facts and real runtime concurrency are not
// supported by this first increment.
import {inspectGroupRows} from './group-identity.js';
import {registerPlan,applyRegister} from './daily-register.js';
import {normalizeArchive} from '../core/tempo-simple.js';

const fail=m=>{throw Error('R011 materialization: '+m);};
const stable=x=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const slotKey=x=>stable(Object.fromEntries(Object.entries(x).filter(([k])=>k!=='sourceRow')));
const json=x=>JSON.parse(JSON.stringify(x));

export function materializeNewShadowSlots({day,source,defaults}){
 if(day?.body?.schema!==1||day.body.date!==day.date||day.body.detachedFacts.length)fail('unsupported day');
 const parsed=inspectGroupRows(source,defaults.simple.areas,defaults);
 const rows=parsed.rows.filter(r=>r.id),groups=day.body.groups;
 if(rows.length!==groups.length||parsed.plan.slots.length!==rows.reduce((n,r)=>n+r.slots.length,0))fail('mixed or unmatched register');
 const blockIds=new Set(),entries=[],ids=new Set();
 for(const row of rows){
  const g=groups.find(g=>g.id===row.id);
  if(!g||g.entries.length!==row.slots.length)fail('unreconciled group');
  for(const [i,slot] of row.slots.entries()){
   const e=g.entries[i];
   if(e.groupId!==row.id||slotKey(slot)!==slotKey(e.slot)||typeof e.id!=='string'||!e.id||ids.has(e.id))fail('invalid slot binding');
   ids.add(e.id);entries.push(e);
   if(e.record){
    if(e.record.sessionId!==e.id||e.record.registerDay!==day.date||!e.record.registerBlock)fail('invalid previous record');
    blockIds.add(e.record.registerBlock);
   }else if(e.record!==null||e.session!==null)fail('invalid unmaterialized request');
  }
 }
 if(!entries.some(e=>e.record===null))return day;
 // Only existing verified block bindings may be extended. Never invent one.
 const markers=parsed.source.split(/\r?\n/).flatMap(l=>{const m=/^\s*<!-- tempvs-block:([\w-]+) -->\s*$/.exec(l);return m?[m[1]]:[];});
 if(blockIds.size!==1||markers.length!==1||!blockIds.has(markers[0]))fail('missing verified block identity');
 const blockId=markers[0],state=normalizeArchive({sessions:[],history:[],defaults:structuredClone(defaults)});
 let index=0;
 const plan=registerPlan({source:parsed.source,date:day.date,blockId,state,candidateGrammar:true,id:()=>{
  const entry=entries[index++];if(!entry)fail('unexpected generated slot');return entry.id;
 }});
 if(index!==entries.length||plan.records.length!==entries.length||plan.records.some((r,i)=>r.sessionId!==entries[i].id||r.conflict))fail('planner identity or overlap mismatch');
 applyRegister(state,plan);
 const records=new Map(state.history.map(r=>[r.sessionId,r])),sessions=new Map(state.sessions.map(s=>[s.id,s]));
 const output=structuredClone(day);
 for(const g of output.body.groups)for(const e of g.entries){
  if(e.record!==null)continue; // do not rewrite previously recorded facts or timers
  const r=records.get(e.id),s=sessions.get(e.id);
  if(!r?.planned||r.completed||r.measured||r.minutes!==e.slot.minutes||r.areaId!==e.slot.areaId||Boolean(e.slot.start)!==Boolean(s)||s&&(s.completed||s.finished||s.actualSeconds>0))fail('new slot has invalid plan or credit');
  e.record=json(r);e.session=s?json(s):null;
 }
 return output;
}

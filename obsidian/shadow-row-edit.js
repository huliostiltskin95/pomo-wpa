// R010 preview only. No vault writes, real IDs, checkpoint or commits.
// The future editor must revalidate this proposal against a fresh source and
// the complete trusted global inventory before a coordinated save.
import {inspectGroupRows} from './group-identity.js';
import {projectShadowDay} from './shadow-runtime.js';
import {reconcileGroup} from './group-reconciliation.js';
import {materializeNewShadowSlots} from './shadow-materialization.js';
import {sessionsOverlap} from '../core/tempo-core.js';

const fail=m=>{throw Error('R010: '+m);};
const json=x=>JSON.parse(JSON.stringify(x));
export function proposeShadowRowEdit({source,expectedSource,groupId,replacement,day,state,blockId,now}){
 if(typeof source!=='string'||source!==expectedSource)fail('la nota è cambiata: riapri la riga');
 if(typeof replacement!=='string'||/[\r\n]/.test(replacement)||/<!--|-->/.test(replacement)||!replacement.trimStart().startsWith('+'))fail('modifica una sola riga di piano, senza metadati');
 // Validate every archived/local record before considering a changed row.
 const projected=projectShadowDay({day,source,blockId,state}),defaults=state.defaults;
 const parsed=inspectGroupRows(source,defaults.simple.areas,defaults);
 const row=parsed.rows.find(r=>r.id===groupId),group=day.body.groups.find(g=>g.id===groupId);
 if(!row||!group)fail('identità della riga non verificata');
 const parts=source.split(/(\r?\n)/),physical=parts[row.index*2];
 if(!physical.startsWith(row.raw))fail('posizione della riga non verificata');
 const marker=physical.slice(row.raw.length);
 if(marker!==' <!-- tempvs-group:'+groupId+' -->')fail('marker non verificato');
 parts[row.index*2]=replacement+marker;
 const proposed=parts.join('');
 const checked=inspectGroupRows(proposed,defaults.simple.areas,defaults);
 const target=checked.rows.find(r=>r.id===groupId);
 if(!target||target.index!==row.index)fail('la modifica non rappresenta una riga pianificabile');
 const own=new Set(group.entries.map(e=>e.id));
 const reserved=new Set([
  ...projected.state.history.map(r=>r.sessionId),
  ...projected.state.sessions.map(s=>s.id),
  ...day.body.groups.flatMap(g=>g.entries.map(e=>e.id))
 ].filter(id=>!own.has(id)));
 // Include still-live observations, so a preview cannot promise deletion of a
 // slot that has actually started since the archive was last checkpointed.
 const entries=group.entries.map(e=>{
  if(e.record.completed||!e.session)return e;
  const live=projected.state.sessions.find(s=>s.id===e.id);
  if(!live)fail('timer locale non disponibile');
  return {...e,session:json(live)};
 });
 let counter=0;
 const plan=reconcileGroup({previous:{id:groupId,slots:row.slots},next:{id:groupId,slots:target.slots},entries,date:day.date,now,
  reservedIds:[...reserved],makeId:()=>{let id;do{id='preview-r010-'+(++counter);}while(reserved.has(id)||own.has(id));return id;}});
 const candidate={...day,body:{...day.body,groups:day.body.groups.map(g=>g.id===groupId?{...g,entries:plan.entries}:g)}};
 const materialized=materializeNewShadowSlots({day:candidate,source:proposed,defaults});
 const preview=materialized.body.groups.find(g=>g.id===groupId);
 // The global commit has to repeat its full inventory check. This additional
 // local test covers live sessions outside the group's archived snapshot.
 const others=projected.state.sessions.filter(s=>!own.has(s.id)&&!s.dailyRetired&&!s.manualSuperseded);
 for(const e of preview.entries){
  if(!e.session||!plan.created.includes(e.id))continue;
  if(others.some(s=>sessionsOverlap(e.session,s))||preview.entries.some(v=>v.id!==e.id&&v.session&&sessionsOverlap(e.session,v.session)))fail('una nuova sessione si sovrappone al piano');
 }
 return {source:proposed,groupId,row:row.index,before:row.raw,after:replacement,
  kept:plan.kept.length,created:plan.created.length,removed:plan.removed.length,
  slots:preview.entries.map(e=>({start:e.record.start,minutes:e.record.minutes,completed:Boolean(e.record.completed),new:plan.created.includes(e.id)}))};
}

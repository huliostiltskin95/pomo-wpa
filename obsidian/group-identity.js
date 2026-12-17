// R011: experimental identity boundary. Not wired to plugin readers/writers.
// The marker travels with a row; position and text are never identity.
import {parseAreaRegister} from './area-register.js';

const marker=/ <!-- tempvs-group:([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}) -->$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const namespace=/<!--\s*tempvs-group\b/i;
const oldMetadata=/<!--\s*tempvs-(?:allocation|tasks|start|session):/i;
function idSet(values){
 if(!Array.isArray(values)||values.some(v=>!uuid.test(v))||new Set(values).size!==values.length)throw Error('Invalid group identity inventory');
 return new Set(values);
}
function decode(source){
 if(typeof source!=='string')throw Error('Invalid group source');
 const parts=source.split(/(\r?\n)/),ids=new Map(),seen=new Set();
 for(let i=0;i<parts.length;i+=2){
  const line=parts[i],match=marker.exec(line),raw=match?line.slice(0,match.index):line;
  if(namespace.test(raw))throw Error('Malformed or repeated group marker at row '+(i/2+1));
  if(!match)continue;
  const id=match[1];
  if(seen.has(id))throw Error('Duplicate group identity: '+id);
  seen.add(id);ids.set(i/2,id);parts[i]=raw;
 }
 return {parts,ids,source:parts.join('')};
}
// The true parser sees exactly the original source, including line endings.
export function inspectGroupRows(source,areas,defaults){
 const decoded=decode(source);
 const plan=parseAreaRegister(decoded.source,areas,defaults,{candidate:true});
 const rows=new Map();
 for(const slot of plan.slots){
  const index=slot.sourceRow,raw=decoded.parts[index*2];
  if(!Number.isInteger(index)||!raw||!raw.trimStart().startsWith('+')||oldMetadata.test(raw)||!slot.canonical||!slot.planned||slot.completed)continue;
  const row=rows.get(index)||{index,id:decoded.ids.get(index)||null,raw,slots:[]};
  row.slots.push(slot);rows.set(index,row);
 }
 for(const [index] of decoded.ids)if(!rows.has(index))throw Error('Group marker on unsupported row '+(index+1));
 return {source:decoded.source,rows:[...rows.values()],plan};
}
// A write proposal requires the caller's known identity inventory. It must
// not be called with an invented empty inventory after loss of the archive.
// Missing or unexpected IDs require explicit reconciliation elsewhere.
export function proposeGroupIdentities(source,areas,defaults,{knownIds,newRows=[],reservedIds=[],makeId=()=>globalThis.crypto.randomUUID()}={}){
 const known=idSet(knownIds),reserved=idSet(reservedIds);
 const inspected=inspectGroupRows(source,areas,defaults);
 const present=new Set(inspected.rows.flatMap(row=>row.id?[row.id]:[]));
 for(const id of known)if(!present.has(id))throw Error('Missing known group identity: '+id);
 for(const id of present){
  if(!known.has(id))throw Error('Unexpected group identity: '+id);
  if(reserved.has(id))throw Error('Group identity collides with another block: '+id);
 }
 if(!Array.isArray(newRows)||new Set(newRows).size!==newRows.length)throw Error('Invalid group selection');
 const parts=source.split(/(\r?\n)/),assigned=[];
 for(const index of newRows){
  const row=inspected.rows.find(r=>r.index===index);
  if(!row||row.id)throw Error('Cannot assign group identity to row '+(index+1));
  const id=makeId();
  if(typeof id!=='string'||!uuid.test(id)||known.has(id)||reserved.has(id))throw Error('Invalid or duplicate generated group identity');
  known.add(id);assigned.push({index,id});
  parts[index*2]+=' <!-- tempvs-group:'+id+' -->';
 }
 const marked=parts.join('');
 const checked=inspectGroupRows(marked,areas,defaults);
 if(checked.source!==inspected.source)throw Error('Group identity proposal changed planning text');
 return {source:marked,ids:[...known],assigned,rows:checked.rows};
}

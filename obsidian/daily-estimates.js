import {fileCredits} from './shared-sessions.js';
import {estimatedSeconds,parseNoteEstimate} from '../core/tempo-estimates.js';

export function dailyLinkedCredits(records,source,resolve){
 const notes=new Map();
 const ensure=raw=>{
  if(!raw)return;
  const target=raw.split('#')[0];
  const path=target&&resolve(target,source);
  if(!path)return;
  if(!notes.has(path))notes.set(path,0);
  return path;
 };
 for(const row of records){
  for(const n of row.linkedNotes||[])ensure(n.path);
  for(const m of row.members||[])ensure(m.path);
  for(const credit of fileCredits(row,Math.round(row.minutes*60))){
   const path=ensure(credit.path);
   if(path)notes.set(path,notes.get(path)+credit.seconds);
  }
 }
 return notes;
}

// The note itself owns its estimate. The daily ledger owns the attributed
// gross time, which is not the same as recorded focus or a completed timer.
export async function linkedDailyEstimates(controller,context,records){
 const notes=dailyLinkedCredits(records,context.file.path,(p,source)=>controller.resolveCreditPath(p,source));
 if(!notes.size)return [];
 const totals=controller.plugin.estimates?.totals()||new Map();
 return Promise.all([...notes].map(async([path,today])=>{
  const label=path.split('/').pop().replace(/\.md$/i,'');
  const assigned=Math.max(0,totals.get(path)||0);
  try{
   const linked=await controller.context(path);
   if(linked?.kind!=='estimate')return {path,label,today,assigned};
   const {entries}=parseNoteEstimate(linked.block.source,controller.plugin.config.areas);
   const estimate=estimatedSeconds({entries});
   return {path,label,today,assigned,estimate,remaining:Math.max(0,estimate-assigned),excess:Math.max(0,assigned-estimate)};
  }catch(error){return {path,label,today,assigned,error:error.message};}
 }));
}

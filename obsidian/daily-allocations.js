import {PILOT_PROFILE} from './pilot-profile.js';
import {withMembers} from './shared-sessions.js';
import {matchBudgetHeading,parseAreaRegister} from './area-register.js';
import {isCanonicalDaily,formatCanonicalRow,canonicalRow,canonicalSlots} from './canonical-daily.js';
import {findDailyBlocks,replaceDailyBlock} from './daily-plan.js';
import {noteLinks} from './notes-integration.js';
import {parseQuick} from '../core/tempo-simple.js';

const language=/^tempvs-assegnazioni$/i;
const identity=/\s+<!-- tempvs-allocation:([\w-]+) -->\s*$/;

export function allocationBlock(markdown){
 const blocks=findDailyBlocks(markdown,true,language);
 if(blocks.length!==findDailyBlocks(markdown,false,language).length)
  throw Error('Chiudi il blocco TEMPVS delle assegnazioni.');
 if(blocks.length>1)throw Error('Usa un solo blocco di assegnazioni TEMPVS per nota.');
 return blocks[0];
}

export function readAllocations(block,file,date,areas){
 const entries=[];
 for(const [index,raw] of (block?.source||'').split(/\r?\n/).entries()){
  if(!raw.trim())continue;
  const marker=raw.match(identity);
  const links=/\[\[[^\]\n]+\]\]/g;
  const row=raw.replace(identity,'');
  const [note]=noteLinks(row.match(links)?.join(' '));
  try{
   const [request]=parseQuick(row.replace(links,'').trim(),areas);
   if(!request||request.start||request.minutes>1439)
    throw Error('Usa una durata da 1 a 1439 minuti senza orario.');
   entries.push({...request,id:marker?.[1]||file.path+':'+index,date,note,file,raw,index});
  }catch(error){throw Error('Assegnazione TEMPVS, riga '+(index+1)+': '+error.message);}
 }
 return entries;
}

export function mergeAllocationBlocks(markdown,file,date,areas){
 const legacy=allocationBlock(markdown);
 if(!legacy)return markdown;
 const entries=readAllocations(legacy,file,date,areas);
 if(entries.some(entry=>entry.focusMinutes!==undefined||entry.customBreakMinutes!==undefined))
  throw Error('Il blocco precedente contiene impostazioni di focus o pausa personalizzate.');
 const lines=markdown.match(/[^\n]*\n|[^\n]+$/g)||[];
 const afterClosing=markdown.indexOf('\n',legacy.end);
 const beforeOpening=lines.slice(0,legacy.lineStart).join('').length;
 const clean=markdown.slice(0,beforeOpening)+markdown.slice(afterClosing<0?markdown.length:afterClosing+1);
 return entries.reduce((result,{id,...entry})=>
  !id.includes(':')&&findDailyBlocks(result)[0]?.source.includes('<!-- tempvs-allocation:'+id+' -->')?
   result:appendUnifiedAllocation(result,{...entry,id:id.includes(':')?undefined:id},areas),clean);
}

export function unifiedAllocationRow({area,minutes,cycleMinutes,focusMinutes,customBreakMinutes,offsetMs,dayOffset,note,id,start},explicitArea=true){
 const wiki=note?'[['+note.path+(note.label&&note.label!==note.path?'|'+note.label:'')+']] ':'';
 const duration=Number.isInteger(minutes)?minutes+'m':Math.round(minutes*60)+'s';
 const row='- '+wiki+'@'+duration+(start?' +'+start+(offsetMs?':'+(offsetMs/1000).toFixed(3).padStart(6,'0'):''):'')+(cycleMinutes?' -'+(Number.isInteger(cycleMinutes)?cycleMinutes+'m':Math.round(cycleMinutes*60)+'s'):'')+
  (focusMinutes?' ~'+focusMinutes+'m':'')+(customBreakMinutes!==undefined?' !'+customBreakMinutes+'m':'')+(dayOffset?' +1d':'')+
  (explicitArea?' @'+area:'')+(id?' <!-- tempvs-allocation:'+id+' -->':'');
 if(note?.seconds!=null||note?.noBreak){
  const key=id?.startsWith('slot-')?id.slice(5):(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
  return withMembers(row.replace(wiki,''),key,[note.noBreak?{...note,seconds:note.seconds??Math.round(minutes*60),portion:true}:note],false,Boolean(note.noBreak));
 }
 return row;
}

// Ordinary readers cannot represent a linked group in one row. Materialize
// the same cycles the unlinked formatter would produce, without dropping links.
// Do not replicate an existing identity or precision across several records.
function linkedLegacyRows(entry,linkedNotes){
 if(!linkedNotes?.length)return formatCanonicalRow(entry);
 const {id,offsetMs,...timing}=entry;
 const base=formatCanonicalRow({...timing,linkedNotes:[]});
 const slots=canonicalSlots(canonicalRow(base));
 if(slots.length>1&&(id||offsetMs))throw Error('Usa righe individuali per un gruppo con riferimenti e metadati.');
 return slots.map(slot=>formatCanonicalRow({...slot,cycleMinutes:slot.minutes,linkedNotes,id,offsetMs},{candidate:true})).join('\n');
}

// UI inputs may still use the previous quick-entry grammar. Translate only
// freshly generated rows; never normalize an existing historical source.
export function canonicalPlannerRows(row,area,areas){
 if(row.trim().startsWith('+')){
  let parsed;
  try{parsed=canonicalRow(row,{candidate:PILOT_PROFILE});}catch{/* legacy input may start with + */}
  if(parsed){
   // D006: the suffix clock is a valid read alias, but newly generated
   // planner rows use the prefix clock. Never rewrite historical input.
   const suffix=/^\+\s+(\S+(?:\s+\([^()\s]+\))?)\s+\+(\d\d:\d\d)(?=\s|$)(.*)$/.exec(row.trim());
   if(!suffix)return row;
   const ordered='+'+suffix[2]+' '+suffix[1]+suffix[3];
   if(JSON.stringify(canonicalRow(ordered,{candidate:PILOT_PROFILE}))!==JSON.stringify(parsed))
    throw Error('Orario non rappresentabile senza perdita.');
   return ordered;
  }
 }
 const parsed=parseAreaRegister(area+' 24h -30m\n'+row,areas);
 if(!parsed.slots.length||parsed.warnings?.length)throw Error('Attività non rappresentabile senza ambiguità.');
 return parsed.slots.map(slot=>{
  let start=slot.start,dayOffset=slot.dayOffset;
  if(start&&slot.offset){
   if(slot.offset%60)throw Error('L’orario non è rappresentabile al minuto.');
   const [h,m]=start.split(':').map(Number),at=h*60+m+slot.offset/60+(dayOffset?1440:0);
   if(at>=2880)throw Error('L’orario oltrepassa il giorno successivo.');
   start=String(Math.floor(at/60)%24).padStart(2,'0')+':'+String(at%60).padStart(2,'0');
   dayOffset=at>=1440;
  }
  return linkedLegacyRows({minutes:slot.minutes,start,dayOffset,
   cycleMinutes:slot.singleCycle?slot.minutes:slot.cycleMinutes,visibleNoBreak:slot.visibleNoBreak,focusMinutes:slot.focusMinutes,customBreakMinutes:slot.customBreakMinutes},slot.linkedNotes);
 }).join('\n');
}

export function appendAreaRow(markdown,block,area,row,areas){
 const nl=markdown.includes('\r\n')?'\r\n':'\n';
 const lines=block?.source?block.source.split(/\r?\n/):[];
 const at=area?lines.findIndex(line=>matchBudgetHeading(line,areas)?.name.toLowerCase()===area.toLowerCase()):-1;
 if(isCanonicalDaily(block?.source)&&at<0)throw Error('L’area deve essere già presente nella daily con il suo budget.');
 if(at<0&&block?.parts&&area){
  // Each legacy scoped fence has a physical heading. Keep edits in its own fence.
  return markdown+(markdown.endsWith(nl)?'':nl)+nl+'```tempus @'+area+nl+row+nl+'```'+nl;
 }
 if(at>=0){
  let end=at+1;
  while(end<lines.length&&!matchBudgetHeading(lines[end],areas))end++;
  while(end>at+1&&!lines[end-1].trim())end--;
  lines.splice(end,0,row);
 }else{
  if(area){
   if(lines.length&&lines.at(-1).trim())lines.push('');
   lines.push(area);
  }
  lines.push(row);
 }
 const source=lines.join('\n');
 if(block)return replaceDailyBlock(markdown,block,source);
 return markdown+(markdown&&!markdown.endsWith(nl)?nl:'')+nl+'```tempus'+nl+lines.join(nl)+nl+'```'+nl;
}

export function appendUnifiedAllocation(markdown,allocation,areas=[],options={}){
 const blocks=findDailyBlocks(markdown,true);
 if(blocks.length!==findDailyBlocks(markdown).length||blocks.length>1)
  throw Error('Usa un solo blocco TEMPVS chiuso nella nota giornaliera.');
 const block=blocks[0];
 const lines=block?.source.split(/\r?\n/)||[];
 const at=lines.findIndex(line=>matchBudgetHeading(line,areas)?.name.toLowerCase()===allocation.area.toLowerCase());
 let end=at+1;
 while(at>=0&&end<lines.length&&!matchBudgetHeading(lines[end],areas))end++;
 if(isCanonicalDaily(block?.source)){
  if(at<0)throw Error('L’area deve essere già presente nella daily con il suo budget.');
  const {note,id,...entry}=allocation;
  const shared=note?.seconds!=null||note?.noBreak;
  const linkedNotes=!shared&&note?[note]:[];
  let row=(options.candidate??PILOT_PROFILE)?
   formatCanonicalRow({...entry,linkedNotes,id:shared?undefined:id},{candidate:true}):
   linkedLegacyRows({...entry,id:shared?undefined:id},linkedNotes);
  if(note?.seconds!=null||note?.noBreak){
   const key=id?.startsWith('slot-')?id.slice(5):(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
   row=withMembers(row,key,[note.noBreak?{...note,seconds:note.seconds??Math.round(entry.minutes*60),portion:true}:note],false,Boolean(note.noBreak));
  }
  lines.splice(end,0,row);
 }else lines.splice(at>=0?end:lines.length,0,unifiedAllocationRow(allocation,at<0));
 const source=lines.join('\n');
 if(block)return replaceDailyBlock(markdown,block,source);
 const nl=markdown.includes('\r\n')?'\r\n':'\n';
 const next=(markdown?markdown+(markdown.endsWith(nl)?nl:nl+nl):'')+'```TEMPVS'+nl+source+nl+'```'+nl;
 if(!findDailyBlocks(next).length)throw Error('Chiudi il blocco di codice aperto nella nota.');
 return next;
}

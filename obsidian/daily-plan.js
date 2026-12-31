import {PILOT_PROFILE,DAILY_AUTHORITY} from './pilot-profile.js';
import {elasticChanges,expectedElasticRow} from './elastic-timer.js';
import {isCanonicalDaily} from './canonical-daily.js';
import {bareSessionRow} from './shared-sessions.js';
import {completionOfLine} from './retrospective.js';
import {isLedger as isLedgerSource} from './note-ledger.js';
import {isReminder} from './plain-syntax.js';
import {expandRange,usesTimeRange} from './plain-syntax.js';
import {isRegister,registerPlan,applyRegister} from './daily-register.js';
export {isRegister,applyRegister};
import {noteLinks} from './notes-integration.js';
import {parseQuick,planSessions,normalizeArchive} from '../core/tempo-simple.js';
import {localDateString,sessionBounds,dateTime,getPhase,sessionsOverlap,hasSessionOverlaps} from '../core/tempo-core.js';

const blockPattern=/^\s*<!-- tempvs-block:([^\s>]+) -->\s*$/;
const rowPattern=/\s*<!-- tempvs-session:([^\s>]+)(?: day:([01]))? -->\s*$/;
const datePattern=/^\s*date:\s*(\d{4}-\d{2}-\d{2})\s*$/i;
export function validDay(day){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day||''))return false;
 const d=new Date(day+'T12:00:00');return Number.isFinite(+d)&&localDateString(d)===day;
}
export function blockIdentity(source){
 const ids=source.split(/\r?\n/).map(line=>line.match(blockPattern)?.[1]).filter(Boolean);
 if(ids.length>1)throw Error('Il blocco contiene più identificativi TEMPVS.');
 if(ids[0]&&!/^[A-Za-z0-9-]{1,100}$/.test(ids[0]))throw Error('Identificativo del blocco TEMPVS non valido.');
 return ids[0]||null;
}
export function explicitDay(source){
 const dates=source.split(/\r?\n/).map(line=>line.match(datePattern)?.[1]).filter(Boolean);
 if(dates.length>1)throw Error('Indica una sola data nel blocco TEMPVS.');
 if(dates[0]&&!validDay(dates[0]))throw Error('Data TEMPVS non valida.');
 return dates[0]||null;
}
export function resolveDailyDate(source,file,{format='YYYY-MM-DD',moment,frontmatter}={}){
 const explicit=explicitDay(source);if(explicit)return explicit;
 if(validDay(file.basename))return file.basename;
 const raw=frontmatter?.date;
 if(typeof raw==='string'&&validDay(raw.slice(0,10)))return raw.slice(0,10);
 if(raw instanceof Date&&Number.isFinite(+raw))return localDateString(raw);
 if(moment){const parsed=moment(file.basename,format,true);if(parsed.isValid())return parsed.format('YYYY-MM-DD');}
 throw Error('Data della daily note non riconosciuta. Aggiungi «date: YYYY-MM-DD» al blocco TEMPVS.');
}
// Parse only top-level fences; never interpret an example inside another code fence.
const dailyLanguage=/^(tempvs|tempus)$/i;
export function physicalDailyBlocks(markdown,includeUnclosed=false,language=dailyLanguage){
 const lines=markdown.match(/[^\n]*\n|[^\n]+$/g)||[];let fence=null,offset=0;const blocks=[];
 for(let i=0;i<lines.length;i++){
  const line=lines[i].replace(/\r?\n$/,'');
  if(!fence){
   const match=line.match(/^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/);
   if(match){
    const header=language===dailyLanguage && /^(?:tempvs|tempus)\s+@([^=@]+?)(?:\s*=\s*(\d+(?:[.,]\d+)?[hms]))?(?:\s+(-\d+(?:[.,]\d+)?[hms]))?$/i.exec(match[2].trim());
    const heading=header?(header[2]?header[1].trim()+' = '+header[2]:'@'+header[1].trim())+(header[3]?' '+header[3]:''):null;
    fence={heading,char:match[1][0],length:match[1].length,start:offset+lines[i].length,line:i,isTempvs:!!header||language.test(match[2].trim())};}
  }else if(new RegExp('^ {0,3}'+fence.char+'{'+fence.length+',}\\s*$').test(line)){
   if(fence.isTempvs)blocks.push({heading:fence.heading,start:fence.start,end:offset,lineStart:fence.line,source:markdown.slice(fence.start,offset).replace(/\r?\n$/,'')});
   fence=null;
  }
  offset+=lines[i].length;
 }
 if(includeUnclosed&&fence?.isTempvs)blocks.push({heading:fence.heading,start:fence.start,unclosed:true,end:markdown.length,lineStart:fence.line,source:markdown.slice(fence.start)});
 return blocks;
}
// The planning engine binds one agenda per day. Preserve physical offsets for edits.
export function findDailyBlocks(markdown,includeUnclosed=false,language=dailyLanguage){
 const blocks=physicalDailyBlocks(markdown,includeUnclosed,language);
 const scoped=blocks.filter(block=>block.heading && !block.unclosed);
 if(!scoped.length)return blocks;
 const legacy=blocks.filter(block=>!block.heading && !block.unclosed && !isLedgerSource(block.source));
 if(legacy.length>1)return blocks;
 const parts=[...legacy,...scoped];
 const source=parts.map(part=>part.heading?[part.heading,part.source].join('\n'):part.source).join('\n');
 return [{...parts[0],parts,source},...blocks.filter(block=>!parts.includes(block))];
}
export function replaceDailyBlock(markdown,block,source){
 if(block.parts){
  const lines=source.replace(/\r\n/g,'\n').split('\n');
  let cursor=0;
  const edits=[];
  for(const [index,part] of block.parts.entries()){
   if(part.heading && lines[cursor++]!==part.heading)throw Error('Modifica il budget nell’intestazione del blocco TEMPVS.');
   const next=block.parts[index+1];
   const end=next?lines.indexOf(next.heading,cursor):lines.length;
   if(end<cursor)throw Error('Le intestazioni delle aree TEMPVS sono cambiate.');
   const body=lines.slice(cursor,end).join('\n');
   if(body!==part.source.replace(/\r\n/g,'\n'))edits.push({part,body});
   cursor=end;
  }
  for(const {part,body} of edits.sort((a,b)=>b.part.start-a.part.start))markdown=replaceDailyBlock(markdown,part,body);
  return markdown;
 }
 const raw=markdown.slice(block.start,block.end);
 const logical=source.replace(/\r\n/g,'\n');
 // A no-op must be byte-identical, including an empty fence and mixed EOLs.
 if(logical===block.source.replace(/\r\n/g,'\n'))return markdown;
 // New lines inherit the physical block's own ending, not a remote line in
 // the note. Keep the unchanged prefix/suffix of a closed block verbatim.
 const newline=(raw.match(/\r?\n$/)||markdown.slice(0,block.start).match(/\r?\n$/))?.[0]||'\n';
 const previous=raw.match(/[^\n]*\n|[^\n]+$/g)||[];
 const next=logical.split('\n');
 const text=line=>line.replace(/\r?\n$/,'');
 let first=0,last=0;
 if(!block.unclosed){
  while(first<previous.length&&first<next.length&&text(previous[first])===next[first])first++;
  while(last<previous.length-first&&last<next.length-first&&text(previous[previous.length-1-last])===next[next.length-1-last])last++;
 }
 const replacement=previous.slice(0,first).join('')+
  next.slice(first,next.length-last).map(line=>line+newline).join('')+
  (last?previous.slice(-last).join(''):'');
 return markdown.slice(0,block.start)+replacement+markdown.slice(block.end);
}
export function parseDailySource(source,areas){
 blockIdentity(source);explicitDay(source);
 const requests=[];const used=new Set();
 for(const [index,line] of source.split(/\r?\n/).entries()){
  if(isReminder(line)||!line.trim()||blockPattern.test(line)||datePattern.test(line))continue;
  try{
   const metadata=line.match(rowPattern),raw=metadata?line.slice(0,metadata.index):line;
   const linkedNotes=noteLinks(raw.match(/\[\[[^\]\n]+\]\]/g)?.join(' ')||'');
   const planning=raw.replace(/\[\[[^\]\n]+\]\]/g,'').trim();
   if(/\[\[|\]\]/.test(planning))throw Error('Collegamento nota non valido: usa [[nota|titolo]].');
   const nextDay=/\s+\+1d\s*$/i.test(planning),input=planning.replace(/\s+\+1d\s*$/i,'');
   const rows=parseQuick(expandRange(input),areas);
   const id=metadata?decodeURIComponent(metadata[1]):null;
   if(id&&(used.has(id)||rows.length!==1))throw Error('Ogni identificativo deve riferirsi a una sola sessione, senza duplicati.');
   if(id)used.add(id);
   for(const row of rows){
    if(!row.start)throw Error('Indica una fascia +HH:MM-HH:MM oppure un inizio +HH:MM.');
    const dayOffset=(row.dayOffset||0)+Number(nextDay?1:metadata?.[2]||0);
    if(dayOffset>1)throw Error('La sessione deve iniziare nella giornata della nota o in quella successiva.');
    requests.push({...row,linkedNotes,sourceRow:index,...(id?{sessionId:id}:{}),...(dayOffset?{dayOffset}:{})});
   }
  }catch(error){throw Error('Riga '+(index+1)+': '+error.message.replace(/^Riga 1: /,''));}
 }
 return requests;
}
const dayAfter=day=>{const d=new Date(day+'T12:00:00');d.setDate(d.getDate()+1);return localDateString(d);};
export const planningKey=session=>JSON.stringify([session.id,session.areaId,session.area,session.title,session.date,session.start,session.end,session.workMinutes,session.breakEnabled,session.customBreakMinutes,session.cycleMinutes,session.noteBlockId,session.linkedNotes,session.members,session.cycleAttributions,session.locked,Boolean(session.finished),session.timerStartedAt,session.timerEndsAt,session.manualRecordedAt,Boolean(session.manualSuperseded),Boolean(session.dailyRetired)]);
export const archivePlanningKey=state=>JSON.stringify({sessions:state.sessions.map(planningKey),defaults:state.defaults});
export const isLocked=(session,now=new Date())=>session.finished||session.actualSeconds>0||session.timerStartedAt||sessionBounds(session).start<=now;
export function daySessions(state,date,blockId){
 return state.sessions.filter(s=>!s.manualSuperseded&&!s.dailyRetired&&(s.date===date||(blockId&&s.noteBlockId===blockId))).sort((a,b)=>sessionBounds(a).start-sessionBounds(b).start);
}
// Keep identifiers in plugin data, never in the user's planning field.
export function serializeDailyPlan(sessions,date,source=""){
 const timeFirst=source.split(/\r?\n/).some(usesTimeRange);
 const short=source.split(/\r?\n/).some(line=>expandRange(line.trim())!==line.trim());
 const groups=[];
 for(const s of [...sessions].sort((a,b)=>sessionBounds(a).start-sessionBounds(b).start)){
  if(s.date!==date&&s.date!==dayAfter(date))throw Error('Una sessione collegata è stata spostata fuori dalla giornata della nota.');
  const bounds=sessionBounds(s),gross=Math.round((bounds.end-bounds.start)/60000);
  const key=JSON.stringify([s.areaId,s.area||s.title,gross,s.workMinutes,s.breakEnabled,s.customBreakMinutes,s.cycleMinutes,s.linkedNotes||[]]);
  const last=groups.at(-1);
  if(last&&last.key===key&&+last.until===+bounds.start&&s.date===last.date&&+bounds.end-last.from<86400000){last.end=s.end;last.until=bounds.end;}
  else groups.push({key,linkedNotes:s.linkedNotes||[],date:s.date,area:s.area||s.title,start:s.start,end:s.end,gross,from:+bounds.start,until:bounds.end});
 }
 const rows=groups.map(g=>(g.gross===1440?`${g.area} @1440m +${g.start}`:timeFirst?`${g.start}-${g.end} ${g.gross}m ${g.area}`:`${g.area} ${short?"":"+"}${g.start}-${g.end} ${short?"":"-"}${g.gross}m`)+g.linkedNotes.map(n=>' [['+n.path+(n.label&&n.label!==n.path?'|'+n.label:'')+']]').join('')+(g.date!==date?' +1d':''));
 for(const [index,line] of source.split(/\r?\n/).entries())if(isReminder(line))rows.splice(Math.min(index,rows.length),0,line);
 return rows.join('\n');
}
// Compare source rows before expanding ranges: correcting one range must update
// its original sessions, while removing a historical row still preserves history.
function rowChanges(source,previousSource,areas,owned,date){
 if(previousSource===undefined)return {byRequest:new Map(),changedRows:new Set(),previousByRow:new Map(),addedRows:new Set()};
 const previous=parseDailySource(previousSource,areas),next=parseDailySource(source,areas);
 const group=(_text,requests)=>[...new Set(requests.map(r=>r.sourceRow))].map(row=>{const items=requests.filter(r=>r.sourceRow===row);return {row,text:JSON.stringify(items.map(r=>[r.areaId||r.area,r.minutes,r.start,r.dayOffset||0,r.cycleMinutes??null,r.focusMinutes??null,r.customBreakMinutes??null])),requests:items};});
 const before=group(previousSource,previous),after=group(source,next),matched=new Set(),remaining=[];
 for(const current of after){const index=before.findIndex((old,i)=>!matched.has(i)&&old.text===current.text);if(index>=0)matched.add(index);else remaining.push(current);}
 const old=before.filter((_,i)=>!matched.has(i)),byRequest=new Map(),changedRows=new Set(),previousByRow=new Map(),addedRows=new Set(remaining.map(r=>r.row));
 // Pair edited rows in their original order; extra removed rows retain history.
 for(let i=0;i<Math.min(old.length,remaining.length);i++){
  changedRows.add(remaining[i].row);
  const ids=old[i].requests.map(r=>owned.find(s=>!s.manualSuperseded&&!s.dailyRetired&&s.date===(r.dayOffset?dayAfter(date):date)&&s.start===r.start&&(s.areaId?s.areaId===r.areaId:s.area===r.area)&&Math.round((sessionBounds(s).end-sessionBounds(s).start)/60000)===r.minutes)?.id);
  previousByRow.set(remaining[i].row,ids.filter(Boolean));
  remaining[i].requests.forEach((r,index)=>{if(ids[index])byRequest.set(r,ids[index]);});
 }
 // Requests are parsed again by the caller; use source row and position as keys.
 const indexed=new Map();for(const [request,id] of byRequest)indexed.set(request.sourceRow+':'+next.filter(r=>r.sourceRow===request.sourceRow).indexOf(request),id);
 return {byRequest:indexed,changedRows,previousByRow,addedRows};
}
export function recordedFocusSeconds(session,until=new Date()){
 const bounds=sessionBounds(session);let at=+bounds.start,total=0,end=Math.min(+bounds.end,+until);
 while(at<end){const phase=getPhase(session,new Date(at)),next=Math.min(end,+phase.end);if(next<=at)break;if(phase.kind==='work')total+=(next-at)/1000;at=next;}
 return total;
}
function manualRecord(session,now){
 const result={...session,actualSeconds:recordedFocusSeconds(session,now),actualSource:'manual',manualRecordedAt:now.toISOString()};
 result.finished=sessionBounds(session).end<=now;
 return result;
}
function originalRecord(session){
 if(session.manualOriginal)return session.manualOriginal;
 const {manualOriginal,...original}=session;return JSON.parse(JSON.stringify(original));
}
function correctNoteWork(previous,seconds){
 const work=previous?.noteWork||{},total=Object.values(work).reduce((n,s)=>n+s,0);
 if(total>0){const baseline=Math.max(previous.actualSeconds||0,total);return Object.fromEntries(Object.entries(work).map(([id,s])=>[id,s*seconds/baseline]));}
 return previous?.noteEstimateId?{[previous.noteEstimateId]:seconds}:{};
}
// Compare source-owned fields, not source positions or object key ordering.
const replayFields=['areaId','area','date','start','minutes','planned','completed','completedSeconds','linkedNotes','members','locked','continuous','pauseMode','actualWorkSeconds','cycleAttributions','resourceOrder','focusMinutes','customBreakMinutes','cycleMinutes'];
const replayValue=value=>Array.isArray(value)?value.map(replayValue):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>[k,replayValue(value[k])])):value;
export const replayKey=row=>JSON.stringify([...replayFields.map(key=>replayValue(row[key])),...(row.resourceSequence?[replayValue(row.resourceSequence)]:[])]);
// Explicit writers authorize only their own record changes; automatic replay has no exception.
export function assertRegisterReplaySafe(state,proposal,now=new Date()){
 const registered=new Set(state.history.filter(h=>h.registerBlock===proposal.blockId).map(h=>h.sessionId));
 const preserved=new Set(),completions=new Map(proposal.registerCompletions||[]);
 const edit=proposal.registerEdit;
 const corrections=new Set(proposal.registerCorrectionIds||[]);
 if(edit?.kind==='resource'){
  const previous=state.history.filter(r=>r.registerBlock===proposal.blockId);
  const old=previous.find(r=>r.sessionId===edit.id);
  if(!old?.planned||replayKey(old)!==edit.before||proposal.records?.length!==previous.length||
     completions.size||corrections.size)throw Error('La sequenza da modificare è cambiata.');
  for(const row of previous){
   const next=proposal.records.find(r=>r.sessionId===row.sessionId);
   const adapted=edit.adapt?{members:undefined,locked:undefined,continuous:undefined,
    pauseMode:row.visibleNoBreak?'off':undefined,resourceOrder:undefined}:{};
   const expected=row===old?{...row,...adapted,resourceSequence:edit.next,linkedNotes:edit.next.resources.map(r=>r.note)}:row;
   if(!next||replayKey(next)!==replayKey(expected))throw Error('La modifica altererebbe altre proprietà della sessione.');
  }
 }
 if(edit?.kind==='elastic'){
  const previous=state.history.filter(h=>h.registerBlock===proposal.blockId);
  const old=previous.find(r=>r.sessionId===edit.id);
  if(!old||replayKey(old)!==edit.before||completions.size||corrections.size||!proposal.records||proposal.records.length!==previous.length)
   throw Error('La sessione da estendere è cambiata.');
  const changes=elasticChanges(state,proposal.blockId,edit.id,edit.seconds,edit.at);
  for(const row of previous){
   const next=proposal.records.find(r=>r.sessionId===row.sessionId),change=changes.get(row.sessionId);
   if(!next||replayKey(next)!==replayKey(change?expectedElasticRow(row,change):row)||Boolean(next.visibleNoBreak)!==Boolean(row.visibleNoBreak))
    throw Error('L’estensione modificherebbe un’altra riga o le sue associazioni.');
   if(change){
    const s=proposal.sessions.find(s=>s.id===row.sessionId),bounds=s&&sessionBounds(s);
    if(!bounds||+bounds.start!==change.start||+bounds.end!==change.end)throw Error('Orari dell’estensione non corrispondenti.');
   }else{
    const before=state.sessions.find(s=>s.id===row.sessionId),after=proposal.sessions.find(s=>s.id===row.sessionId);
    if(before&&after&&+sessionBounds(before).start===+sessionBounds(after).start&&+sessionBounds(before).end===+sessionBounds(after).end)preserved.add(row.sessionId);
   }
  }
  return preserved;
 }
 // Explicit text replay is authoritative. A live, unchanged session keeps
 // its timer observations; a changed or removed slot has no residual credit.
 if(proposal.sourceAuthority&&!edit&&!completions.size&&!corrections.size){
  for(const old of state.sessions){
   const next=proposal.sessions.find(s=>s.id===old.id);
   const before=state.history.find(r=>r.sessionId===old.id&&r.registerBlock===proposal.blockId);
   const after=proposal.records?.find(r=>r.sessionId===old.id);
   if(old.nativeRoutine?.at&&!old.finished&&before?.planned&&
      (!after?.nativeRoutine||after.nativeRoutine.path!==before.nativeRoutine.path||
       !next||+sessionBounds(next).start!==+sessionBounds(old).start||
       !after.nativeRoutine.at||after.nativeRoutine.at<before.nativeRoutine.at||
       after.nativeRoutine.results.length<before.nativeRoutine.results.length||
       before.nativeRoutine.results.some((step,i)=>JSON.stringify(step)!==JSON.stringify(after.nativeRoutine.results[i]))))
    throw Error('Routine in corso: conserva collegamento, inizio e consuntivo nella daily.');
   if(old.resourceClock&&!old.finished&&before?.planned&&
      (!after||!next||replayKey(before)!==replayKey(after)))
    throw Error('La sequenza è in corso: concludi o cambia risorsa dal pannello TEMPVS.');
   if(!before||!after||!next||!proposal.retainObservationIds?.includes(old.id))continue;
   if(replayKey(before)===replayKey(after)&&!after.completed&&+sessionBounds(old).start===+sessionBounds(next).start&&+sessionBounds(old).end===+sessionBounds(next).end)preserved.add(old.id);
  }
  return preserved;
 }
 if(corrections.size&&registered.size){
  if(!proposal.records||[...corrections].some(id=>!registered.has(id)))throw Error('La rettifica non corrisponde alle sessioni selezionate.');
  const previous=state.history.filter(r=>r.registerBlock===proposal.blockId);
  if(previous.some(old=>!corrections.has(old.sessionId)&&!proposal.records.some(next=>next.sessionId===old.sessionId&&replayKey(old)===replayKey(next)))||
     proposal.records.some(next=>!registered.has(next.sessionId)))throw Error('La rettifica altererebbe un’altra sessione TEMPVS.');
 }
 if(edit&&edit.kind!=='resource'){
  const previous=state.history.filter(h=>h.registerBlock===proposal.blockId);
  const old=previous.find(h=>h.sessionId===edit.id),live=state.sessions.find(s=>s.id===edit.id);
  if(!old?.planned||!live||live.finished||live.completed||replayKey(old)!==edit.before)
   throw Error('La sessione selezionata è cambiata.');
  if(!Array.isArray(edit.parts)||!edit.parts.length||!proposal.records)throw Error('Operazione esplicita non valida.');
  const parts=edit.parts.map(id=>proposal.sessions.find(s=>s.id===id));
  const rows=edit.parts.map(id=>proposal.records?.find(r=>r.sessionId===id));
  if(parts.some(s=>!s)||rows.some(r=>!r?.planned||r.areaId!==old.areaId)||edit.parts[0]!==edit.id||
     new Set(edit.parts).size!==edit.parts.length||edit.parts.slice(1).some(id=>state.sessions.some(s=>s.id===id)||state.history.some(r=>r.sessionId===id)))
   throw Error('La modifica non corrisponde alla sessione selezionata.');
  const original=sessionBounds(live),bounds=parts.map(sessionBounds);
  if(+bounds[0].start!==+original.start||+bounds.at(-1).end!==+original.end||
     bounds.some((v,i)=>+v.end<=+v.start||i&&+v.start!==+bounds[i-1].end))
   throw Error('La modifica altererebbe la fascia originale.');
  if(edit.kind==='attribution'){
   const next=parts[0],phase=getPhase(live,now);
   if(!Number.isSafeInteger(edit.work)||edit.work<=0||phase.kind!=='break'||+phase.end!==edit.until||parts.length!==1||next.breakEnabled!==live.breakEnabled||next.workMinutes!==live.workMinutes||next.customBreakMinutes!==live.customBreakMinutes||
      Math.floor(live.actualSeconds||0)<edit.work||live.paused||+now>=edit.until)
    throw Error('La pausa o il consuntivo è cambiato.');
  }else if(edit.kind==='routine-start'){
   const next=parts[0],r=rows[0],members=r.members||[];
   if(parts.length!==1||old.locked||old.conflict||old.continuous||old.members?.length||old.linkedNotes?.length!==1||
      old.actualWorkSeconds!==undefined||old.cycleAttributions!==undefined||
      !Number.isFinite(edit.at)||edit.at<+original.start||edit.at>=+original.end||
      +now<+original.start||+now-+original.start>15000||+now>=+original.end||live.paused||live.actualSeconds>0||
      !r.continuous||r.pauseMode!=='off'||next.breakEnabled!==false||!members.length||
      members.some(m=>m.noBreak!==true||!Number.isSafeInteger(m.seconds)||m.seconds<=0)||
      replayKey(r)!==replayKey({...old,members,locked:Boolean(old.locked),continuous:true,pauseMode:'off'}))
    throw Error('Avvio della routine non verificabile: la fascia o le task sono cambiate.');
  }else if(edit.kind!=='split'||parts.length<2)throw Error('Operazione esplicita non valida.');
  else if(old.actualWorkSeconds!==undefined||old.cycleAttributions!==undefined||(old.members||[]).some(m=>m.actualSeconds!==undefined))
   throw Error('La sessione contiene attribuzioni effettive: la divisione non può conservarle senza ambiguità.');
  if(proposal.records.length!==previous.length+parts.length-1||previous.some(h=>h.sessionId!==edit.id&&
    !proposal.records.some(n=>n.sessionId===h.sessionId&&replayKey(n)===replayKey(h))))
   throw Error('La modifica altererebbe un’altra sessione TEMPVS.');
 }
 // Writers that only plan future work must not rewrite a historical credit,
 // including records whose materialized timer is no longer in the archive.
 if(proposal.preserveRegisterHistory||completions.size){
  for(const old of state.history.filter(h=>h.registerBlock===proposal.blockId&&h.completed&&!corrections.has(h.sessionId))){
   const next=proposal.records?.find(r=>r.sessionId===old.sessionId);
   if(!next?.completed||replayKey(old)!==replayKey(next))throw Error('La pianificazione modificherebbe un consuntivo TEMPVS non selezionato.');
  }
 }
 // Explicit completion authorizes only the selected planned records.
 if(completions.size){
  const previous=state.history.filter(r=>r.registerBlock===proposal.blockId);
  if(!proposal.records||proposal.records.length!==previous.length||
     previous.some(r=>!proposal.records.some(n=>n.sessionId===r.sessionId)))
   throw Error('La registrazione cambierebbe gli identificativi delle sessioni.');
  for(const [id,seconds] of completions){
   const before=previous.find(r=>r.sessionId===id),after=proposal.records.find(r=>r.sessionId===id);
   const live=state.sessions.find(s=>s.id===id),next=proposal.sessions.find(s=>s.id===id);
   if(!before?.planned||!after?.completed||after.planned||after.completedSeconds!==seconds||
      !live||!next||before.areaId!==after.areaId||
      +sessionBounds(live).start!==+sessionBounds(next).start||+sessionBounds(live).end!==+sessionBounds(next).end)
    throw Error('La sessione selezionata per la registrazione è cambiata.');
  }
 }
 if(!proposal.records&&!registered.size)return preserved;
 for(const old of state.sessions){
  const record=proposal.records?.find(r=>r.sessionId===old.id);
  if((old.noteBlockId!==proposal.blockId&&!registered.has(old.id)&&!record)||old.dailyRetired||old.manualSuperseded)continue;
  if(completions.has(old.id)||edit?.id===old.id)continue;
  const before=sessionBounds(old);
  const next=proposal.sessions.find(s=>s.id===old.id);
  const after=next&&sessionBounds(next);
  const previous=state.history.find(r=>r.sessionId===old.id&&r.registerBlock===proposal.blockId);
  // Natural passage of time is not a retrospective manual correction.
  if(proposal.dailyAuthority&&record?.elapsedFromDaily&&previous?.planned&&next&&proposal.retainObservationIds?.includes(old.id)&&+before.start===+after.start&&+before.end===+after.end)continue;
  // A finished timer can still be waiting for its planned row to be
  // written as done. Keep its measured state until the completion writer
  // succeeds; automatic replay must not silently replace that pending row.
  if(old.finished&&!old.completed&&(previous?.planned||old.registerPlanned)){
   if(!previous?.planned||!record?.planned||!after||+before.start!==+after.start||+before.end!==+after.end||replayKey(previous)!==replayKey(record))
    throw Error('Una sessione TEMPVS è terminata ed è in attesa di registrazione: ripristina la riga originale prima di sincronizzare.');
   preserved.add(old.id);
   continue;
  }
  // An unchanged completed row is not a retrospective correction.
  if(old.finished||old.completed){
   if(previous?.completed&&record?.completed&&after&&+before.start===+after.start&&+before.end===+after.end&&replayKey(previous)===replayKey(record))preserved.add(old.id);
   else if(completions.size&&previous?.completed)throw Error('La registrazione modificherebbe un altro consuntivo TEMPVS.');
   continue;
  }
  if(!(old.resourceClock||old.paused||old.actualSeconds>0||(+before.start<=+now&&+now<+before.end)))continue;
  if(!next||!record||+before.start!==+after.start||+before.end!==+after.end)
   throw Error('Una sessione TEMPVS è in corso: non rimuovere o modificare la sua fascia durante la sincronizzazione.');
  if(!previous)throw Error('Una sessione TEMPVS è in corso: impossibile riconciliare il timer senza il suo precedente record.');
  if(replayKey(previous)!==replayKey(record))
   throw Error('Una sessione TEMPVS è in corso: non modificare le associazioni, le pause o i consuntivi tramite la sincronizzazione.');
  // Identical source semantics: keep fields not represented by the writer.
  preserved.add(old.id);
 }
 return preserved;
}

export function prepareDailyPlan({source,date,blockId,state,previousSource,protectedBlockIds,protectRegisterReplay=false,preserveRegisterHistory=false,registerCompletions=[],registerEdit,registerCorrectionIds=[],candidateGrammar,deferRegisterProtection=false,keepHeadingOpen,dailyAuthority=DAILY_AUTHORITY,sourceAuthority=false,now=new Date(),id=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)}){
 // Only a dedicated, side-effect-free edit preflight may defer the gate.
 // Its caller supplies the explicit edit descriptor to commit, which
 // reparses and verifies again before any mutation.
 candidateGrammar ??= PILOT_PROFILE;
 if(candidateGrammar&&!deferRegisterProtection){protectRegisterReplay=true;preserveRegisterHistory=!sourceAuthority;}
 if(sourceAuthority)protectRegisterReplay=true;
 if(!validDay(date))throw Error('Data non valida.');
 for(const [index,line] of source.split(/\r?\n/).entries()){
  if(!isReminder(line)&&/\[\[/.test(bareSessionRow(line))&&!completionOfLine(line)&&!(isCanonicalDaily(source)&&/^\s*\+/.test(line)))throw Error('Riga '+(index+1)+': le sessioni appartengono soltanto alle aree; rimuovi il collegamento.');
 }
 const areas=state.defaults.simple.areas;
 const register=isRegister(source,areas)||(!source.split(/\r?\n/).some(line=>line.trim()&&!isReminder(line)&&!datePattern.test(line)&&!blockPattern.test(line))&&isRegister(previousSource,areas));
 if(register){
  blockIdentity(source);explicitDay(source);
  const proposal={...registerPlan({source,date,blockId,state,id,planningKey:archivePlanningKey(state),candidateGrammar,dailyAuthority,sourceAuthority,keepHeadingOpen,now}),previousSource,protectedBlockIds,protectRegisterReplay,preserveRegisterHistory,registerCompletions,registerEdit,registerCorrectionIds,candidateGrammar,dailyAuthority,sourceAuthority,authorityNow:now};
  if(protectRegisterReplay)assertRegisterReplaySafe(state,proposal,now);
  return proposal;
 }
 const requests=parseDailySource(source,areas),owned=state.sessions.filter(s=>s.noteBlockId===blockId);
 const protectedBlocks=protectedBlockIds===undefined?null:new Set(protectedBlockIds);
 const foreign=s=>s.noteBlockId&&s.noteBlockId!==blockId&&(protectedBlocks===null||protectedBlocks.has(s.noteBlockId));
 const changes=rowChanges(source,isRegister(previousSource,areas)?undefined:previousSource,areas,owned,date),positions=new Map();
 const candidates=[],claimed=new Set(),correctionIds=[],correctedRows=new Set();
 for(const request of requests){
  const dateOf=request.dayOffset?dayAfter(date):date,start=dateTime(dateOf,request.start),elapsed=start<=now;
  const position=positions.get(request.sourceRow)||0;positions.set(request.sourceRow,position+1);
  let existing=request.sessionId?state.sessions.find(s=>s.id===request.sessionId):null;
  if(request.sessionId&&!existing){
   if(state.syncDeleted?.sessions?.includes(request.sessionId))throw Error('La nota contiene una sessione eliminata dal plugin. Aggiorna prima il blocco dalle sessioni.');
   throw Error('Identificativo sessione non presente nel plugin. Rimuovi il commento identificativo per creare una nuova sessione.');
  }
  const exact=s=>s.date===dateOf&&s.start===request.start&&(s.areaId?s.areaId===request.areaId:s.area===request.area)&&Math.round((sessionBounds(s).end-sessionBounds(s).start)/60000)===request.minutes;
  if(!existing&&elapsed){const matched=changes.byRequest.get(request.sourceRow+':'+position);existing=owned.find(s=>s.id===matched&&!claimed.has(s.id));}
  if(!existing)existing=state.sessions.find(s=>!claimed.has(s.id)&&!s.manualSuperseded&&!s.dailyRetired&&!foreign(s)&&exact(s));
  if(existing&&foreign(existing))throw Error('Una sessione appartiene già a un altro blocco TEMPVS.');
  if(existing&&claimed.has(existing.id))throw Error('La stessa sessione compare due volte nel blocco.');
  request.linkedNotes=[];
  const samePause=existing&&(!request.cycleMinutes||request.rangeSession||request.cycleMinutes===existing.cycleMinutes)&&(request.focusMinutes===undefined||request.focusMinutes===existing.workMinutes)&&(request.customBreakMinutes===undefined||request.customBreakMinutes===existing.customBreakMinutes);
  const correction=elapsed&&(!existing||!exact(existing)||!samePause||changes.changedRows.has(request.sourceRow)||changes.addedRows.has(request.sourceRow));
  if(existing&&isLocked(existing,now)&&!correction&&exact(existing)&&samePause){candidates.push({...existing,noteBlockId:blockId,linkedNotes:request.linkedNotes,noteEstimateId:undefined});claimed.add(existing.id);continue;}
  // Retrospective reservations are allowed only here; future planning elsewhere
  // continues to reject past starts. The timer still uses the corrected bounds.
  const result=planSessions([request],[],[],state.defaults,new Date(Math.min(+now,+start)),()=>existing?.id||id(),date);
  let session=result.sessions[0];
  if(existing){
   session={...existing,...session};
   if(request.cycleMinutes!==undefined)delete session.customBreakMinutes;
   if(request.focusMinutes!==undefined||request.customBreakMinutes!==undefined)delete session.cycleMinutes;
   if(request.cycleMinutes===undefined&&request.focusMinutes===undefined&&request.customBreakMinutes===undefined){for(const key of ['workMinutes','breakEnabled','cycleMinutes','customBreakMinutes'])if(existing[key]!==undefined)session[key]=existing[key];}
   // Otherwise sessionBounds would continue reading the old immediate timer.
   if(!exact(existing)||correction){delete session.timerStartedAt;delete session.timerEndsAt;}
  }
  delete session.dailyRetired;session.noteBlockId=blockId;session.linkedNotes=request.linkedNotes;delete session.noteEstimateId;
  if(correction){delete session.manualSuperseded;session=manualRecord(session,now);if(existing)session.manualOriginal=originalRecord(existing);correctionIds.push(session.id);correctedRows.add(request.sourceRow);}
  candidates.push(session);claimed.add(session.id);
 }
 // Validate the note against itself before reconciling any archived reservation.
 if(hasSessionOverlaps(candidates))throw Error('Le righe della nota si sovrappongono tra loro.');
 const intersects=s=>candidates.some(c=>sessionsOverlap(s,c));
 const omitted=state.sessions.filter(s=>!claimed.has(s.id)&&!foreign(s)&&(s.noteBlockId===blockId||s.date===date||intersects(s)));
 const previousCorrected=new Set([...correctedRows].flatMap(row=>changes.previousByRow.get(row)||[]));
 const superseded=omitted.filter(s=>isLocked(s,now)&&(previousCorrected.has(s.id)||intersects(s)||s.manualSuperseded)&&(!s.dailyRetired&&!s.manualSuperseded||s.actualSeconds>0||Object.values(s.noteWork||{}).some(n=>n>0)));
 const retainedIds=omitted.filter(s=>isLocked(s,now)).map(s=>s.id);
 const retireIds=omitted.filter(s=>(!s.dailyRetired||!s.finished||s.paused)&&isLocked(s,now)).map(s=>s.id);
 const removed=omitted.filter(s=>!isLocked(s,now));
 const reconciled=new Set(omitted.map(s=>s.id));
 const other=state.sessions.filter(s=>!claimed.has(s.id)&&!removed.some(r=>r.id===s.id)&&!superseded.some(r=>r.id===s.id));
 // Only a reservation belonging to another real daily note can prevent replacement.
 // Old/hidden sessions of this day are archive data, never competing instructions.
 const conflict=state.sessions.find(s=>!claimed.has(s.id)&&!reconciled.has(s.id)&&!s.dailyRetired&&!s.manualSuperseded&&intersects(s));
 if(conflict)throw Error('Un intervallo appartiene a un’altra nota giornaliera collegata. Correggi anche quella nota.');
 normalizeArchive({...state,sessions:[...other,...candidates]});
 const proposal={date,blockId,sessions:candidates,correctionIds,supersededIds:superseded.map(s=>s.id),retainedIds,retireIds,removeIds:removed.map(s=>s.id),unusedMinutes:requests.reduce((n,r)=>n+(r.unusedMinutes||0),0),planningKey:archivePlanningKey(state),recordedAt:now.toISOString(),source,previousSource,protectedBlockIds,protectRegisterReplay,preserveRegisterHistory,registerCompletions,registerEdit,registerCorrectionIds};
 if(protectRegisterReplay)assertRegisterReplaySafe(state,proposal,now);
 return proposal;
}
export function applyDailyPlan(state,proposal){
 const preserved=proposal.protectRegisterReplay?assertRegisterReplaySafe(state,proposal):undefined;
 if(proposal.records){applyRegister(state,proposal,preserved);return;}
 const oldRecords=state.history.filter(h=>h.registerBlock===proposal.blockId);
 if(oldRecords.length){
  state.history=state.history.filter(h=>h.registerBlock!==proposal.blockId);
  state.syncDeleted.history=[...new Set([...(state.syncDeleted.history||[]),...oldRecords.map(h=>h.sessionId)])];
 }
 const corrected=new Set(proposal.correctionIds||[]),affected=new Set([...proposal.sessions.map(s=>s.id),...proposal.removeIds]),current=new Map(state.sessions.map(s=>[s.id,s]));
 state.sessions=state.sessions.filter(s=>!affected.has(s.id)).concat(proposal.sessions.map(s=>{
  const previous=current.get(s.id);
  if(corrected.has(s.id))return {...s,noteWork:correctNoteWork(previous||s,s.actualSeconds),...(previous?{manualOriginal:originalRecord(previous),paused:previous.paused}:{})};
  return {...s,...(previous?{actualSeconds:previous.actualSeconds||0,...(previous.noteWork?{noteWork:previous.noteWork}:{}),paused:previous.paused}:{})};
 }));
 for(const session of state.sessions)if(proposal.retireIds?.includes(session.id)){
  const {dailyOriginal,...snapshot}=session;
  session.dailyOriginal=dailyOriginal||JSON.parse(JSON.stringify(snapshot));
  session.dailyRetired=true;session.finished=true;session.paused=false;
 }
 for(const session of state.sessions)if(proposal.supersededIds?.includes(session.id))Object.assign(session,{manualOriginal:originalRecord(session),actualSeconds:0,noteWork:{},finished:true,manualSuperseded:true,manualRecordedAt:proposal.recordedAt,actualSource:'manual'});
 const historical=new Map(state.sessions.filter(s=>corrected.has(s.id)||proposal.supersededIds?.includes(s.id)).map(s=>[s.id,s]));
 state.history=state.history.map(h=>{const s=historical.get(h.sessionId);return s?{...h,title:s.title,date:s.date,area:s.area,areaId:s.areaId,minutes:s.actualSeconds/60,measured:true,actualSource:'manual',noteWork:s.noteWork}:h;});
 state.syncDeleted.sessions=[...new Set([...state.syncDeleted.sessions,...proposal.removeIds])];
}

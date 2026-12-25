import {readRun,measuredMs} from './native-routine.js';
import {headingTiming,validateCycles} from './cycle-attribution.js';
import {fileCredits,recordedShares,pausePolicy,validateSequence} from './shared-sessions.js';
import {isReminder,preciseClock} from './plain-syntax.js';
import {grossCycle} from '../core/tempo-simple.js';
import {noteLinks} from './notes-integration.js';
import {dateTime,localDateString,sessionBounds,hasSessionOverlaps,sessionsOverlap,getPhase} from '../core/tempo-core.js';
import {isAreaRegister,parseAreaRegister} from './area-register.js';

const clock='(?:[01]\\d|2[0-3]):[0-5]\\d';
const header=new RegExp('^(.+?)\\s+@(\\d+(?:[.,]\\d+)?)\\s*([hm])(?:\\s+('+clock+'))?\\s*=\\s*(\\d+)$','i');
const assignment=new RegExp('^-\\s*(?:('+clock+')\\s*)?(\\[\\[[^\\]\\n]+\\]\\])?$');
export const isRegister=(source,areas)=>isAreaRegister(source,areas)||(source||'').split(/\r?\n/).some(line=>
 !isReminder(line)&&/^\s*.+\s+@[\d.,]+\s*[hm]\b.*=\s*\d+\s*$/i.test(line));
const minutesOf=time=>Number(time.slice(0,2))*60+Number(time.slice(3));

export function parseRegister(source,areas){
 const groups=[];
 for(const [index,raw] of source.split(/\r?\n/).entries()){
  const line=raw.trim();
  if(isReminder(line)||!line||/^date:\s*\d{4}-\d\d-\d\d$/i.test(line)||/^<!-- tempvs-block:[\w-]+ -->$/.test(line))continue;
  const fail=message=>{throw Error('Riga '+(index+1)+': '+message);};
  const match=line.match(header);
  if(match){
   const [,name,value,unit,start,countText]=match;
   const area=areas.find(a=>a.name.toLowerCase()===name.trim().toLowerCase());
   if(!area)fail('Area sconosciuta: '+name);
   const minutes=Math.round(Number(value.replace(',','.'))*(unit.toLowerCase()==='h'?60:1)*1e8)/1e8,count=Number(countText);
   if(!Number.isInteger(minutes)||minutes<1||minutes>1440||count<1||count>minutes)fail('Controlla durata e numero di sessioni: occorre almeno un minuto per sessione, entro 24 ore.');
   groups.push({area,minutes,count,start,items:[]});continue;
  }
  const item=line.match(assignment),group=groups.at(-1);
  if(!item||!group)fail('Usa Area @2h 14:00 = 4 oppure - [[Nota]].');
  if(group.items.length>=group.count)fail('Le righe superano il numero di sessioni dichiarate.');
  const links=noteLinks(item[2]);
  if(item[2]&&!links.length)fail('Wikilink non valido.');
  group.items.push({time:item[1],links});
 }
 return groups.flatMap(({area,minutes,count,start,items})=>{
  let cursor=start?minutesOf(start):null;
  return Array.from({length:count},(_,i)=>{
   const duration=Math.floor(minutes/count)+Number(i<minutes%count),item=items[i];
   if(item?.time)cursor=minutesOf(item.time)+(cursor>=1440?1440:0);
   const time=cursor===null?null:String(Math.floor(cursor/60)%24).padStart(2,'0')+':'+String(cursor%60).padStart(2,'0');
   const slot={area:area.name,areaId:area.id,minutes:duration,start:time,dayOffset:cursor>=1440?1:0,linkedNotes:item?.links||[]};
   if(cursor!==null)cursor+=duration;
   return slot;
  });
 });
}

function plannedTimerFields(slot,start,defaults){
 if(!start)return null;
 const cycleMinutes=slot.singleCycle?slot.minutes:slot.cycleMinutes;
 const cycleFocus=slot.singleCycle?slot.minutes*5/6:
  cycleMinutes!==undefined?grossCycle(cycleMinutes).focusMinutes:null;
 const end=new Date(+start+Math.round(slot.minutes*60000));
 const fields=cycleFocus!==null?{cycleMinutes,workMinutes:cycleFocus,breakEnabled:true}:
  {workMinutes:slot.focusMinutes??defaults.workMinutes,breakEnabled:defaults.breakEnabled,
   ...(slot.customBreakMinutes!==undefined?{customBreakMinutes:slot.customBreakMinutes}:{})};
 const policy=pausePolicy(slot);
 if(policy!==undefined){
  fields.breakEnabled=policy;
  if(!policy||slot.customBreakMinutes===0)delete fields.customBreakMinutes;
 }
 return {...fields,timerStartedAt:start.toISOString(),timerEndsAt:end.toISOString()};
}

export function registerPlan({source,date,blockId,state,id,planningKey,candidateGrammar=false,dailyAuthority=false,sourceAuthority=false,keepHeadingOpen,now=new Date()}){
 const areas=state.defaults.simple.areas;
 const {slots,budgets,warnings=[]}=isAreaRegister(source,areas)?parseAreaRegister(source,areas,state.defaults,{candidate:candidateGrammar}):{slots:parseRegister(source,areas),budgets:[]};
 let sessions=[];const records=[],claimed=new Set(),numbered=new Set(),retainObservationIds=[];
 const lines=source.split(/\r?\n/);
 const marked=new Map(),reserved=new Set();
 for(const slot of slots){
  const key=/<!-- tempvs-allocation:slot-([\w-]+) -->\s*$/.exec(lines[slot.sourceRow]||'')?.[1];
  if(!key)continue;
  if(reserved.has(key)||state.history.some(r=>r.sessionId===key&&r.registerBlock!==blockId))throw Error('Identificatore di sessione duplicato nella daily.');
  marked.set(slot,key);reserved.add(key);
 }
 const previous=state.history.filter(h=>h.registerBlock===blockId);
 for(const [index,rawSlot] of slots.entries()){
  let slot=rawSlot;
  const nativeRoutine=readRun(lines[slot.sourceRow]||'');
  if(nativeRoutine){
   if(!slot.canonical||slot.resourceSequence||slot.members||slot.linkedNotes?.length!==1||
      nativeRoutine.end&&nativeRoutine.results.length===0||
      slot.linkedNotes[0].path!==nativeRoutine.path||Boolean(slot.completed)!==Boolean(nativeRoutine.end)||
      slot.completed&&slot.completedSeconds!==Math.round(measuredMs(nativeRoutine)/1000))
     throw Error('Riga della routine incoerente con il consuntivo.');
   slot={...slot,nativeRoutine};
  }
  const day=new Date(date+'T12:00:00');day.setDate(day.getDate()+(slot.dayOffset||0));
  const start=slot.start?new Date(+dateTime(localDateString(day),slot.start)+(slot.offset||0)*1000):null;
  const dayText=localDateString(start||day),startTime=start&&preciseClock(start);
  // A plain elapsed timed row is itself the gross credit, even if Obsidian
  // was closed. Explicit done= remains the user's optional precise correction.
  // Task/cycle attribution with an explicit observed-work contract retains
  // its legacy finalization path; never fabricate measured focus.
  const fields=plannedTimerFields(slot,start,state.defaults);
  const candidate={...fields,date:dayText,area:slot.area,noteBlockId:blockId,linkedNotes:slot.linkedNotes,members:slot.members,cycleAttributions:slot.cycleAttributions,continuous:slot.continuous};
  const heading=slot.linkedNotes?.some(n=>n.path.includes('#')&&!n.path.includes('#^'));
  const sameHeadingClock=s=>s.headingTimer&&!s.completed&&s.noteBlockId===blockId&&s.areaId===slot.areaId&&
   ['timerStartedAt','timerEndsAt','workMinutes','cycleMinutes','customBreakMinutes','breakEnabled'].every(k=>s[k]===fields[k])&&
   JSON.stringify(s.linkedNotes)===JSON.stringify(slot.linkedNotes)&&JSON.stringify(s.members)===JSON.stringify(slot.members);
  const activeHeading=heading&&slot.planned&&start&&!slot.locked&&!slot.members?.length&&
   (state.sessions.some(sameHeadingClock)||keepHeadingOpen?.(candidate));
  const elapsedFromDaily=Boolean(!slot.nativeRoutine&&!slot.resourceSequence&&!activeHeading&&dailyAuthority&&slot.canonical&&slot.planned&&start&&
   +start+Math.round(slot.minutes*60000)<=+now&&!slot.continuous&&slot.actualWorkSeconds===undefined&&slot.cycleAttributions===undefined);
  if(elapsedFromDaily)slot={...slot,planned:false,completed:true,completedSeconds:Math.round(slot.minutes*60)};
  const exact=s=>s.date===dayText&&+sessionBounds(s).start===+start&&s.areaId===slot.areaId&&
   (sessionBounds(s).end-sessionBounds(s).start)===Math.round(slot.minutes*60000);
  const semantic=h=>h&&h.areaId===slot.areaId&&h.date===dayText&&h.start===startTime&&h.minutes===slot.minutes&&
   JSON.stringify(h.resourceSequence??null)===JSON.stringify(slot.resourceSequence??null)&&
   JSON.stringify(h.linkedNotes||[])===JSON.stringify(slot.linkedNotes||[])&&JSON.stringify(h.members||null)===JSON.stringify(slot.members||null)&&
   Boolean(h.locked)===Boolean(slot.locked)&&Boolean(h.continuous)===Boolean(slot.continuous)&&
   (h.pauseMode??null)===(slot.pauseMode??null)&&JSON.stringify(h.cycleAttributions??null)===JSON.stringify(slot.cycleAttributions??null)&&
   (h.cycleMinutes??null)===(slot.singleCycle?slot.minutes:slot.cycleMinutes??null)&&
   (h.focusMinutes??null)===(slot.focusMinutes??null)&&(h.customBreakMinutes??null)===(slot.customBreakMinutes??null);
  const match=slot.start&&state.sessions.find(s=>(!sourceAuthority||semantic(previous.find(h=>h.sessionId===s.id)))&&!s.manualSuperseded&&!s.dailyRetired&&!claimed.has(s.id)&&!reserved.has(s.id)&&
   (!s.noteBlockId||s.noteBlockId===blockId)&&exact(s));
  const sameNote=h=>h.area===slot.area&&(h.linkedNotes?.[0]?.path||'')===(slot.linkedNotes?.[0]?.path||'');
  // During insertion, a neighboring row can have the same area and note.
  const available=h=>h.planned&&!reserved.has(h.sessionId)&&!claimed.has(h.sessionId)&&sameNote(h)&&
   (previous.length===slots.length||h.start===startTime&&h.date===dayText);
  const old=slot.planned?
   previous.find(h=>h.slotIndex===index&&available(h))||previous.find(available):
   previous.find(h=>h.slotIndex===index&&!h.planned);
  const unchanged=sourceAuthority?previous.find(h=>!claimed.has(h.sessionId)&&!reserved.has(h.sessionId)&&semantic(h)):old;
  // The slot grows when a paused routine resumes. Keep its identity even
  // though the previous duration is no longer an exact schedule match.
  const started=slot.nativeRoutine?.at?previous.find(r=>r.nativeRoutine?.at&&
   r.nativeRoutine.path===slot.nativeRoutine.path&&r.date===dayText&&r.start===startTime&&
   !reserved.has(r.sessionId)&&!claimed.has(r.sessionId)):null;
  const sessionId=marked.get(rawSlot)||started?.sessionId||match?.id||(unchanged&&!reserved.has(unchanged.sessionId)&&!claimed.has(unchanged.sessionId)?unchanged.sessionId:id());
  claimed.add(sessionId);
  if(semantic(previous.find(h=>h.sessionId===sessionId)))retainObservationIds.push(sessionId);
  const record={sessionId,registerBlock:blockId,noteBlockId:blockId,slotIndex:index,date:dayText,registerDay:date,sourceRow:slot.sourceRow,
   title:slot.area,area:slot.area,areaId:slot.areaId,start:startTime,minutes:slot.minutes,measured:!slot.planned,linkedNotes:slot.linkedNotes,...(slot.nativeRoutine?{nativeRoutine:slot.nativeRoutine}:{}),...(slot.resourceSequence?{resourceSequence:slot.resourceSequence}:{}),...(slot.planned?{planned:true,sourceRow:slot.sourceRow}:{})};
  if(slot.planned||slot.completed)for(const key of ['focusMinutes','customBreakMinutes','cycleMinutes'])if(slot[key]!=null)record[key]=slot[key];
  if(slot.singleCycle)record.cycleMinutes=slot.minutes;
  if(slot.canonical)record.canonical=true;
  if(slot.visibleNoBreak)Object.assign(record,{visibleNoBreak:true,pauseMode:'off'});
  if(slot.completed)Object.assign(record,{completed:true,completedSeconds:slot.completedSeconds,end:start?preciseClock(new Date(+start+slot.completedSeconds*1000)):null});
  if(elapsedFromDaily)Object.assign(record,{elapsedFromDaily:true,measured:false});
  if(slot.members)Object.assign(record,{members:slot.members,locked:slot.locked,...(slot.continuous?{continuous:true}:{}),...(slot.pauseMode?{pauseMode:slot.pauseMode}:{}),...(slot.actualWorkSeconds!==undefined?{actualWorkSeconds:slot.actualWorkSeconds}:{}),...(slot.cycleAttributions!==undefined?{cycleAttributions:slot.cycleAttributions}:{}),...(slot.resourceOrder!==undefined?{resourceOrder:slot.resourceOrder}:{})});
  if(slot.cycleAttributions!==undefined)validateCycles(slot.cycleAttributions,slot.completed?slot.completedSeconds:Math.round(slot.minutes*60));
  if((slot.continuous||slot.actualWorkSeconds!==undefined)&&!slot.completed)validateSequence(slot,Math.round(slot.minutes*60),state.defaults);
  if((record.continuous||record.actualWorkSeconds!==undefined||record.cycleAttributions!==undefined)&&record.completed)recordedShares(record,record.completedSeconds);
   if(slot.numbered){record.sessionNumber=slot.sessionNumber;numbered.add(sessionId);}
  records.push(record);
  if(slot.start){
   const end=new Date(fields.timerEndsAt);
   if(slot.end||slot.showEnd)record.end=preciseClock(end);
   const timing=headingTiming(slot.cycleAttributions);
   if(timing&&slot.completed)record.end=preciseClock(new Date(+start+timing.wallMs));
   const cycle=Number.isInteger(slot.minutes)&&slot.minutes<1440?{cycleMinutes:slot.minutes,workMinutes:slot.minutes*5/6}:{workMinutes:25};
   sessions.push({id:sessionId,title:slot.area,area:slot.area,areaId:slot.areaId,date:dayText,start:startTime.slice(0,5),end:preciseClock(end).slice(0,5),
    ...(slot.members?{members:slot.members,locked:slot.locked}:{}),...(slot.cycleAttributions!==undefined?{cycleAttributions:slot.cycleAttributions}:{}),timerStartedAt:fields.timerStartedAt,timerEndsAt:fields.timerEndsAt,breakEnabled:true,noteBlockId:blockId,linkedNotes:slot.linkedNotes,...(slot.nativeRoutine?{nativeRoutine:slot.nativeRoutine}:{}),...(slot.resourceSequence?{resourceSequence:slot.resourceSequence}:{}),...(slot.planned?{...fields,registerPlanned:true}:{...cycle,registerMinutes:slot.minutes}),...(slot.completed?{completed:true,completedSeconds:slot.completedSeconds,finished:true}: {}),...(elapsedFromDaily?{elapsedFromDaily:true}:{}),...(slot.continuous?{continuous:true}:{}),...(pausePolicy(slot)===false?{breakEnabled:false,customBreakMinutes:undefined}:pausePolicy(slot)===true?{breakEnabled:true,...(slot.customBreakMinutes===0?{customBreakMinutes:undefined}:{})}: {})});
  }
 }
 const other=state.sessions.filter(s=>!claimed.has(s.id)&&s.noteBlockId!==blockId&&!s.dailyRetired&&!s.manualSuperseded);
 const ordinary=sessions.filter(s=>!numbered.has(s.id));
 if(hasSessionOverlaps(ordinary)||ordinary.some(s=>other.some(t=>sessionsOverlap(s,t))))throw Error('Gli orari si sovrappongono. Correggi gli intervalli indicati.');
 const accepted=[...ordinary];
 for(const session of sessions.filter(s=>numbered.has(s.id))){
  if([...other,...accepted].some(s=>sessionsOverlap(session,s))){
   const record=records.find(r=>r.sessionId===session.id);
   warnings.push('Riga '+(record.sourceRow+1)+': sessione '+record.sessionNumber+' sovrapposta; orario conservato nella nota, timer non attivato.');
   record.conflict=true;
  }else accepted.push(session);
 }
 const acceptedIds=new Set(accepted.map(s=>s.id));
 sessions=sessions.filter(s=>acceptedIds.has(s.id));
 const removeIds=state.sessions.filter(s=>s.noteBlockId===blockId&&!sessions.some(t=>t.id===s.id)).map(s=>s.id);
 return {source,date,blockId,planningKey,sessions,records,budgets,warnings,removeIds,retainedIds:[],sourceAuthority,dailyAuthority,retainObservationIds,unusedMinutes:slots.reduce((sum,slot)=>sum+(slot.unusedMinutes||0),0)};
}

export function applyRegister(state,plan,preserved=new Set()){
 const replaced=new Set([...plan.removeIds,...plan.records.map(r=>r.sessionId)]);
 const existing=new Map(state.sessions.map(s=>[s.id,s]));
 const completions=new Map(plan.registerCompletions||[]);
 state.sessions=state.sessions.filter(s=>!replaced.has(s.id)).concat(plan.sessions.map(s=>{
  const old=plan.sourceAuthority&&!plan.retainObservationIds?.includes(s.id)?undefined:existing.get(s.id);
  if(s.nativeRoutine){
   const work=measuredMs(s.nativeRoutine)/1000;
   return {...s,paused:!s.completed&&Boolean(s.nativeRoutine.paused),actualSeconds:work};
  }
  if(old&&preserved.has(s.id))return old;
  const sameTime=old&&+sessionBounds(old).start===+sessionBounds(s).start&&+sessionBounds(old).end===+sessionBounds(s).end;
  if(sameTime&&plan.registerEdit?.kind==='resource'&&plan.registerEdit.id===s.id){
   return {...s,resourceClock:s.resourceSequence.clock??old.resourceClock,resourceMode:undefined,actualSeconds:old.actualSeconds,paused:old.paused};
  }
  if(old&&plan.registerEdit?.kind==='elastic'&&plan.registerEdit.id===s.id){
   // The original focus phase is extended, not restarted. Move its live
   // observation bucket to the new end so later attribution sees all work.
   const oldEnd=+getPhase(old,new Date(plan.registerEdit.at)).end;
   const newEnd=+getPhase(s,new Date(plan.registerEdit.at)).end;
   const observed={...old.observedCycles};
   if(oldEnd!==newEnd&&observed[oldEnd]){
    if(observed[newEnd])throw Error('Conflitto fra osservazioni della fase.');
    observed[newEnd]=observed[oldEnd];delete observed[oldEnd];
   }
   return {...s,actualSeconds:old.actualSeconds||0,paused:old.paused,finished:false,noteWork:old.noteWork,sequenceState:old.sequenceState,observedCycles:observed};
  }
  if(s.completed){
   const measured=old&&(completions.has(s.id)||s.elapsedFromDaily)?Object.fromEntries(['actualSource','noteWork','observedCycles','phaseSchedule','sequenceState'].filter(key=>old[key]!==undefined).map(key=>[key,old[key]])):{};
   return {...s,...measured,actualSeconds:plan.records.find(r=>r.sessionId===s.id)?.actualWorkSeconds??old?.actualSeconds??0,finished:true,paused:false};
  }
  const confirmed=s.cycleAttributions?.reduce((n,c)=>n+c.work,0)||0;
  return {...s,...(old&&plan.registerEdit?.kind==='attribution'&&plan.registerEdit.id===s.id?{actualSource:old.actualSource}:{}),actualSeconds:Math.max(confirmed,old?.completed?0:old?.actualSeconds||0),
   ...(sameTime&&!old?.completed?{finished:old.finished,paused:old.paused,headingTimer:old.headingTimer,noteWork:old.noteWork,phaseSchedule:old.continuous===s.continuous&&old.breakEnabled===s.breakEnabled?old.phaseSchedule:undefined,sequenceState:old.continuous===s.continuous?old.sequenceState:undefined,observedCycles:old.observedCycles}: {})};
 }));
 const obsolete=state.history.filter(h=>(h.registerBlock===plan.blockId||replaced.has(h.sessionId))&&!plan.records.some(r=>r.sessionId===h.sessionId)).map(h=>h.sessionId);
 state.history=state.history.filter(h=>h.registerBlock!==plan.blockId&&!replaced.has(h.sessionId)).concat(plan.records);
 for(const [key,removed,live] of [['history',obsolete,plan.records.map(r=>r.sessionId)],['sessions',plan.removeIds,plan.sessions.map(s=>s.id)]]){
  state.syncDeleted[key]=[...new Set([...(state.syncDeleted[key]||[]),...removed])].filter(id=>!live.includes(id));
 }
}

// Build both views from one row per session. History also holds slots without a clock.
export function creditedWork(state,resolve,bindingPath,byArea,{includePlannedIntervals=true,dailyOnly=false,partialDays=[],bySection}={}){
 const totals=new Map(),records=new Map(state.history.map(h=>[h.sessionId,h]));
 for(const s of state.sessions)if(!records.get(s.id)?.registerBlock||records.get(s.id)?.planned)records.set(s.id,s);
 const estimates=state.defaults.simple.noteEstimates||{};
 const add=(path,seconds,source,area)=>{
  if(!path||!(seconds>0))return;
  const hash=path.indexOf('#'),target=hash<0?path:path.slice(0,hash),key=resolve(target,source)||target.replace(/\.md$/i,'')+'.md';
  if(bySection&&area){
   const section=hash<0?'':path.slice(hash+1).trim().normalize('NFC');
   if(!bySection.has(key))bySection.set(key,new Map());
   const sections=bySection.get(key);
   if(!sections.has(section))sections.set(section,new Map());
   const values=sections.get(section);values.set(area,(values.get(area)||0)+seconds);
  }
  if(byArea&&area){
   if(!byArea.has(key))byArea.set(key,new Map());
   const rows=byArea.get(key);rows.set(area,(rows.get(area)||0)+seconds);
  }
  totals.set(key,(totals.get(key)||0)+seconds);
 };
 if(dailyOnly){
  const registered=new Set();
  for(const row of state.history){
   if(!row.registerBlock||!bindingPath(row.registerBlock))continue;
   registered.add(row.sessionId);
   if((row.continuous||row.actualWorkSeconds!==undefined)&&!row.completed)continue;
   for(const credit of fileCredits(row,row.completedSeconds??Math.round(row.minutes*60),path=>resolve(path,bindingPath(row.registerBlock))))add(credit.path,credit.seconds,bindingPath(row.registerBlock),row.area);
  }
  for(const s of state.sessions){
   if(registered.has(s.id)||!s.noteBlockId||s.dailyRetired||s.manualSuperseded||!bindingPath(s.noteBlockId))continue;
   const bounds=sessionBounds(s);
   for(const credit of fileCredits(s,Math.round((bounds.end-bounds.start)/1000),path=>resolve(path,bindingPath(s.noteBlockId))))add(credit.path,credit.seconds,bindingPath(s.noteBlockId),s.area);
  }
  for(const [source,slots] of partialDays)for(const slot of slots)
   for(const credit of fileCredits(slot,Math.round(slot.minutes*60),path=>resolve(path,source)))add(credit.path,credit.seconds,source,slot.area);
  return totals;
 }
 for(const r of records.values()){
  if(r.planned||r.dailyRetired||r.manualSuperseded||(r.continuous||r.actualWorkSeconds!==undefined)&&!r.completed)continue;
  const source=bindingPath(r.noteBlockId)||'';
  const linked=r.linkedNotes?.[0]?.path||estimates[r.noteEstimateId]?.path;
  if((r.resourceSequence||r.continuous||r.actualWorkSeconds!==undefined)&&r.completed){for(const credit of fileCredits(r,r.completedSeconds))add(credit.path,credit.seconds,source,r.area);continue;}
  if(r.registerBlock||includePlannedIntervals&&!r.registerPlanned&&r.noteBlockId&&r.start&&r.end){
   add(linked,r.registerBlock?r.minutes*60:(sessionBounds(r).end-sessionBounds(r).start)/1000,source,r.area);
  }else{
   let allocated=0;
   for(const [id,seconds] of Object.entries(r.noteWork||{})){allocated+=seconds;add(estimates[id]?.path,seconds,source,r.area);}
   add(linked,(r.actualSeconds??(r.measured?r.minutes*60:0))-allocated,source,r.area);
  }
 }
 return totals;
}

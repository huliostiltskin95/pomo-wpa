import {readResourceSequenceRow} from './resource-sequence-syntax.js';
import {PILOT_PROFILE} from './pilot-profile.js';
import {completionSuffix,completedSlot} from './retrospective.js';
import {bareSessionRow,readMembers,splitCredit,reservationShares} from './shared-sessions.js';
import {dailyInterval,expandDailyLine,isReminder,timeFirstRow} from './plain-syntax.js';
import {DEFAULTS,sourceDiagnostic} from '../core/tempo-core.js';
import {focusCycle,parseQuick} from '../core/tempo-simple.js';
import {noteLinks} from './notes-integration.js';
import {canonicalBudget, canonicalRow, canonicalSlots, isCanonicalDaily, canonicalRowTokens} from './canonical-daily.js';
import {isCompactAreaRow,compactAreaSlots} from './compact-area.js';

const quantity='(\\d+(?:[.,]\\d+)?)([hms]?)';
const time='((?:[01]\\d|2[0-3]):[0-5]\\d)';
const areaLine=new RegExp('^([^-].*?)\\s+(@|=\\s*)'+quantity+'$','i');
export function matchBudgetHeading(line,areas=[]){
 const input=line.trim();
 if(isCanonicalDaily(input)){
  try{return canonicalBudget(input);}catch{return null;}
 }
 const cycle=/\s+-(\d+(?:[.,]\d+)?[hms])$/i.exec(input);
 const text=cycle?input.slice(0,cycle.index):input;
 const step=cycle?{duration:cycle[1]}:{};
 const amount=/\s+(\d+(?:[.,]\d+)?)([hms])$/i.exec(text);
 const exact=areas.find(a=>a.name.toLowerCase()===text.toLowerCase());
 const area=exact||(amount&&areas.find(a=>a.name.toLowerCase()===text.slice(0,amount.index).toLowerCase()));
 if(area)return {name:area.name,value:exact?null:amount[1],unit:exact?undefined:amount[2],plain:true,...step};
 const scope=/^@([^\d@=+\[\]-][^@=+\[\]]*)$/u.exec(text);
 if(scope&&!/\s+\d+(?:[.,]\d+)?[hms]$/i.test(scope[1]))return {name:scope[1].trim(),value:null,...step};
 const match=text.match(areaLine);
 if(!match||match[1].includes('[[')||(match[2]!=='@'&&match[1].includes('@')))return null;
 const [,name,operator,value,unit]=match;
 return {name:name.trim(),value,unit,legacy:operator==='@',...step};
}
const taskLine=new RegExp('^-\\s*(\\[\\[[^\\]\\[]+\\]\\])\\s+@'+quantity+'\\s*=\\s*(\\d+)(?:\\s+\\+'+time+')?$','i');
const timedTask=new RegExp('^-\\s*(\\[\\[[^\\]\\[]+\\]\\])\\s+@'+quantity+'\\s*=\\s*(\\d+)\\s+([+\\d][^@]*?)(?:\\s+@(.+))?$','i');
const clockRange=new RegExp('^'+time+'\\s*-\\s*'+time+'$');
const minuteOf=clock=>Number(clock.slice(0,2))*60+Number(clock.slice(3));

function appendCycles(slots,slot,seconds,count,starts=[],step=0){
 if(!Number.isSafeInteger(count)||count<1||count>seconds||count>86400)throw Error('Indica almeno un pomodoro, con almeno un secondo ciascuno (massimo 86400).');
 let offset=slot.offset||0;
 for(let i=0;i<count;i++){
  const duration=step?Math.min(step,seconds-i*step):Math.floor(seconds/count)+Number(i<seconds%count);
  if(starts.length>1){
   slots.push({...slot,start:starts[i]||null,minutes:duration/60,offset:0});
  }else{
   slots.push({...slot,minutes:duration/60,offset});
  }
  offset+=duration;
 }
}

function appendTimedSlots(output,match,budget,areas,sourceRow){
 const [,link,value,unit,count,ranges,areaName]=match;
 const area=areaName?areas.find(a=>a.name.toLowerCase()===areaName.toLowerCase()):
  budget?{name:budget.area,id:budget.areaId}:areas[0];
 if(!area)throw Error('Indica un’area valida.');
 const linkedNotes=noteLinks(link);
 if(ranges.startsWith('+')&&!ranges.includes('-')){
  const starts=ranges.trim().split(/\s+/).map(token=>{
   const match=/^\+([01]\d|2[0-3])(?::?([0-5]\d))?$/.exec(token);
   if(!match)throw Error('Indica ogni inizio con +HH o +HHMM, per esempio +15 +1830.');
   return match[1]+':'+(match[2]||'00');
  });
  if(starts.length>Number(count))throw Error('Indica al massimo un inizio per ciascuna sessione.');
  appendCycles(output,{area:area.name,areaId:area.id,linkedNotes,sourceRow,start:starts[0],showEnd:starts.length>1},secondsOf(value,unit),Number(count),starts);
  return;
 }
 const parts=ranges.split(';');
 if(parts.length!==1&&parts.length!==Number(count))throw Error('Usa una fascia complessiva oppure una fascia per ciascuna sessione.');
 let afterMidnight=false;
 const slots=parts.map(part=>{
  const range=clockRange.exec(part.trim().replace(/^\+/,''));
  if(!range||range[1]===range[2])throw Error('Usa fasce HH:MM-HH:MM con inizio e fine distinti.');
  const [,start,end]=range,delta=minuteOf(end)-minuteOf(start);
  const dayOffset=afterMidnight?1:0;
  if(delta<0)afterMidnight=true;
  return {area:area.name,areaId:area.id,linkedNotes,sourceRow,start,end,dayOffset,minutes:delta<0?1440+delta:delta};
 });
 const seconds=secondsOf(value,unit);
 if(slots.reduce((total,slot)=>total+slot.minutes*60,0)!==seconds)
  throw Error('La somma delle fasce orarie deve corrispondere alla durata lorda della riga.');
 if(parts.length===1){
  appendCycles(output,slots[0],seconds,Number(count));
 }else{
  for(const slot of slots)output.push(slot);
 }
}
const plannedTask=/^-\s*(?:((?:\[\[[^\]\[]+\]\]\s*)+)\s+)?@(\d+(?:[.,]\d+)?)([hms]?)(?:\s+\+((?:[01]\d|2[0-3]):[0-5]\d)(?::([0-5]\d(?:\.\d{1,3})?))?)?(?:\s+-(\d+[ms]))?(?:\s+~(\d+)m)?(?:\s+!(\d+)m)?(?:\s+(\+1d))?(?:\s+@(.+?))?$/i;
const compactTask=/^-\s*((?:\[\[[^\[\]]+\]\]\s+)+)(\d+(?:[.,]\d+)?)([hms])(?:\s*=\s*(\d+))?(?:\s+\+((?:[01]\d|2[0-3]):[0-5]\d))?\s+@(.+?)$/i;
const possibleTask=new RegExp('^-?\\s*(\\[\\[[^\\]\\[]+\\]\\])\\s*[@*]?\\s*'+quantity+'\\s*=?\\s+(\\d+)(?:\\s*\\+?\\s*'+time+')?$','i');
const possibleArea=new RegExp('^(.+?)\\s+[@*]?'+quantity+'$','i');
export const isAreaRegister=(source,areas)=>isCanonicalDaily(source)||source?.split(/\r?\n/).some(line=>{
 if(isReminder(line))return false;
 const text=expandDailyLine(bareSessionRow(line).replace(/\s+<!-- tempvs-allocation:[\w-]+ -->\s*$/,'').trim());
 return isCompactAreaRow(text)||(/^\s*-/.test(text)&&/\s+done(?:=\d+s)?(?=\s|$)/i.test(text))||timeFirstRow(text)||dailyInterval(text)||matchBudgetHeading(text,areas)||plannedTask.test(text)||/^\s*-?\s*\[\[.*\]\]\s+[@*\d]/.test(text)||
  (!/[+=]/.test(text)&&!text.startsWith('@')&&possibleArea.test(text));
});
export function readableDuration(seconds){
 const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=Math.round(seconds%60);
 return [h&&h+' h',m&&m+' min',s&&s+' s'].filter(Boolean).join(' ')||'0 min';
}
function secondsOf(value,unit){
 const seconds=Math.round(Number(value.replace(',','.'))*({s:1,m:60,h:3600}[(unit||'h').toLowerCase()])*1e7)/1e7;
 if(!Number.isSafeInteger(seconds)||seconds<1)throw Error('Usa una durata positiva esprimibile in secondi interi.');
 return seconds;
}
function defaultSessionSeconds(defaults){
 const {focusMinutes,breakMinutes}=focusCycle(defaults.workMinutes??DEFAULTS.workMinutes);
 return Math.round((focusMinutes+breakMinutes)*60);
}
// Free sessions are a view of the remaining budget. Only assigning one adds a daily row.
export function freeBudgetSessions(budget){
 const remaining=(budget?.seconds??0)-(budget?.assigned??0);
 const step=budget?.sessionSeconds;
 if(!step||remaining<=0)return [];
 const count=Math.floor(remaining/step),tail=remaining%step;
 const groups=[];
 if(count)groups.push({count,seconds:step});
 if(tail)groups.push({count:1,seconds:tail});
 return groups;
}
function suggestion(line){
 const task=line.match(possibleTask);
 if(task)return '- '+task[1]+' @'+task[2]+task[3]+' = '+task[4]+(task[5]?' +'+task[5]:'');
 const incomplete=line.match(new RegExp('^-?\\s*(\\[\\[[^\\]\\[]+\\]\\])\\s+[@*]?'+quantity+'$','i'));
 if(incomplete)return '- '+incomplete[1]+' @'+incomplete[2]+incomplete[3]+' = 1';
 const area=line.match(possibleArea);
 return area?area[1]+' = '+area[2]+area[3]:'- [[Nota]] @1h = 2 +14:00';
}
// A canonical daily is intentionally strict. Metadata produced by the plugin
// is still allowed, but never let a malformed canonical row fall back to legacy.
// An explicit, local whitespace suggestion. Never choose a duration, area
// or clock, never touch recorded/identified rows, and never write Markdown.
export function canonicalSpacingSuggestion(raw,{candidate=false}={}){
 if(/<!--|\bdone\b/i.test(raw))return null;
 // A single missing separator at a known canonical token boundary.
 // Keep the original text, including indentation and wikilink spelling.
 const patterns=[
  /^([ \t]*\+\d\d:\d\d)(\d+(?:h(?:\d+m)?|[ms]))(?=\s|$)/i,
  /^([ \t]*\+(?:\d\d:\d\d)?[ \t]+\d+(?:h(?:\d+m)?|[ms]))(?=\(|\[\[)/i,
  /^([ \t]*\+(?:\d\d:\d\d)?[ \t]+\d+(?:h(?:\d+m)?|[ms])[ \t]+\(\d+(?:h(?:\d+m)?|[ms])\))(?=\[\[)/i
 ];
 const match=patterns.map(pattern=>pattern.exec(raw)).find(Boolean);
 if(!match)return null;
 const at=match[1].length;
 const replacement=raw.slice(0,at)+' '+raw.slice(at);
 try{
  canonicalSlots(canonicalRow(replacement,{candidate}));
 }catch{return null;}
 return {kind:'insert-space',from:at,to:at,insert:' ',replacement};
}
function parseCanonicalAreaRegister(source,areas,candidate=false,diagnostics=null){
 const budgets=[],slots=[],warnings=[];
 let budget=null,invalidHeading=false,offset=0;
 for(const [index,raw] of source.split(/\r?\n/).entries()){
  const lineOffset=offset;
  offset+=raw.length+(source.slice(offset+raw.length,offset+raw.length+2)==='\r\n'?2:1);
  let resourceRow;
  const bare=bareSessionRow(raw);
  let sequenceError;
  if(/^\s*\+/.test(bare)){
   try{resourceRow=readResourceSequenceRow(bare);}catch(error){sequenceError=error;}
  }
  const clean=(resourceRow?.planning??bare).replace(/\s+<!-- tempvs-allocation:[\w-]+ -->\s*$/,'').trim();
  const precision=/\s+<!-- tempvs-start:(\d+) -->$/.exec(clean);
  const line=precision?clean.slice(0,precision.index).trim():clean;
  const offsetMs=precision?Number(precision[1]):0;
  if(!line||isReminder(raw)||/^date:\s*\d{4}-\d\d-\d\d$/i.test(line)||/^<!-- tempvs-block:[\w-]+ -->$/.test(line))continue;
  const headingRow=line.startsWith('@');
  // A failed heading leaves its scope unknown; do not infer rows under it.
  if(diagnostics&&invalidHeading&&!headingRow)continue;
  const firstSlot=slots.length;
  try{
   if(sequenceError)throw sequenceError;
   if(headingRow){
    const heading=canonicalBudget(line);
    if(!heading)throw Error('Usa @Area = 5h.');
    const area=areas.find(a=>a.name.toLowerCase()===heading.name.toLowerCase());
    if(!area)throw Error('Area sconosciuta: '+heading.name);
    if(budgets.some(b=>b.areaId===area.id))throw Error('Indica un solo budget per area e giorno.');
    budget={area:area.name,areaId:area.id,seconds:Number(heading.value)*60,assigned:0,sessionSeconds:1800};
    budgets.push(budget);invalidHeading=false;continue;
   }
   if(!budget)throw Error('Indica prima un’area con @Area = DURATA.');
   const completion=completionSuffix(line);
   const planning=completion?.base??line;
   const compactArea=compactAreaSlots(planning,areas,index);
   if(compactArea){
    if(compactArea.some(slot=>slot.areaId!==budget.areaId))throw Error('L’area della riga deve coincidere con il budget soprastante.');
    if(precision)throw Error('Usa una riga canonica per un orario con precisione in secondi.');
    const meta=readMembers(raw);
    if(meta.members){if(compactArea.length!==1)throw Error('Ogni sessione condivisa richiede una riga distinta.');reservationShares({...compactArea[0],...meta,linkedNotes:completion?.linkedNotes?.length?completion.linkedNotes:compactArea[0].linkedNotes},Math.round(compactArea[0].minutes*60));}
    if(meta.locked&&compactArea.length!==1)throw Error('Blocca una singola sessione alla volta.');
    if(completion&&compactArea.length!==1)throw Error('Usa una riga per ogni sessione conclusa.');
    for(const slot of compactArea)slots.push({... (completion?completedSlot(slot,completion):slot),...meta,canonical:true});
    budget.assigned+=compactArea.reduce((n,slot)=>n+slot.minutes*60,0);
    continue;
   }
   // Metadata and completed rows retain their historical interpretation. No fallback on errors.
   const historical=Boolean(resourceRow||completion||precision||/<!-- tempvs-(?:allocation|tasks):/.test(raw));
   const parsed=canonicalRow(planning,{candidate:candidate&&!historical});
   if(precision&&(!Number.isSafeInteger(offsetMs)||offsetMs<0||offsetMs>=60000||parsed.start===null||parsed.start*60000+Math.round(parsed.minutes*60)*1000+offsetMs>2880*60000))throw Error('Precisione temporale non valida.');
   const linkedNotes=parsed.linkedNotes||[];
   const cycles=canonicalSlots(parsed);
   if(resourceRow&&cycles.length!==1)throw Error('La sequenza richiede una sola sessione.');
   if(completion&&cycles.length!==1)throw Error('Usa una riga per ogni sessione conclusa.');
   const meta=readMembers(raw);

   if(meta.members){
    if(cycles.length!==1)throw Error('Ogni sessione condivisa richiede una riga distinta.');
    reservationShares({...cycles[0],...meta,linkedNotes:completion?.linkedNotes?.length?completion.linkedNotes:linkedNotes},Math.round(cycles[0].minutes*60));
   }
   for(const cycle of cycles){const slot={...cycle,...meta,...(resourceRow?{resourceSequence:resourceRow.sequence}:{}),...(cycle.visibleNoBreak?{pauseMode:'off'}:{}),offset:(cycle.offset||0)+offsetMs/1000,canonical:true,area:budget.area,areaId:budget.areaId,sourceRow:index,linkedNotes};slots.push(completion?completedSlot(slot,completion):slot);}
   budget.assigned+=Math.round(parsed.minutes*60);
  }catch(error){
   if(!diagnostics)throw Error('Riga '+(index+1)+': '+error.message);
   slots.length=firstSlot;
   const code=headingRow?'DAILY_BUDGET':!budget?'DAILY_AREA_REQUIRED':'DAILY_ROW';
   // Only clear, bounded prefixes count as incomplete; this never permits saving.
   const incomplete=headingRow?/^@[^@=+\[\]]+\s*=\s*$/.test(line):
    Boolean(budget)&&/^\+(?:[0-4]|(?:[0-3]\d|4[0-7])(?::(?:[0-5]\d?)?)?)?$/.test(line);
   const from=Math.max(0,raw.search(/\S/)),to=raw.trimEnd().length;
   // Narrow the editor highlight only for an unambiguous canonical clock
   // error. Keep the primary diagnostic range and strict API unchanged.
   const badClocks=error.message==='Orario non valido: usa HH:MM (00:00–47:59).'
    ?canonicalRowTokens(raw).tokens.filter(t=>{
     if(t.kind!=='time'||!/^\+\d\d:\d\d$/.test(t.value))return false;
     const [h,m]=t.value.slice(1).split(':').map(Number);
     return h>47||m>59;
    }):[];
   const focus=badClocks.length===1?sourceDiagnostic(code,error.message,index+1,lineOffset,badClocks[0].from,badClocks[0].to):null;
   const suggestion=budget&&!headingRow?canonicalSpacingSuggestion(raw,{candidate}):null;
   diagnostics.push({...sourceDiagnostic(code,error.message,index+1,lineOffset,from,to),
    ...(suggestion?{suggestion:{...suggestion,from:lineOffset+suggestion.from,to:lineOffset+suggestion.to}}:{}),
    ...(focus?{focusSpan:focus.span,focusColumn:focus.column}:{}),
    status:incomplete?'incomplete':'invalid',
    remedy:headingRow?'Controlla l’area configurata e usa @Area = 5h.':!budget?'Inserisci prima @Area = DURATA.':error.message});
   if(headingRow){budget=null;invalidHeading=true;}
  }
 }
 return diagnostics?.length?{budgets:[],slots:[],warnings:[]}:{budgets,slots,warnings};
}

// Diagnostic-only entry point: same reader, no partial plan, no mutation.
export function diagnoseCanonicalRegister(source,areas,{candidate=PILOT_PROFILE}={}){
 const diagnostics=[];
 if(isCanonicalDaily(source))parseCanonicalAreaRegister(source,areas,candidate,diagnostics);
 return diagnostics;
}

export function parseAreaRegister(source,areas,defaults=DEFAULTS,{candidate=PILOT_PROFILE}={}){
 if(isCanonicalDaily(source))return parseCanonicalAreaRegister(source,areas,candidate);
 const budgets=[],slots=[],warnings=[],numbered=new Map();let budget,parent=null,plainSection=false;
 for(const [index,raw] of source.split(/\r?\n/).entries()){
  const clean=bareSessionRow(raw).replace(/\s+<!-- tempvs-allocation:[\w-]+ -->\s*$/,'').trim();
  const line=expandDailyLine(clean);
  const sub=/^([ \t]+)-\s*(\d+)(?:\s*[-–]\s*(\d+))?(?:\s+\+((?:[01]\d|2[0-3]):[0-5]\d))?\s*$/.exec(raw);
  if(sub){
   if(parent===null){warnings.push('Riga '+(index+1)+': sottoriga senza attività superiore.');continue;}
   const list=numbered.get(parent)||[];list.push({index,first:Number(sub[2]),last:Number(sub[3]||sub[2]),start:sub[4]});numbered.set(parent,list);continue;
  }
  if(/^\s+-\s*\d/.test(raw)){warnings.push('Riga '+(index+1)+': usa - 1 +13:00 oppure - 2-3 +18:00.');continue;}
  if(isReminder(line)||!line||/^date:\s*\d{4}-\d\d-\d\d$/i.test(line)||/^<!-- tempvs-block:[\w-]+ -->$/.test(line))continue;
  parent=null;
  const firstSlot=slots.length;
  try{
   const completion=completionSuffix(clean);
   const planning=completion?expandDailyLine(completion.base):line;
   const compactArea=compactAreaSlots(planning,areas,index);
   if(completion&&!compactArea&&!plannedTask.test(planning))throw Error('Usa una singola sessione canonica, compatta o con orario preciso.');
   if(compactArea){if(completion&&compactArea.length!==1)throw Error('Usa una riga per ogni sessione conclusa.');slots.push(...(completion?compactArea.map(slot=>completedSlot(slot,completion)):compactArea));continue;}
   const interval=dailyInterval(line);
   if(interval){
    if(!budget)throw Error('Indica un’area sopra la fascia oraria.');
    const {seconds,start,offset,dayOffset,count,links}=interval;
    if(!seconds)throw Error('Usa una fascia con inizio e fine distinti.');
    const step=count===null?budget.sessionSeconds:0;
    const cycles=count??(step?Math.ceil(seconds/step):1);
    appendCycles(slots,{area:budget.area,areaId:budget.areaId,start,offset,dayOffset,sourceRow:index,
     planned:true,linkedNotes:noteLinks(links),showEnd:true,singleCycle:Boolean(step||count!==null)},seconds,cycles,[],step);
    continue;
   }
   const simple=timeFirstRow(line);
   if(simple){
    if(!budget)throw Error('Indica l’area nell’intestazione del blocco TEMPVS.');
    const {duration,count,start,links,repeated}=simple;
    const seconds=duration?secondsOf(duration.slice(0,-1),duration.slice(-1)):budget.sessionSeconds??defaultSessionSeconds(defaults);
    if(seconds*count>86400||count<1)throw Error('Usa durate positive, fino a 24 ore complessive.');
    appendCycles(slots,{area:budget.area,areaId:budget.areaId,linkedNotes:noteLinks(links),
     planned:true,sourceRow:index,start:start||null,singleCycle:repeated||!duration},seconds*count,count);
    continue;
   }
   const heading=matchBudgetHeading(line,areas);
   if(heading){
    plainSection=Boolean(heading.plain);
    const area=areas.find(a=>a.name.toLowerCase()===heading.name.toLowerCase());
    if(!area)throw Error('Area sconosciuta. Aree disponibili: '+areas.map(a=>a.name).join(', '));
    if(budgets.some(item=>item.areaId===area.id))throw Error('Indica un solo budget per area e giorno.');
    budget={area:area.name,areaId:area.id,seconds:heading.value===null?null:secondsOf(heading.value,heading.unit),assigned:0};
    if(heading.duration||heading.plain){
     const duration=heading.duration;
     budget.sessionSeconds=duration?secondsOf(duration.slice(0,-1),duration.slice(-1)):defaultSessionSeconds(defaults);
     if(budget.sessionSeconds>86400)throw Error('Una sessione può durare al massimo 24 ore.');
    }
    budgets.push(budget);continue;
   }
   const timed=line.match(timedTask);
   if(timed){appendTimedSlots(slots,timed,budget,areas,index);parent=index;const group=slots.filter(s=>s.sourceRow===index);const missing=group.filter(s=>!s.start).length;if(missing)warnings.push('Riga '+(index+1)+': '+missing+' sessioni senza orario.');continue;}
   const planned=planning.match(plannedTask);
   if(planned){
    const [,link,value,unit,start,secondsPart,cycle,focus,pause,nextDay,explicitArea]=planned;
    const area=explicitArea?areas.find(item=>item.name.toLowerCase()===explicitArea.trim().toLowerCase()):budget;
    if(!area)throw Error('Indica un’area valida sopra l’assegnazione o sulla stessa riga.');
    const seconds=secondsOf(value,unit),minutes=seconds/60;
    if(focus&&(Number(focus)<1||Number(focus)>240)||pause&&Number(pause)>=minutes||cycle&&(focus||pause))throw Error('Controlla focus e pausa della sessione.');
    if(seconds<1||minutes>1440)throw Error('Usa una durata da 1 a 1439 minuti interi.');

    const linkedNotes=noteLinks(link);
    if(link&&!linkedNotes.length)throw Error('Wikilink non valido.');
    const slot={area:area.name||area.area,areaId:area.id||area.areaId,minutes,linkedNotes,start:start||null,
     planned:true,sourceRow:index,offset:Number(secondsPart||0),dayOffset:nextDay?1:0,
     ...(focus?{focusMinutes:Number(focus)}:{}),...(pause?{customBreakMinutes:Number(pause)}:{}),...(cycle?(cycle.endsWith('s')&&seconds===Number(cycle.slice(0,-1))?{singleCycle:true}:{cycleMinutes:Number(cycle.slice(0,-1))/(cycle.endsWith('s')?60:1)}):{})};
    slots.push(completion?completedSlot(slot,completion):slot);
    continue;
   }
   if(/^[^-].*?\s+\+\s*\d\d:\d\d\s*-/.test(line)){
    const links=line.match(/\[\[[^\[\]]+\]\]/g)||[];
    const range=line.replace(/\[\[[^\[\]]+\]\]/g,'').trim();
    for(const slot of parseQuick(range,areas))slots.push({...slot,sourceRow:index,linkedNotes:noteLinks(links.join(' '))});
    continue;
   }
   if(/^[^-].*?\s+@.*?\s+\+\d\d:\d\d/.test(line)){
    const links=line.match(/\[\[[^\[\]]+\]\]/g)||[];
    for(const slot of parseQuick(line.replace(/\[\[[^\[\]]+\]\]/g,'').trim(),areas))
     slots.push({...slot,linkedNotes:noteLinks(links.join(' ')),planned:true,sourceRow:index});
    continue;
   }
   const compact=line.match(compactTask);
   if(!compact&&line.startsWith('-')&&line.includes(']]')&&!/\]\]\s+[@*]/.test(line)){
    throw Error('Indica la durata con unità e l’area sulla stessa riga, per esempio 11:45 30m Studio [[Nota]].');
   }
   if(!compact&&(line.match(/\[\[/g)||[]).length>1)throw Error('Nel vecchio formato usa un solo wikilink per riga.');
   const task=compact||line.match(taskLine);
   if(!task)throw Error('Sintassi da correggere. Prova: '+suggestion(line));
   const area=compact?areas.find(a=>a.name.toLowerCase()===compact[6].trim().toLowerCase()):(budget||areas[0]);
   if(compact&&!area)throw Error('Area sconosciuta: '+compact[6]);
   if(!area)throw Error('Indica l’area sulla riga, per esempio 30m Studio [[Nota]].');
   const [,link,value,unit,countText]=task,linkedNotes=noteLinks(link);
   if(!linkedNotes.length)throw Error('Indica una nota tra parentesi quadre doppie.');
   const seconds=secondsOf(value,unit),count=Number(countText??1);
   appendCycles(slots,{area:area.name||area.area,areaId:area.id||area.areaId,sourceRow:index,linkedNotes,start:task[5]||null},seconds,count);parent=index;
  }catch(error){
   if(/\s+done(?:=\d+s)?(?=\s|$)/i.test(line))throw Error('Riga '+(index+1)+': '+error.message);
   if(!plainSection||matchBudgetHeading(line,areas))throw Error('Riga '+(index+1)+': '+error.message);
   slots.length=firstSlot;
   const body=raw.replace(/\[\[[^\[\]]*\]\]/g,'').trim();
   const message=/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(body)?'Aggiungi una durata, per esempio 30m.':
    error.message.startsWith('Sintassi da correggere')?'Completa la riga, per esempio 14:00 30m [[Nota]].':error.message;
   warnings.push('Riga '+(index+1)+': '+message);
   if(/^\p{L}/u.test(body))budget=null;
  }
 }
 // Subrows assign existing cycles; no extra duration is generated.
 for(const [row,items] of numbered){
  const group=slots.filter(slot=>slot.sourceRow===row),assigned=new Set();
  for(const [i,slot] of group.entries()){
   slot.numbered=true;slot.sessionNumber=i+1;
   // An explicit child list replaces the implicit continuous start for this row.
   slot.start=null;slot.offset=0;slot.dayOffset=0;delete slot.end;slot.showEnd=true;
  }
  for(const item of items){
   const warn=message=>warnings.push('Riga '+(item.index+1)+': '+message);
   if(item.first<1||item.last<item.first||item.last>group.length){warn('Numerazione fuori dalle '+group.length+' sessioni dichiarate.');continue;}
   let elapsed=0;
   for(let n=item.first;n<=item.last;n++){
    const slot=group[n-1];
    if(assigned.has(n)){warn('Sessione '+n+' indicata più volte.');}
    else{
     assigned.add(n);
     if(item.start){slot.start=item.start;slot.offset=elapsed;}
    }
    elapsed+=Math.round(slot.minutes*60);
   }
  }
  const missing=group.filter(slot=>!slot.start).length;
  if(missing)warnings.push('Riga '+(row+1)+': '+missing+' sessioni senza orario su '+group.length+'.');
 }
 const rawLines=source.split(/\r?\n/);
 const markedRows=new Set();
 for(const slot of slots){
  const meta=readMembers(rawLines[slot.sourceRow]||'');

  if(meta.members){
   if(markedRows.has(slot.sourceRow))throw Error('Ogni sessione condivisa richiede una riga distinta.');
   markedRows.add(slot.sourceRow);
   reservationShares({...slot,...meta},Math.round(slot.minutes*60));
   Object.assign(slot,meta);
  }
 }
 const byArea=new Map(budgets.map(item=>[item.areaId,item]));
 for(const slot of slots){
  const target=byArea.get(slot.areaId);
  if(target)target.assigned+=Math.round(slot.minutes*60);
 }
 return {budgets,slots,warnings};
}

// A malformed agenda can still contain independent, unambiguous study entries.
export function readableCreditSlots(source,areas,defaults){
 if(!isAreaRegister(source,areas))return [];
 const slots=[];
 let heading='';
 const lines=source.split(/\r?\n/);
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  if(matchBudgetHeading(line,areas)){heading=line;continue;}
  if(isCanonicalDaily(source)&&line.trim().startsWith('@')){heading='';continue;}
  if(!line.includes('[[')||isCanonicalDaily(source)&&!heading)continue;
  const group=[line];
  while(i+1<lines.length&&/^\s+-\s*\d/.test(lines[i+1]))group.push(lines[++i]);
  try{
   slots.push(...parseAreaRegister([heading,...group].join('\n'),areas,defaults).slots);
  }catch{
   // Keep the planner's original error. Never infer a duration from an invalid row.
  }
 }
 return slots;
}

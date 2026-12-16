// @ts-check
import {PILOT_PROFILE} from './pilot-profile.js';
import {localDateString,formatTime,sessionBounds} from '../core/tempo-core.js';
import {canonicalMinutes} from './canonical-daily.js';

export const taskPrefix=/^\s*(?:[-*+]|\d+[.)])\s+\[([^\]\r\n])\]\s+/u;
const stamp=/\s*<!--tempvs:(\d{4}-\d\d-\d\d)\|([\d:xm,+-]+|pending)-->/;
const block=/\s+\^([a-zA-Z0-9-]+)\s*$/;
const parameter=/⌚\uFE0F?(\d+)x(\d+)m(?:=(\d+)([ms]))?(!)?(?=\s|$)((?:[ \t]+\+[^\s]+)*)/iu;
const shortParameter=/⌚\uFE0F?((?:\d+h(?:\d+m)?|\d+m))(!)?(?=\s|$)((?:[ \t]+\+[^\s]+)*)/iu;
const clock=/^\+(?:[01]\d|2[0-3]):[0-5]\d$/;
export const suggestionTokens=[30,60].flatMap(minutes=>[1,2,3,4].map(count=>'⌚️'+count+'x'+minutes+'m'));
export function suggestRange(line,ch){
 if(!taskPrefix.test(line))return null;
 const left=line.slice(0,ch);
 const time=/⌚\uFE0F?\d+x\d+m(?:=\d+[ms])?!?(?:\s+\+\d\d:\d\d)*\s+(\+[\d:]*)$/iu.exec(left);
 if(time)return {from:ch-time[1].length,to:ch+(line.slice(ch).match(/^[\d:]*/)[0].length),time:true};
 const token=/(?:⌚\uFE0F?[\dxm=s!]*|\btempus)$/iu.exec(left);
 if(!token)return null;
 return {from:token.index,to:ch+line.slice(ch).match(/^[\dxm=s!]*/i)[0].length,time:false};
}
/** @param {string} line @param {{candidate?:boolean}} [options] */
export function parseTask(line,options={candidate:PILOT_PROFILE}){
 const prefix=taskPrefix.exec(line);
 if(!prefix)return null;
 // Examples inside inline code and comments are ordinary Markdown.
 const visible=line.replace(/<!--.*?-->|(\x60+).*?\1/g,m=>' '.repeat(m.length));
 if(!visible.includes('⌚'))return null;
 const match=parameter.exec(visible);
 const short=options.candidate&&!match?shortParameter.exec(visible):null;
 const fail=message=>({error:message});
 if((!match&&!short)||visible.indexOf('⌚')!==visible.lastIndexOf('⌚'))return fail('Usa un solo parametro ⌚️NxDm con valori interi positivi.');
 let totalMinutes,slotMinutes;
 if(short){
  try{totalMinutes=canonicalMinutes(short[1]);}catch(error){return fail(error.message);}
  // Q07: no-break applies to every slot of the abbreviated gross estimate.
  slotMinutes=Array.from({length:Math.ceil(totalMinutes/30)},(_,i)=>Math.min(30,totalMinutes-i*30));
 }
 const count=short?slotMinutes.length:Number(match[1]),minutes=short?slotMinutes[0]:Number(match[2]),times=(short?short[3]:match[6]).trim().split(/\s+/).filter(Boolean);
 if(!Number.isSafeInteger(count*minutes)||count<1||minutes<1||minutes>1439)return fail('Usa sessioni da 1 a 1439 minuti e un numero positivo.');
 const seconds=short||match[3]===undefined?null:Number(match[3])*(match[4].toLowerCase()==='m'?60:1);
 if(seconds!==null&&(!Number.isSafeInteger(seconds)||seconds<=0))return fail('Indica una quota positiva in minuti o secondi.');
 const quota=short||match[3]===undefined?'':'='+match[3]+match[4];
 const parsed=short||match;
 const afterParameter=visible.slice(parsed.index+parsed[0].trimEnd().length);
 const areaMatch=/^[ \t]+@([^\s@]+)(?=\s|$)/u.exec(afterParameter);
 const area=areaMatch?.[1];
 const taskId=/🆔\s*([\w-]+)/u.exec(visible)?.[1]||/(?:\[|\()id::\s*([\w-]+)/iu.exec(visible)?.[1];
 const depends=(/⛔\s*([\w-]+(?:\s*,\s*[\w-]+)*)/u.exec(visible)?.[1]||/(?:\[|\()dependsOn::\s*([\w-]+(?:\s*,\s*[\w-]+)*)/iu.exec(visible)?.[1]||'').split(/\s*,\s*/).filter(Boolean);
 const priority=['⏬','🔽','','🔼','⏫','🔺'].indexOf(visible.match(/🔺|⏫|🔼|🔽|⏬/u)?.[0]||'');
 if(times.some(t=>!clock.test(t))||times.length>1&&times.length!==count)return fail('Indica un solo +HH:MM oppure un orario per ciascuna sessione.');
 const start=parsed.index,end=start+parsed[0].trimEnd().length;
 const metadata=stamp.exec(line);
 const title=(line.slice(prefix[0].length,start)+line.slice(end+(areaMatch?.[0].length||0))).replace(stamp,'').replace(block,'')
  .replace(/(?:📅|🛫|⏳|✅|➕|❌)\s*\d{4}-\d\d-\d\d|[🔺⏫🔼🔽⏬]|(?:🆔|⛔)\s*[\w,-]+/gu,'').trim()||'Task';
 return {count,minutes,seconds,quota,...(short?{totalMinutes,cycleMinutes:30,slotMinutes}:{}),...((short?short[2]:match[5])?{noBreak:true}:{}),area,taskId,depends,priority,times:times.map(t=>t.slice(1)),start,end,title,id:block.exec(line)?.[1],
  done:/[xX-]/.test(prefix[1]),day:metadata?.[1],signature:metadata?.[2],token:[short?totalMinutes+'m':count+'x'+minutes+'m',...times].join(','),line};
}
// Plain Tasks entries may be associated without imposing a TEMPVS estimate.
export function parsePlainTask(line){
 const prefix=taskPrefix.exec(line);if(!prefix)return null;
 const visible=line.replace(/<!--.*?-->|(\x60+).*?\1/g,' ');
 const taskId=/🆔\s*([\w-]+)/u.exec(visible)?.[1]||/(?:\[|\()id::\s*([\w-]+)/iu.exec(visible)?.[1];
 const depends=(/⛔\s*([\w-]+(?:\s*,\s*[\w-]+)*)/u.exec(visible)?.[1]||
  /(?:\[|\()dependsOn::\s*([\w-]+(?:\s*,\s*[\w-]+)*)/iu.exec(visible)?.[1]||'').split(/\s*,\s*/).filter(Boolean);
 const priority=['⏬','🔽','','🔼','⏫','🔺'].indexOf(visible.match(/🔺|⏫|🔼|🔽|⏬/u)?.[0]||'');
 const title=line.slice(prefix[0].length).replace(block,'')
  .replace(/(?:📅|🛫|⏳|✅|➕|❌)\s*\d{4}-\d\d-\d\d|[🔺⏫🔼🔽⏬]|(?:🆔|⛔)\s*[\w-]+(?:\s*,\s*[\w-]+)*/gu,'')
  .replace(/(?:\[|\()(?:start|scheduled|due|done|created|cancelled|priority|id|dependsOn)::[^\])]+(?:\]|\))/giu,'').trim()||'Task';
 return {count:0,minutes:0,seconds:null,unestimated:true,priority,taskId,depends,times:[],title,id:block.exec(line)?.[1],done:/[xX-]/.test(prefix[1]),line};
}
/** @param {string} markdown @param {boolean} [includeUnestimated] @param {{candidate?:boolean}} [options] */
export function fileTasks(markdown,includeUnestimated=false,options={candidate:PILOT_PROFILE}){
 const result=[];let fence=null,frontmatter=false;
 for(const [index,line] of markdown.split(/\r?\n/).entries()){
  if(index===0&&line.trim()==='---'){frontmatter=true;continue;}
  if(frontmatter){if(/^(?:---|\.\.\.)\s*$/.test(line))frontmatter=false;continue;}
  const marker=/^\s*(\x60{3,}|~{3,})(.*)$/.exec(line);
  if(fence){if(marker&&marker[1][0]===fence[0]&&marker[1].length>=fence.length&&!marker[2].trim())fence=null;continue;}
  if(marker){fence=marker[1];continue;}
  const task=parseTask(line,options)||(includeUnestimated?parsePlainTask(line):null);if(task)result.push({...task,index,line});
 }
 return result;
}
export function markTask(line,id,day,signature){
 const body=line.replace(stamp,'').replace(block,'').trimEnd();
 // Leave Tasks metadata (including dates and recurrence) adjacent to the final block ID.
 const text=day?body.replace(/⌚\uFE0F?/,watch=>'<!--tempvs:'+day+'|'+signature+'--> '+watch):body;
 return text+' ^'+id;
}
export function taskNote(task){
 return {...(task.seconds!=null?{seconds:task.seconds}:{}),...(task.noBreak?{noBreak:true}:{}),path:task.path+'#^'+task.id,label:'⌚ '+task.title.replace(/[\[\]|\r\n]/g,' ').trim()};
}
export function taskTarget(note){
 if(!note?.label?.startsWith('⌚ '))return null;
 const m=/^(.*)#\^([a-zA-Z0-9-]+)$/.exec(note.path);
 return m?{path:m[1].replace(/(?:\.md)?$/i,'.md'),id:m[2],title:note.label.slice(2)}:null;
}
// A candidate vector is authoritative; legacy explicit counts remain uniform.
export function taskSlotMinutes(task,index){
 if(task.slotMinutes!==undefined){
  const minutes=task.slotMinutes[index];
  if(!Number.isFinite(minutes)||minutes<=0||Math.abs(minutes*60-Math.round(minutes*60))>1e-8||!Number.isSafeInteger(Math.round(minutes*60)))throw Error('Durata della sessione task non valida.');
  return minutes;
 }
 return task.minutes;
}
// Q08: preserve the old exact-slot matching when possible. For an
// incomplete or newly rescheduled slot, use only unambiguous registered
// gross credits and reservations, never the timer's measured focus.
export function remainingTaskSlots(task,rows){
 if(!task.slotMinutes)return null;
 const slots=task.slotMinutes.slice();
 const fail=()=>{throw Error('Le sessioni esistenti non corrispondono alla stima. Modifica le sessioni dalla daily o scegli sessioni aggiuntive.');};
 const seconds=minutes=>{
  const n=Math.round(minutes*60);
  if(!Number.isFinite(minutes)||!Number.isSafeInteger(n)||n<0||Math.abs(minutes*60-n)>1e-8)fail();
  return n;
 };
 let exact=true,used=0;
 for(const row of rows){
  const gross=seconds(row.grossMinutes??row.minutes),credited=seconds(row.minutes);
  if(!gross||credited>gross||row.members?.length>1||row.linkedNotes?.length>1||row.members?.length&&row.linkedNotes?.length)fail();
  const index=slots.findIndex(m=>seconds(m)===gross);
  if(credited===gross&&index>=0)slots.splice(index,1);
  else exact=false;
  used+=credited;
 }
 if(exact)return slots;
 // A row outside the original slot vector must be a true daily register
 // record attributed solely to this task. A planned reservation consumes
 // its gross duration; a completed record consumes its recorded gross.
 for(const row of rows){
  const gross=seconds(row.grossMinutes??row.minutes),credited=seconds(row.minutes);
  if(!row.registerBlock||row.legacy||row.conflict||row.cycleAttributions!==undefined||
     (row.members?.length||row.linkedNotes?.length)!==1)fail();
  if(row.completed){
   if(!Number.isSafeInteger(row.completedSeconds)||row.completedSeconds!==credited)fail();
  }else if(!row.planned||credited!==gross)fail();
 }
 const remaining=task.slotMinutes.reduce((sum,m)=>sum+seconds(m),0)-used;
 if(remaining<0)fail();
 const result=[];
 for(let left=remaining;left>0;left-=1800)result.push(Math.min(left,1800)/60);
 return result;
}
export function taskGrossMinutes(task){
 return task.slotMinutes!==undefined?task.slotMinutes.reduce((sum,_,i)=>sum+taskSlotMinutes(task,i),0):task.count*task.minutes;
}
export function taskTimingText(task,clocks){
 // Preserve the estimate spelling for abbreviated tasks when reflecting times.
 const parameter=task.slotMinutes!==undefined?task.line.slice(task.start,task.end).split(/\s+\+/)[0]:'⌚️'+task.count+'x'+task.minutes+'m'+(task.quota||'')+(task.noBreak?'!':'');
 const base=task.slotMinutes!==undefined?task.token.split(',')[0]:task.count+'x'+task.minutes+'m';
 return {text:parameter+clocks.map(c=>' +'+c).join(''),token:[base,...clocks.map(c=>'+'+c)].join(',')};
}
export function startsFor(task,day){
 if(!task.times.length)return [];
 if(taskGrossMinutes(task)>2880&&task.times.length===1||task.count>2880)throw Error('Distribuisci le sessioni su più giornate dal pannello della nota.');
 const base=new Date(day+'T'+task.times[0]);
 let elapsed=0;
 return Array.from({length:task.count},(_,i)=>{
  const t=task.times.length===1?new Date(+base+elapsed*60000):new Date(day+'T'+task.times[i]);
  elapsed+=taskSlotMinutes(task,i);
  if(isNaN(+t)||task.times.length>1&&formatTime(t)!==task.times[i])throw Error('Orario locale non valido.');
  const next=new Date(day+'T12:00');next.setDate(next.getDate()+1);
  if(localDateString(t)>localDateString(next))throw Error('Distribuisci le sessioni su più giornate.');
  return {start:formatTime(t),date:localDateString(t),instant:+t};
 });
}
export function taskStats(records,sessions,now=Date.now()){
 const byId=sessions instanceof Map?sessions:new Map(sessions.map(s=>[s.id,s])),seen=new Set(),rows=[];
 for(const r of records){
  if(seen.has(r.sessionId))continue;
  seen.add(r.sessionId);
  const s=byId.get(r.sessionId),bounds=s&&sessionBounds(s);
  const done=!r.planned||Boolean(!r.registerBlock&&(s?.finished||bounds&&+bounds.end<=now));
  rows.push({...r,done,locked:done||Boolean(bounds&&+bounds.start<=now)});
 }
 return {rows,done:rows.filter(r=>r.done).length,seconds:rows.reduce((v,r)=>v+(r.done?r.minutes*60:0),0),
  scheduled:rows.filter(r=>r.planned&&!r.done).length};
}

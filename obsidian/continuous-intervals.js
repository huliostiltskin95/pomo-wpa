// Informational intervals only. No session, credit, notification or persisted state.
import {isCalendarDate} from '../core/tempo-core.js';

export const isContinuousLine=line=>/^\s*~/.test(line);
const limit=365*24*60;
const fail=message=>{throw Error(message);};
export function parseContinuousLine(line,date){
 const m=/^\s*~(\d{2}):(\d{2})[ \t]+(\S+)[ \t]+(.+?)\s*$/.exec(line);
 if(!m)fail('Usa ~20:00 16h Etichetta.');
 const [,h,min,token,label]=m;
 if(!isCalendarDate(date)||+h>23||+min>59)fail('Data o orario non valido.');
 const d=/^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?$/i.exec(token);
 if(!d||!d.slice(1).some(v=>v!==undefined))fail('Durata non valida: usa d, h, m, per esempio 1d2h30m.');
 const minutes=Number(d[1]||0)*1440+Number(d[2]||0)*60+Number(d[3]||0);
 if(!Number.isSafeInteger(minutes)||minutes<=0||minutes>limit)fail('Durata tecnica consentita: da 1 minuto a 365 giorni.');
 // Interpret the start in the local civil time of the daily. Reject a
 // nonexistent spring-forward time; ambiguous fall-back uses the earlier
 // occurrence per ECMAScript Date. Duration itself is elapsed time.
 const start=new Date(date+'T'+h+':'+min+':00');
 if(!Number.isFinite(+start)||start.getHours()!==+h||start.getMinutes()!==+min)fail('Orario locale inesistente.');
 const end=new Date(+start+minutes*60000);
 return {label,minutes,start:+start,end:+end,date};
}
export function continuousIntervals(source,date){
 const intervals=[],errors=[];
 for(const [index,line] of String(source||'').split(/\r?\n/).entries()){
  if(!isContinuousLine(line))continue;
  try{intervals.push({...parseContinuousLine(line,date),line:index+1});}
  catch(e){errors.push({line:index+1,message:e.message});}
 }
 return {intervals,errors};
}
export function intervalsForDay(bindings,day){
 if(!isCalendarDate(day))return {intervals:[],errors:[]};
 const start=new Date(day+'T00:00:00'),end=new Date(start);end.setDate(end.getDate()+1);
 const intervals=[],errors=[];
 for(const b of Object.values(bindings||{})){
  if(!b?.source?.includes('~'))continue;
  const r=continuousIntervals(b.source,b.date);
  for(const item of r.intervals)if(item.start<+end&&item.end>=+start)intervals.push({...item,path:b.path});
  if(b.date===day)errors.push(...r.errors);
 }
 intervals.sort((a,b)=>a.start-b.start||a.end-b.end||a.line-b.line);
 return {intervals,errors};
}
export function continuousDuration(minutes){
 const d=Math.floor(minutes/1440),h=Math.floor(minutes%1440/60),m=minutes%60;
 return [d?d+'g':'',h?h+'h':'',m?m+'m':''].filter(Boolean).join(' ');
}
export function continuousDateTime(ms){
 return new Intl.DateTimeFormat('it-IT',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(ms));
}

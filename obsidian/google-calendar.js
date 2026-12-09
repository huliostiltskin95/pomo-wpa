import ICAL from 'ical.js';
import {findDailyBlocks,replaceDailyBlock} from './daily-plan.js';
import {matchCalendarEntry} from './plain-syntax.js';
import {isLedger} from './note-ledger.js';
import {isEstimateSource} from '../core/tempo-estimates.js';
import {isCanonicalDaily} from './canonical-daily.js';

const pad=n=>String(n).padStart(2,'0');
const clock=d=>pad(d.getHours())+':'+pad(d.getMinutes());
const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const safe=s=>String(s??'').replace(/[\r\n\t]+/g,' ').trim();
const formatRow=({time,title})=>'Google Calendar · '+time+' · '+title;
export function calendarRows(source=''){
 return source.split(/\r?\n/).flatMap(line=>{
  const match=matchCalendarEntry(line);if(!match)return [];
  const [,time,title]=match;
  return [{time,title,minutes:time.includes('–')?minutes(time.slice(6))-minutes(time.slice(0,5)):0}];
 });
}
export function calendarAddress(raw){
 const u=new URL(raw.trim());
 if(u.origin!=='https://calendar.google.com'||!/^\/calendar\/ical\/[^/]+\/(private-[\w-]+|public)\/basic\.ics$/.test(u.pathname)||u.username||u.password||u.search||u.hash)
  throw Error('Inserisci l’indirizzo iCal di Google Calendar.');
 return {url:u.href,calendar:u.pathname.split('/')[3]};
}
const encode=s=>btoa(Array.from(new TextEncoder().encode(s),c=>String.fromCharCode(c)).join('')).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
export function expandCalendar(ics,calendar,days){
 const component=new ICAL.Component(ICAL.parse(ics));
 if(component.name!=='vcalendar')throw Error('Risposta iCal non valida.');
 const windows=[...new Set(days)].sort().map(day=>{
  const start=new Date(day+'T00:00:00'),end=new Date(start);end.setDate(end.getDate()+1);
  return {day,start,end};
 });
 const result=new Map(windows.map(w=>[w.day,new Map()]));
 if(!windows.length)return result;
 const last=windows.at(-1).end;
 const events=component.getAllSubcomponents('vevent').map(c=>new ICAL.Event(c,{exceptions:[]}));
 const keyPrefix=encode(calendar)+'-';
 function add(event,identity,startTime,endTime){
  if(event.component.getFirstPropertyValue('status')==='CANCELLED')return;
  const start=startTime.toJSDate(),end=endTime.toJSDate();
  const key=keyPrefix+encode(JSON.stringify([event.uid,identity]));
  for(const w of windows){
   if(start>=w.end||end<w.start||(end<=w.start&&+end!==+start))continue;
   const from=new Date(Math.max(+start,+w.start)),until=new Date(Math.min(+end,+w.end));
   const time=startTime.isDate?'Tutto il giorno':clock(from)+'–'+(+until===+w.end?'24:00':clock(until));
   result.get(w.day).set(key,{key,time,title:safe(event.summary)||'Evento senza titolo'});
  }
 }
 const exceptions=events.filter(e=>e.isRecurrenceException());
 for(const e of exceptions)if(e.component.getFirstPropertyValue('status')!=='CANCELLED')add(e,e.recurrenceId.toString(),e.startDate,e.endDate);
 for(const e of events.filter(e=>!e.isRecurrenceException())){
  if(e.component.getFirstPropertyValue('status')==='CANCELLED')continue;
  if(!e.isRecurring()){add(e,'',e.startDate,e.endDate);continue;}
  const overrides=new Set(exceptions.filter(x=>x.uid===e.uid).map(x=>x.recurrenceId.toUnixTime()));
  const iterator=e.iterator();let t,n=0;
  while((t=iterator.next())&&t.toJSDate()<last){
   if(++n>250000)throw Error('La serie ricorrente supera il limite di importazione.');
   if(overrides.has(t.toUnixTime()))continue;
   const end=t.clone();end.addDuration(e.duration);add(e,t.toString(),t,end);
  }
 }
 return result;
}
const legacyMarker=/^\\?<!-- tempvs-gcal-seen:[\w-]+ [\w,-]* -->[ \t]*(?:\r?\n|$)/gm;
export function reconcile(markdown,events){
 const blocks=findDailyBlocks(markdown).filter(b=>!isLedger(b.source));
 if(blocks.length>1||findDailyBlocks(markdown,true).length!==findDailyBlocks(markdown).length)throw Error('Controlla i blocchi TEMPVS nella daily.');
 const block=blocks[0],source=block?.source||'';
 if(block&&!block.parts&&!isCanonicalDaily(source)&&isEstimateSource(source))throw Error('La daily contiene un blocco di stima.');
 const lines=source?source.split(/\r?\n/).filter(line=>!matchCalendarEntry(line)):[];
 const next=[...lines,...events.map(formatRow)].join('\n');
 let out=markdown;
 if(next!==source){
  const newline=markdown.includes('\r\n')?'\r\n':'\n';
  out=block?replaceDailyBlock(out,block,next):[out,'','```TEMPVS',next,'```',''].join(newline);
  if(!block&&!findDailyBlocks(out).length)throw Error('Chiudi il blocco di codice aperto nella daily.');
 }
 return out.replace(legacyMarker,'');
}
export class CalendarImport {
 constructor(plugin,fetchText){this.plugin=plugin;this.fetchText=fetchText;}
 sync(){
  if(!this.running)this.running=this.run().finally(()=>{this.running=null;});
  return this.running;
 }
 async run(){
  const p=this.plugin;await p.daily.ready;
  const days=new Map();
  for(const file of p.app.vault.getMarkdownFiles()){
   const day=p.daily.panelDay(file);
   if(day&&day>=p.calendar.since&&p.daily.dailyLocation(day).file?.path===file.path)days.set(day,file);
  }
  if(!days.size)return;
  const urls=[...p.calendar.urls];
  if(!urls.length)return;
  // A complete refresh lets the note store plain event lines without feed identifiers.
  const calendars=await Promise.all(urls.map(async raw=>{
   try{
    const {url,calendar}=calendarAddress(raw);
    return expandCalendar(await this.fetchText(url),calendar,days.keys());
   }catch{
    throw Error('Aggiornamento calendari interrotto. Verifica gli indirizzi iCal e riprova.');
   }
  }));
  const current=()=>!p.daily.destroyed&&urls.length===p.calendar.urls.length&&urls.every((url,i)=>url===p.calendar.urls[i]);
  let failures=0;
  for(const [day,file] of days){
   if(!current())return;
   const events=calendars.flatMap(feed=>[...feed.get(day).values()]);
   try{
    await p.daily.queue(async()=>{
     if(!current()||p.app.vault.getAbstractFileByPath(file.path)!==file)return;
     const before=await p.daily.readMarkdown(file);
     const after=reconcile(before,events);
     if(current()&&after!==before)await p.daily.replaceAllocationText(file,before,after);
    });
   }catch{failures++;}
  }
  if(failures)throw Error('Salva le note giornaliere interessate e riprova. Note da verificare: '+failures+'.');
 }
}

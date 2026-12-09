import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarRows,calendarAddress,expandCalendar,reconcile,CalendarImport} from '../obsidian/google-calendar.js';
import {normalizeArchive} from '../core/tempo-simple.js';
import {agendaTotals} from '../obsidian/agenda-totals.js';
import {findDailyBlocks,parseDailySource,prepareDailyPlan} from '../obsidian/daily-plan.js';

const calendar='school%40example.org';
const url='https://calendar.google.com/calendar/ical/'+calendar+'/private-012345/basic.ics';
const day='2026-11-28',next='2026-11-29';
const event=(props)=>['BEGIN:VEVENT',...props,'END:VEVENT'].join('\r\n');
const feed=(...events)=>['BEGIN:VCALENDAR','VERSION:2.0',...events,'END:VCALENDAR'].join('\r\n');
const appointment=event(['UID:1','DTSTART:20261128T110000','DTEND:20261128T120000','SUMMARY:Consiglio']);
const source=text=>findDailyBlocks(text)[0]?.source;
test('refresh migrates calendar metadata and preserves the other daily content',()=>{
 const events=[...expandCalendar(feed(appointment),calendar,[day]).get(day).values()];
 const first=reconcile('Appunti  \n',events);
 assert.ok(first.startsWith('Appunti  \n'));
 const [e]=calendarRows(source(first));
 assert.deepEqual(e,{title:'Consiglio',time:'11:00–12:00',minutes:60});
 assert.deepEqual(parseDailySource(source(first),[]),[]);
 assert.equal(reconcile(first,events),first);
 const old=['# Daily','```TEMPVS','Studio = 2h','Calendar · 11:00–12:00 · Consiglio <!-- gcal:key area:studio -->','```',
  '<!-- tempvs-gcal-seen:prefix key -->','\\<!-- tempvs-gcal-seen:other key -->','Appunti'].join('\r\n');
 const updated=reconcile(old,events);
 assert.equal(updated,['# Daily','```TEMPVS','Studio = 2h','Google Calendar · 11:00–12:00 · Consiglio','```','Appunti'].join('\r\n'));
 assert.equal(reconcile(updated,events),updated);
 assert.equal(calendarRows(source(reconcile(updated,[]))).length,0);
});
test('event titles resembling TEMPVS syntax remain plain calendar entries',()=>{
 const state=normalizeArchive({sessions:[]});
 for(const title of ['Treno 30m','Compito @2h = 1']){
  const source='Studio +10:00-11:00 -30m\nGoogle Calendar · 10:15–10:45 · '+title;
  const plan=prepareDailyPlan({source,date:day,blockId:'daily',state});
  assert.equal(plan.sessions.length,2);
  assert.equal(plan.records,undefined);
 }
});
test('recurrences, detached changes, skipped dates, all-day and overnight events',()=>{
 const days=[day,next,'2026-11-30'];
 const recurring=event(['UID:r','DTSTART:20261127T180000','DTEND:20261127T190000','RRULE:FREQ=DAILY;COUNT=4','EXDATE:20261129T180000','SUMMARY:Lezione']);
 const moved=event(['UID:r','RECURRENCE-ID:20261128T180000','DTSTART:20261129T160000','DTEND:20261129T170000','SUMMARY:Recupero']);
 const all=event(['UID:2','DTSTART;VALUE=DATE:20261128','DTEND;VALUE=DATE:20261130','SUMMARY:Festa']);
 const night=event(['UID:3','DTSTART:20261128T233000','DTEND:20261129T003000','SUMMARY:Viaggio']);
 const result=expandCalendar(feed(recurring,moved,all,night),calendar,days);
 assert.deepEqual([...result.get(day).values()].map(e=>e.time),['Tutto il giorno','23:30–24:00']);
 assert.deepEqual([...result.get(next).values()].map(e=>e.time),['16:00–17:00','Tutto il giorno','00:00–00:30']);
 assert.equal(result.get(days[2]).size,1);
});
test('imports only selected feeds into existing eligible daily notes, including after a move',async()=>{
 let body=feed(appointment);
 const files=[day,next,'2026-11-27','Progetto'].map(name=>({path:name+'.md',name,text:''}));
 const p={calendar:{since:day,urls:[url]},app:{vault:{getMarkdownFiles:()=>files,getAbstractFileByPath:path=>files.find(f=>f.path===path)}},
  daily:{queue:fn=>fn(),panelDay:f=>f.name==='Progetto'?null:f.name,dailyLocation:d=>({file:files.find(f=>f.name===d)}),
   readMarkdown:f=>f.text,replaceAllocationText:(f,old,after)=>{assert.equal(f.text,old);f.text=after;}}};
 const importer=new CalendarImport(p,async requested=>{assert.equal(requested,url);return body;});
 await importer.sync();
 assert.ok(files[0].text);assert.ok(files.slice(1).every(f=>!f.text));
 body=feed(appointment.replaceAll('20261128','20261129'));await importer.sync();
 assert.equal(calendarRows(source(files[0].text)).length,0);
 assert.equal(calendarRows(source(files[1].text))[0].title,'Consiglio');
 const snapshot=files.map(f=>f.text);
 p.calendar.urls.push(url.replace(calendar,'another'));
 await assert.rejects(importer.sync(),/Aggiornamento calendari interrotto/);
 assert.deepEqual(files.map(f=>f.text),snapshot);
 assert.throws(()=>calendarAddress('https://example.com/basic.ics'));
});

test('calendar overlaps with area-only daily sessions without consuming their area budget',()=>{
 const state=normalizeArchive({sessions:[]});
 const imported=expandCalendar(feed(appointment),calendar,[day]).get(day);
 const markdown=['```TEMPVS','@Studio = 2h','+10:45 30m','+11:30 30m','+ 30m','```'].join('\n');
 const daily=source(reconcile(markdown,[...imported.values()]));
 let nextId=0;
 const plan=prepareDailyPlan({source:daily,date:day,blockId:'daily',state,id:()=>String(++nextId)});
 const registered=plan.records.filter(record=>!record.planned);
 const events=calendarRows(daily);
 assert.equal(plan.budgets[0].assigned,90*60);
 assert.equal(plan.sessions.length,2);
 assert.equal(registered.length,0);
 assert.equal(plan.records.filter(record=>record.planned&&!record.start).length,1);
 assert.deepEqual(agendaTotals(day,plan.sessions,registered,events),{
  byArea:new Map([['Studio',60*60]]),chronological:75*60
 });
 assert.throws(()=>prepareDailyPlan({source:daily.replace('+11:30','+11:00'),date:day,blockId:'daily',state}),
  /sovrappongono/);
});

test('the chronological total unions timed intervals at midnight and ignores all-day events',()=>{
 const sessions=[{date:day,start:'23:55',end:'00:15',area:'Studio'}];
 const events=calendarRows([
  'Google Calendar · 00:05–00:20 · Arrivo',
  'Google Calendar · 00:08–00:12 · Promemoria',
  'Google Calendar · 23:50–24:00 · Partenza',
  'Google Calendar · Tutto il giorno · Festa'
 ].join('\n'));
 assert.deepEqual(agendaTotals(next,sessions,[],events),{
  byArea:new Map(),chronological:30*60
 });
});

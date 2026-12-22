import {durationLabel, mmss, sessionBounds} from '../core/tempo-core.js';
import {preciseClock} from './plain-syntax.js';

// Read-only summary of the references actually associated with a session.
export function timerSessionSummary(session,row,resolveResource){
 const notes=row?.linkedNotes??session?.linkedNotes??[];
 const description=String(row?.description||session?.description||
  (session?.title&&session.title!==session.area?session.title:'')).trim();
 const references=[],tasks=[],seenRefs=new Set(),seenTasks=new Set();
 const addTask=(key,title,done,availability)=>{
  if(!title||seenTasks.has(key))return;
  seenTasks.add(key);tasks.push({title,done:Boolean(done),availability});
 };
 for(const note of notes){
  if(!note?.path||seenRefs.has(note.path))continue;
  seenRefs.add(note.path);
  const model=resolveResource?.(note);
  const scope=note.path.split('#').slice(1).join('#');
  references.push({path:note.path,label:(model?.title||note.label||note.path)+(scope?' · '+scope:'')});
  const walk=nodes=>{for(const n of nodes||[]){
   const t=n.task;
   if(t) addTask((t.path||model.path)+'\0'+t.index,t.title,t.done,t.availability);
   walk(n.children);
  }};
  if(model)walk(model.roots);
 }
 for(const member of row?.members||[]){
  if(!seenRefs.has(member.path))addTask(member.path,member.label?.replace(/^⌚\s*/,''),false,undefined);
 }
 return {description,references,tasks,unassigned:!references.length};
}

// Build the visible projection from the timer observation and the read-only daily.
export function headingTimerSummary(session, timer, sessions) {
 const end = Number(timer.forecastEnd);
 const plannedEnd = Number(timer.plannedEnd);
 const total = timer.plannedSeconds + Math.max(0, (end - plannedEnd) / 1000);
 const percent = Math.min(100, Math.max(0, Math.floor(100 * timer.elapsedSeconds / Math.max(1, total))));
 const duration = seconds => durationLabel(seconds / 60);
 const label = task => (task.label || task.path).replace(/^⌚\uFE0F?\s*/, '');
 const changed = end - plannedEnd >= 1000;
 const conflicts = changed ? sessions.filter(other => {
   if (other.id === session.id || other.finished || other.dailyRetired || other.manualSuperseded || other.registerMinutes) return false;
   const bounds = sessionBounds(other);
   return +bounds.start < end && +bounds.end > plannedEnd && +bounds.start >= +sessionBounds(session).start;
 }).map(other => (other.area || other.title) + ' (' + preciseClock(sessionBounds(other).start) + ')') : [];
 return {
   context: (session.linkedNotes || []).filter(n => n.path.includes('#') && !n.path.includes('#^')).map(n => n.path.replace(/\.md#/i, '#').split('#').join(' › ')).join(' · '),
   current: timer.current ? label(timer.current) + ' · Tempo trascorso ' + mmss(timer.elapsed) : 'Tempo produttivo non assegnato',
   upcoming: timer.next.map(task => label(task) + ' (' + duration(task.seconds) + ')').join(' · '),
   progress: percent,
   hint: 'Sessione prevista ' + duration(timer.plannedSeconds) + (changed ? ' · aggiornata ' + duration(total) : '') +
     ' · ' + percent + '% · fine alle ' + preciseClock(new Date(end)),
   conflict: conflicts.length ? 'Sovrapposizione con ' + conflicts.join(', ') : ''
 };
}

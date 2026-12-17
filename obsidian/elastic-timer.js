import {sessionBounds,getPhase,localDateString} from '../core/tempo-core.js';
import {sequenceView,remainingSequenceWork} from './task-sequence.js';
import {preciseClock} from './plain-syntax.js';

// One-minute headroom avoids writing the vault every second. Only request it
// near the work boundary and only for unfinished sequence work or explicit hold.
export function extensionNeeded(s,now,isDone=()=>false){
 if(!s?.continuous||s.paused||s.finished)return false;
 const {start,end}=sessionBounds(s);
 if(now<+start||now>=+end)return false;
 const phase=getPhase(s,new Date(now)),info=sequenceView(s);
 if(phase.kind!=='work'||!info.current||isDone(info.current))return false;
 // Canonical single cycles have one focus phase followed by their break.
 if(+phase.start!==+start||+phase.end-now>5000)return false;
 return info.hold||remainingSequenceWork(s,isDone)*1000>+phase.end-now+1000;
}

// A deterministic edit plan: only the active canonical sequence and future
// overlapping rows of the SAME daily. Gaps absorb overruns; fixed events and
// other daily notes are never written. Refuse rather than corrupt history.
export function elasticChanges(state,blockId,key,seconds,now){
 if(!Number.isSafeInteger(seconds)||seconds<1||seconds>60)throw Error('Estensione TEMPVS non valida.');
 const records=state.history.filter(r=>r.registerBlock===blockId);
 const byId=new Map(records.map(r=>[r.sessionId,r]));
 const live=state.sessions.find(s=>s.id===key),row=byId.get(key);
 if(!live||!row?.canonical||!row.planned||!row.continuous||row.locked||row.conflict||live.finished||live.paused||
    row.actualWorkSeconds!==undefined||row.cycleAttributions!==undefined||live.phaseSchedule)
  throw Error('Estensione non disponibile per questa fascia; modifica la daily manualmente.');
 const {start,end}=sessionBounds(live);
 if(now<+start||now>=+end)throw Error('La fascia attiva è cambiata.');
 const phase=getPhase(live,new Date(now));
 if(phase.kind!=='work'||+phase.start!==+start)throw Error('Impossibile estendere una pausa o una fascia già divisa.');
 const duration=Math.round((+end-+start)/1000)+seconds;
 if(duration>86400)throw Error('Durata massima della sessione: 24 ore.');
 const changes=new Map([[key,{start:+start,end:+end+seconds*1000,minutes:duration/60}]]);
 let cursor=+end+seconds*1000;
 const ordered=state.sessions.filter(s=>s.id!==key&&!s.dailyRetired&&!s.manualSuperseded&&+sessionBounds(s).start>=+end)
  .sort((a,b)=>+sessionBounds(a).start-+sessionBounds(b).start);
 for(const s of ordered){
  const b=sessionBounds(s);
  if(+b.start>=cursor)break;
  const r=byId.get(s.id);
  if(!r?.canonical||!r.planned||r.locked||r.conflict||s.finished||s.actualSeconds>0||s.phaseSchedule||+b.start<=now)
   throw Error('Sforamento: una sessione bloccata, storica o di un’altra daily impedisce il posticipo automatico.');
  const to=cursor+(+b.end-+b.start);
  changes.set(s.id,{start:cursor,end:to,minutes:r.minutes});cursor=to;
 }
 return changes;
}
export function expectedElasticRow(row,change){
 const start=new Date(change.start);
 return {...row,date:localDateString(start),start:preciseClock(start),minutes:change.minutes,cycleMinutes:change.minutes};
}

// Calendar is read-only. Timed entries, including end-of-day, may overlap.
export function calendarConflict(event,day,sessions){
 const match=/^(\d\d):(\d\d)–(\d\d):(\d\d)$/.exec(event.time);
 if(!match)return false;
 const midnight=new Date(day+'T00:00:00');
 const instant=(h,m)=>{const d=new Date(midnight);d.setHours(Number(h),Number(m),0,0);return +d;};
 const start=instant(match[1],match[2]),end=instant(match[3],match[4]);
 if(end<=start)return false;
 return sessions.some(s=>{const b=sessionBounds(s);return +b.start<end&&+b.end>start;});
}

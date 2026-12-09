// Canonical daily syntax. Keep historical grammars in area-register.js.
const durationPattern = /^(?:(\d+)h(?:(\d+)m)?|(\d+)m)$/i;
export function canonicalMinutes(text, allowZero = false) {
 const match = durationPattern.exec(text);
 if (!match) throw Error('Usa una durata come 2h, 30m o 1h30m.');
 const [, hours, remainder, minutes] = match;
 const total = Number(hours || 0) * 60 + Number(remainder || minutes || 0);
 if (!Number.isSafeInteger(total) || total < (allowZero ? 0 : 1) || total > 1440 ||
     (hours !== undefined && remainder !== undefined && Number(remainder) >= 60))
  throw Error('Durata non valida: usa minuti interi, fino a 24h.');
 return total;
}
// Deliberately distinguish @Studio = 5h from an estimate such as @12h.
export const isCanonicalDaily = source => (source || '').split(/\r?\n/).some(line =>
 /^\s*@[^\d@+\[\]\r\n][^@+\[\]\r\n]*\s*=/.test(line));
export function canonicalBudget(line) {
 const match = /^@([^@=+\[\]\r\n]+?)\s*=\s*(\S+)$/.exec(line.trim());
 if (!match || !match[1].trim()) return null;
 const minutes = canonicalMinutes(match[2], true);
 return {name:match[1].trim(),value:String(minutes),unit:'m',plain:true,canonical:true};
}
export function canonicalRow(line) {
 const match = /^\+(?:(\d{2}:\d{2}))?\s+(\S+)(?:\s+\(([^()\s]+)\))?(?:\s+(\[\[[^\[\]\r\n|]+(?:\|[^\[\]\r\n|]+)?\]\]))?$/.exec(line.trim());
 if (!match) throw Error('Usa +09:00 2h (40m) [[Nota]] oppure + 1h.');
 const [, clock, duration, unit, wiki] = match;
 const minutes = canonicalMinutes(duration);
 const cycle = unit === undefined ? 30 : canonicalMinutes(unit);
 let start = null;
 if (clock) {
  const [h,m] = clock.split(':').map(Number);
  if (h > 47 || m > 59) throw Error('Orario non valido: usa HH:MM (00:00–47:59).');
  start = h * 60 + m;
  if (start + minutes > 2880) throw Error('La fascia oltrepassa il giorno successivo.');
 }
 return {minutes,cycle,start,wiki};
}
export function canonicalSlots(row) {
 const slots=[];
 for(let elapsed=0;elapsed<row.minutes;elapsed+=row.cycle){
  const at=row.start===null?null:row.start+elapsed;
  const start=at===null?null:String(Math.floor(at/60)%24).padStart(2,'0')+':'+String(at%60).padStart(2,'0');
  slots.push({minutes:Math.min(row.cycle,row.minutes-elapsed),start,dayOffset:at!==null&&at>=1440?1:0,singleCycle:true,planned:true});
 }
 return slots;
}

// Format a canonical row, refusing a representation that would lose timing
// precision or break/focus semantics. IDs are existing, hidden metadata.
export function canonicalDuration(minutes) {
 if(!Number.isSafeInteger(minutes)||minutes<1||minutes>1440)throw Error('La sintassi canonica richiede minuti interi positivi, fino a 24h.');
 const h=Math.floor(minutes/60),m=minutes%60;
 return (h?h+'h':'')+(m?m+'m':'');
}
/** @param {any} entry */
export function formatCanonicalRow(entry) {
 const {minutes,start,dayOffset,offsetMs,focusMinutes,customBreakMinutes,id}=entry;
 let cycle=entry.cycleMinutes;
 if(cycle==null&&focusMinutes!=null)cycle=focusMinutes*6/5;
 if(cycle==null)cycle=30;
 if(customBreakMinutes!=null&&customBreakMinutes!==cycle/6||
    focusMinutes!=null&&Math.abs(focusMinutes-cycle*5/6)>1e-8)
  throw Error('Focus e pausa non rappresentabili nella sintassi canonica 5:1.');
 if(offsetMs&&(!start||!Number.isSafeInteger(offsetMs)||offsetMs<0||offsetMs>=60000))throw Error('Precisione temporale non valida.');
 if(!start&&dayOffset)throw Error('Serve un orario per il giorno seguente.');
 let clock='';
 if(start){
  if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(start))throw Error('Orario non valido.');
  clock=String(Number(start.slice(0,2))+(dayOffset?24:0)).padStart(2,'0')+start.slice(2);
 }
 const notes=entry.notes??(entry.note?[entry.note]:[]);
 if(notes.length>1)throw Error('La riga canonica ammette una sola nota principale.');
 const wiki=notes.map(n=>'[['+n.path+(n.label&&n.label!==n.path?'|'+n.label:'')+']]').join('');
 const line='+'+clock+' '+canonicalDuration(minutes)+(cycle===30?'':' ('+canonicalDuration(cycle)+')')+(wiki?' '+wiki:'');
 const parsed=canonicalRow(line);
 if(offsetMs&&parsed.start+parsed.minutes===2880)throw Error('La fascia oltrepassa il giorno successivo.');
 if(id&&!/^[\w-]+$/.test(id))throw Error('Identificatore di sessione non valido.');
 if(id?.startsWith('slot-')&&minutes>cycle)throw Error('Un identificatore di sessione richiede una sola sessione.');
 return line+(offsetMs?' <!-- tempvs-start:'+offsetMs+' -->':'')+(id?' <!-- tempvs-allocation:'+id+' -->':'');
}

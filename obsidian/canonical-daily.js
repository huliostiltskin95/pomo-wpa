import {noteLinks} from './notes-integration.js';
// Canonical daily syntax: sessions belong to areas, never to notes.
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
// Q09: seconds are accepted only in daily session rows, not in budgets
// or task estimates. Preserve the existing minutes-only public helper.
function rowMinutes(text) {
 const match=/^(\d+)s$/i.exec(text);
 if(!match)return canonicalMinutes(text);
 const seconds=Number(match[1]);
 if(!Number.isSafeInteger(seconds)||seconds<1||seconds>86400)
  throw Error('Durata non valida: usa secondi interi positivi, fino a 24h.');
 return seconds/60;
}
function wholeSeconds(minutes) {
 const seconds=Math.round(minutes*60);
 if(!Number.isFinite(minutes)||Math.abs(minutes*60-seconds)>1e-8||seconds<1||seconds>86400)
  throw Error('La sintassi canonica richiede secondi interi positivi, fino a 24h.');
 return seconds;
}
function rowDuration(minutes) {
 const seconds=wholeSeconds(minutes);
 return seconds%60?seconds+'s':canonicalDuration(seconds/60);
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
// Candidate-only grammar: explicit opt-in, no default runtime change.
// Keep individual/metadata-bearing historical rows on the established reader.
// Shared lexical pass for canonical candidate rows. Offsets are UTF-16 in
// the original line; lexical recognition is not semantic validation.
export function canonicalRowTokens(line) {
 const input=line.trim();
 const offset=line.length-line.trimStart().length;
 const tokens=[];
 if(!input.startsWith('+'))return {tokens,error:'Usa +09:00 2h (40m) oppure + 1h [[Nota#Heading]].'};
 const prefix=/^\+(\d{2}:\d{2})(?=\s)/.exec(input);
 if(!prefix&&!/^\+\s/.test(input))return {tokens,error:'Orario o prefisso non valido.'};
 const size=prefix?prefix[0].length:1;
 tokens.push({from:offset,to:offset+size,kind:prefix?'time':'punctuation',value:input.slice(0,size)});
 let at=size;
 while(at<input.length){
  const whitespace=/^\s+/.exec(input.slice(at));
  if(whitespace){at+=whitespace[0].length;continue;}
  const match=/^(\[\[[^\[\]\r\n]+\]\]|\([^()\s]+\)|\+\d{2}:\d{2}|\S+)(?=\s|$)/.exec(input.slice(at));
  if(!match)return {tokens,error:'Parametro non valido.'};
  const value=match[1];
  const kind=value.startsWith('[[')?'wiki':value.startsWith('(')?'cycle':value.startsWith('+')?'time':'duration';
  tokens.push({from:offset+at,to:offset+at+value.length,kind,value});
  at+=value.length;
 }
 return {tokens,error:null};
}
function candidateRow(line) {
 const lexical=canonicalRowTokens(line);
 if(lexical.error)throw Error(lexical.error);
 const [prefix,...rest]=lexical.tokens;
 let clock=prefix.kind==='time'?prefix.value.slice(1):undefined,duration,unit;
 const links=[];
 for(const {value:token} of rest){
  if(token.startsWith('[[')){
   if(!noteLinks(token).length)throw Error('Wikilink non valido.');
   links.push(token);
  }else if(token.startsWith('(')){
   if(unit!==undefined)throw Error('Indica un solo ciclo.');
   unit=token.slice(1,-1);
  }else if(token.startsWith('+')){
   if(clock!==undefined)throw Error('Indica un solo orario di inizio.');
   if(!/^\+\d{2}:\d{2}$/.test(token))throw Error('Orario non valido.');
   clock=token.slice(1);
  }else{
   if(duration!==undefined)throw Error('Indica una sola durata complessiva.');
   duration=token;
  }
 }
 if(duration===undefined)throw Error('Indica la durata complessiva.');
 const visibleNoBreak=duration.endsWith('!');
 if(visibleNoBreak)duration=duration.slice(0,-1);
 const minutes=rowMinutes(duration),cycle=unit===undefined?30:rowMinutes(unit);
 let start=null;
 if(clock!==undefined){
  const [h,m]=clock.split(':').map(Number);
  if(h>47||m>59)throw Error('Orario non valido: usa HH:MM (00:00–47:59).');
  start=h*60+m;
  if(start+minutes>2880)throw Error('La fascia oltrepassa il giorno successivo.');
 }
 const linkedNotes=noteLinks(links.join(' '));
 if((/s$/i.test(duration)||unit!==undefined&&/s$/i.test(unit))&&cycle<minutes)throw Error('Per durate in secondi usa una singola sessione con ciclo esplicito.');
 return {minutes,cycle,start,...(visibleNoBreak?{visibleNoBreak:true}:{}),...(linkedNotes.length?{linkedNotes}:{})};
}
/** @param {string} line @param {{candidate?:boolean}} [options] */
export function canonicalRow(line,options={}) {
 if(options.candidate)return candidateRow(line);
 const match = /^\+(?:(\d{2}:\d{2}))?\s+([^\s\[]+)(?:\s+\(([^()\s]+)\))?(?:\s+\+(\d{2}:\d{2}))?((?:\s+\[\[[^\[\]\n]+\]\])*)$/.exec(line.trim());
 if (!match) throw Error('Usa +09:00 2h (40m) oppure + 1h [[Nota#Heading]].');
 const [, prefix, durationToken, unit, suffix, links] = match;
 const visibleNoBreak=durationToken.endsWith('!'),duration=visibleNoBreak?durationToken.slice(0,-1):durationToken;
 if(prefix&&suffix)throw Error('Indica un solo orario di inizio.');
 const clock=prefix||suffix,linkedNotes=noteLinks(links);
 const minutes = rowMinutes(duration);
 const cycle = unit === undefined ? (linkedNotes.length?minutes:30) : rowMinutes(unit);
 if(linkedNotes.length&&cycle<minutes)throw Error('Una riga con riferimenti rappresenta una sola sessione; indica le sessioni separatamente.');
 let start = null;
 if (clock) {
  const [h,m] = clock.split(':').map(Number);
  if (h > 47 || m > 59) throw Error('Orario non valido: usa HH:MM (00:00–47:59).');
  start = h * 60 + m;
  if (start + minutes > 2880) throw Error('La fascia oltrepassa il giorno successivo.');
 }
 if((/s$/i.test(duration)||unit!==undefined&&/s$/i.test(unit))&&cycle<minutes)throw Error('Per durate in secondi usa una singola sessione con ciclo esplicito.');
 return {minutes,cycle,start,...(visibleNoBreak?{visibleNoBreak:true}:{}),...(linkedNotes.length?{linkedNotes}:{})};
}
export function canonicalSlots(row) {
 const slots=[];
 const total=wholeSeconds(row.minutes),cycle=wholeSeconds(row.cycle);
 for(let elapsed=0;elapsed<total;elapsed+=cycle){
  const at=row.start===null?null:row.start*60+elapsed;
  const minute=at===null?null:Math.floor(at/60);
  const start=minute===null?null:String(Math.floor(minute/60)%24).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
  slots.push({minutes:Math.min(cycle,total-elapsed)/60,start,dayOffset:minute!==null&&minute>=1440?1:0,singleCycle:true,planned:true,...(row.visibleNoBreak?{visibleNoBreak:true,pauseMode:'off'}:{}),...(at!==null&&at%60?{offset:at%60}:{}),...(row.linkedNotes?{linkedNotes:row.linkedNotes}:{})});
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
/** @param {any} entry @param {{candidate?:boolean}} [options] */
export function formatCanonicalRow(entry,options={}) {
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
 const links=(entry.linkedNotes||[]).map(n=>' [['+n.path+(n.label&&n.label!==n.path?'|'+n.label:'')+']]').join('');
 // The candidate reader uses 30m for new groups, but identified and precise
 // rows still use the historical profile. Never write a lossy candidate row.
 const candidate=Boolean(options.candidate&&!id&&!offsetMs);
 const omitCycle=options.candidate?cycle===(candidate||!links?30:minutes):cycle===30||links&&cycle===minutes;
 const line='+'+clock+' '+rowDuration(minutes)+(entry.visibleNoBreak?'!':'')+(omitCycle?'':' ('+rowDuration(cycle)+')')+links;
 const parsed=canonicalRow(line,{candidate});
 if(options.candidate){
  if(Boolean(parsed.visibleNoBreak)!==Boolean(entry.visibleNoBreak))throw Error('Politica delle pause non rappresentabile senza perdita.');
  if(parsed.cycle!==cycle)throw Error('Ciclo non rappresentabile senza perdita.');
  const expected=(entry.linkedNotes||[]).map(n=>({path:n.path,label:n.label||n.path}));
  if(JSON.stringify(parsed.linkedNotes||[])!==JSON.stringify(expected))throw Error('Riferimenti non rappresentabili senza perdita.');
 }
 if(offsetMs&&parsed.start*60000+wholeSeconds(parsed.minutes)*1000+offsetMs>2880*60000)throw Error('La fascia oltrepassa il giorno successivo.');
 if(id&&!/^[\w-]+$/.test(id))throw Error('Identificatore di sessione non valido.');
 if(id?.startsWith('slot-')&&minutes>cycle)throw Error('Un identificatore di sessione richiede una sola sessione.');
 return line+(offsetMs?' <!-- tempvs-start:'+offsetMs+' -->':'')+(id?' <!-- tempvs-allocation:'+id+' -->':'');
}

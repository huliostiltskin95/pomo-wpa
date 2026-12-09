import {formatTime,localDateString,sessionBounds} from '../core/tempo-core.js';
import {taskTarget} from './task-syntax.js';
import {withMembers,membersOf,splitCredit} from './shared-sessions.js';
import {unifiedAllocationRow} from './daily-allocations.js';
import {isRegister,prepareDailyPlan} from './daily-plan.js';
import {legacyRecords} from './session-order.js';
import {canonicalSessionLine} from './canonical-session.js';

export function dayRecords(plugin,id){
 const binding=plugin.daily.bindings[id];
 if(!binding)return [];
 return isRegister(binding.source,plugin.config.areas)?plugin.state.history.filter(r=>r.registerBlock===id):
  legacyRecords(binding,plugin.config.areas,plugin.state.sessions.filter(s=>s.noteBlockId===id));
}
export function editable(row,session,now=Date.now()){
 return row.planned&&!row.conflict&&!session?.finished&&!session?.actualSeconds&&(!row.start||session&&+sessionBounds(session).start>now);
}
export function sessionLine(row,session,date){
 if(row.canonical)return canonicalSessionLine(row,session,date);
 const start=session?sessionBounds(session).start:null;
 const notes=row.linkedNotes||[];
 const text=unifiedAllocationRow({area:row.area,minutes:row.minutes,id:'slot-'+row.sessionId,
  start:start&&formatTime(start),dayOffset:start&&localDateString(start)!==date,
  offsetMs:start&&start.getSeconds()*1000+start.getMilliseconds(),cycleMinutes:session?.cycleMinutes??row.cycleMinutes,
  focusMinutes:session?.cycleMinutes||row.cycleMinutes?undefined:session?.workMinutes??row.focusMinutes,
  customBreakMinutes:session?.customBreakMinutes??row.customBreakMinutes});
 const wiki=notes.map(n=>'[['+n.path+(n.label&&n.path!==n.label?'|'+n.label:'')+']]').join(' ');
 const line=wiki?text.replace(/^- /,()=>'- '+wiki+' '):text;
 return row.members===undefined?line:withMembers(line,row.sessionId,row.members,row.locked);
}
// Materialize only affected shorthand groups. A legacy quick-plan is promoted as
// a unit because mixing its historical grammar with register rows changes meaning.
export function replaceSessionRows(binding,records,sessions,replacements){
 const lines=binding.source.split(/\r?\n/),byId=new Map(sessions.map(s=>[s.id,s]));
 const groups=new Map();
 for(const row of records){
  if(!groups.has(row.sourceRow))groups.set(row.sourceRow,[]);
  groups.get(row.sourceRow).push(row);
 }
 const legacy=records.some(r=>r.legacy);
 for(const [index,group] of [...groups].reverse()){
  if(!legacy&&!group.some(r=>replacements.has(r.sessionId)))continue;
  if(!Number.isInteger(index)||group.some(r=>!r.planned||r.conflict))throw Error('La riga contiene una registrazione o un conflitto da risolvere nella daily.');
  let count=1;
  if(group.some(r=>r.sessionNumber))while(/^\s+-\s*\d/.test(lines[index+count]||''))count++;
  lines.splice(index,count,...group.flatMap(r=>replacements.get(r.sessionId)??[sessionLine(r,byId.get(r.sessionId),binding.date)]));
 }
 return lines.join('\n');
}
export function liveTask(plugin,note){
 const t=plugin.taskSync.resolve(note);
 return t&&plugin.taskSync.files.get(t.path)?.find(task=>task.id===t.id&&!task.error);
}
export function assertCompatible(plugin,row,members,task){
 const norm=s=>s?.trim().toLowerCase();
 const sameFile=members.some(m=>taskTarget(m)?.path===task.path)||row.linkedNotes?.[0]?.path?.split('#')[0]?.replace(/(?:\.md)?$/i,'.md')===task.path;
 const explicit=norm(task.area),area=norm(row.area);
 if(explicit&&explicit!==area||members.some(m=>{const other=liveTask(plugin,m);return other?.area&&norm(other.area)!==area;}))
  throw Error('Conflitto di area. Verifica le aree esplicite delle task e della sessione.');
 if(!sameFile&&!plugin.taskSync.areas(task).some(a=>norm(a.name)===area))
  throw Error('Le task devono condividere l’area o il file.');
}
export function memberEdit(daily,id,expected,mutate){
 return daily.queue(async()=>{
  const b=daily.bindings[id],p=daily.plugin;
  if(!b||expected!==undefined&&b.source!==expected)throw Error('La daily è cambiata. Riapri la sessione.');
  const ctx=await daily.context(b.path);
  if(ctx?.block.source!==b.source)throw Error('La daily è cambiata.');
  const records=dayRecords(p,id),sessions=p.state.sessions,byId=new Map(sessions.map(s=>[s.id,s]));
  const edits=new Map();
  const update=(key,fn)=>{
   const row=records.find(r=>r.sessionId===key),s=byId.get(key);
   if(!row||!editable(row,s))throw Error('La sessione è iniziata o non è più disponibile.');
   const draft={...row,members:membersOf(row).map(m=>({...m})),linkedNotes:[...(row.linkedNotes||[])]};
   if(taskTarget(draft.linkedNotes[0]))draft.linkedNotes.shift();
   fn(draft);splitCredit(Math.round(row.minutes*60),draft.members);
   edits.set(key,[sessionLine(draft,s,b.date)]);
  };
  mutate(update);
  const source=replaceSessionRows(b,records,sessions,edits);
  if(source===b.source)return;
  const plan=prepareDailyPlan({source,date:b.date,blockId:id,state:p.state,previousSource:b.source,protectedBlockIds:daily.protectedBlocks(id)});
  if(plan.records.length!==records.length)throw Error('Numero di sessioni cambiato durante l’associazione.');
  await daily.commit({...ctx,...plan,originalSource:b.source,preserveSource:true});
 });
}

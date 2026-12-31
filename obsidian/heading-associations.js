import {fileTasks,taskNote} from './task-syntax.js';
import {eligibleBreakTask,dependencyIndex,tasksSnapshot,semanticTasks} from './break-task-policy.js';
import {validateSequence,sequenceCapacity,taskWorkSeconds} from './shared-sessions.js';
import {canonicalSessionLine} from './canonical-session.js';
import {sessionBounds,localDateString} from '../core/tempo-core.js';

// Match a unique ATX or Setext heading, ignoring YAML and fenced examples.
const norm=s=>s.trim().replace(/\s+#+\s*$/,'').normalize('NFC').toLowerCase();
export function headingRange(markdown,heading){
 const lines=markdown.split(/\r?\n/),headers=[];let fence=null,yaml=false;
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  if(i===0&&line.trim()==='---'){yaml=true;continue;}
  if(yaml){if(/^(?:---|\.\.\.)\s*$/.test(line))yaml=false;continue;}
  const marker=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if(fence){if(marker&&marker[1][0]===fence[0]&&marker[1].length>=fence.length&&!marker[2].trim())fence=null;continue;}
  if(marker){fence=marker[1];continue;}
  const atx=/^ {0,3}(#{1,6})[ \t]+(.+?)\s*$/.exec(line);
  if(atx){headers.push({line:i,from:i+1,level:atx[1].length,title:norm(atx[2])});continue;}
  if(line.trim()&&!/^\s*[-*+>]/.test(line)&&/^ {0,3}(?:=+|-+)\s*$/.test(lines[i+1]||'')){
   headers.push({line:i,from:i+2,level:lines[i+1].trim()[0]==='='?1:2,title:norm(line)});i++;
  }
 }
 const matches=headers.filter(h=>h.title===norm(heading));
 if(matches.length!==1)throw Error(matches.length?'Heading ambiguo: '+heading:'Heading non trovato: '+heading);
 const h=matches[0];return {from:h.from,to:headers.find(n=>n.line>h.line&&n.level<=h.level)?.line??lines.length};
}
export function headingTasks(markdown,heading,options={}){
 const {from,to}=headingRange(markdown,heading);
 return fileTasks(markdown,false,options).filter(t=>t.index>=from&&t.index<to&&!t.error);
}
function headingRef(note){const i=note.path.indexOf('#');return i>=0&&!note.path.slice(i+1).startsWith('^')?{path:note.path.slice(0,i),heading:note.path.slice(i+1)}:null;}
// Allocate an ordered heading sequence across the source row's individual
// slots exactly once. Evaluate the pause policy of each prospective slot,
// not of the entire heading. A portion is a fixed slice of the task estimate.
export function headingMemberParts(rows,members,defaults,canAssign=()=>true){
 if(rows.length===1){
  if(members.some((member,index)=>!canAssign(rows[0],member,index)))throw Error('Task non idonea nel giorno della sessione.');
  validateSequence({...rows[0],continuous:true,members},Math.round(rows[0].minutes*60),defaults);
  return [members];
 }
 let member=0,remaining=members[0]?.seconds??0;
 const parts=rows.map(row=>{
  const gross=Math.round(row.minutes*60);
  const part=[];let used=0;
  while(member<members.length){
   const current=members[member];
   if(!canAssign(row,current,member))break;
   // A regular task can turn an all-noBreak slot into a mixed slot. Never
   // overfill it under that new policy or reorder the remaining sequence.
   const capacity=sequenceCapacity({...row,continuous:true,members:[...part,current]},gross,defaults);
   const seconds=Math.min(Math.max(0,capacity-used),remaining);
   if(seconds<=0)break;
   part.push({...current,seconds,portion:true});
   used+=seconds;remaining-=seconds;
   if(remaining===0){member++;remaining=members[member]?.seconds??0;}
   else break;
  }
  validateSequence({...row,continuous:true,members:part},Math.round(row.minutes*60),defaults);
  return part;
 });
 if(member<members.length)throw Error('Capacità insufficiente per le task dell’heading nel gruppo.');
 return parts;
}

// Materialize once into the existing daily member metadata. An explicit member
// list (including an empty list) is a user decision and must not be overwritten.
/** @param {any} daily @param {any} plan @param {any} context @param {(message:string)=>void} [warn] */
export async function materializeHeadings(daily,plan,context,warn){
 const p=daily.plugin,sync=p.taskSync;
 if(!sync||!plan.records||plan.date<localDateString())return plan.source;
 const byId=new Map(plan.sessions.map(s=>[s.id,s]));
 const eligible=r=>r.canonical&&r.planned&&!r.completed&&!r.locked&&!r.conflict&&r.members===undefined&&r.linkedNotes?.some(headingRef)&&(!r.start||byId.has(r.sessionId)&&+sessionBounds(byId.get(r.sessionId)).start>Date.now());
 const groups=new Map();
 for(const r of plan.records){const group=groups.get(r.sourceRow)||[];group.push(r);groups.set(r.sourceRow,group);}
 // Never rewrite only a subset of a grouped source row.
 const rows=[...groups.values()].filter(group=>group.every(eligible));
 if(!rows.length)return plan.source;
 const docs=new Map();
 for(const file of p.app.vault.getMarkdownFiles())docs.set(file.path,await daily.readMarkdown(file));
 const native=tasksSnapshot(p),lineMap=new Map([...docs].map(([path,text])=>[path,text.split(/\r?\n/)]));
 const deps=native===null?dependencyIndex(docs.values()):semanticTasks(native,lineMap,[]).deps;
 const lines=plan.source.split(/\r?\n/);
 const replacements=new Map(),pending=[];
 for(const group of rows){
  const r=group[0];
  // A non-slot allocation marker identifies an import even on one row.
  // Replacing it with a slot ID would make legacy import non-idempotent.
  const allocation=/<!-- tempvs-allocation:([\w-]+) -->/.exec(lines[r.sourceRow]);
  if(allocation&&(group.length>1||!allocation[1].startsWith('slot-'))){
   warn?.('Riga '+(r.sourceRow+1)+': associazione automatica delle task dell’heading omessa per preservare il marker di assegnazione storico.');
   continue;
  }
  // During the resource-first transition only an unambiguous single routine may use the old sequence materializer.
  if(r.linkedNotes.length!==1)continue;
  const found=[],seen=new Set();
  for(const note of r.linkedNotes){
   const ref=headingRef(note);if(!ref)continue;
   const file=p.app.metadataCache?.getFirstLinkpathDest?.(ref.path,context.file.path)||p.app.vault.getAbstractFileByPath(ref.path)||p.app.vault.getAbstractFileByPath(ref.path+'.md');
   if(!file||!docs.has(file.path))throw Error('Nota del riferimento non trovata: '+ref.path);
   const source=docs.get(file.path),range=headingRange(source,ref.heading);
   const scoped=fileTasks(source,false,{candidate:sync.candidateTaskGrammar===true}).filter(t=>t.index>=range.from&&t.index<range.to);
   // Do not turn ordinary/mixed resources into task quotas, even if ordinary tasks are done.
   if(!scoped.length||scoped.some(t=>t.error||t.noBreak!==true))continue;
   let tasks=scoped.map(t=>({...t,path:file.path}));
   if(native!==null)tasks=semanticTasks(native,lineMap,tasks).tasks;
   for(const t of tasks){
    const key=t.path+'#'+(t.id||t.index);
    if(seen.has(key)||!group.some(row=>eligibleBreakTask(t,row.date,deps,{includeUndated:true}))||t.area&&t.area.toLowerCase()!==r.area.toLowerCase())continue;
    const seconds=taskWorkSeconds(t);if(!seconds)continue;
    seen.add(key);found.push({...t,workSeconds:seconds});
   }
  }
  if(!found.length)continue;
  const members=found.map(t=>({...taskNote({...t,id:t.id||'pending-'+t.index}),seconds:t.workSeconds}));
  const canAssign=(row,member,index)=>eligibleBreakTask(found[index],row.date,deps,{includeUndated:true});
  headingMemberParts(group,members,p.state.defaults,canAssign);
  pending.push({group,found,canAssign});
 }
 // Validate all groups before identifying any task (which may write its ID).
 const identifiedLines=new Map();
 for(const {group,found,canAssign} of pending){
  const members=[];
  for(const t of found){
   // Refresh the text from disk; earlier ID writes must not invalidate later tasks.
   const file=p.app.vault.getAbstractFileByPath(t.path),current=await daily.readMarkdown(file);
   const key=t.path+'\0'+t.index;
   const previous=identifiedLines.get(key);
   const live=sync.index(t.path,current).find(n=>n.index===t.index&&(n.line===t.line||previous?.original===t.line&&previous.identified===n.line));
   if(!live)throw Error('Una task dell’heading è cambiata. Riapri la daily.');
   const identified=await sync.identify({...live,actionable:t.actionable});
   identifiedLines.set(key,{original:t.line,identified:identified.line});
   members.push({...taskNote(identified),seconds:t.workSeconds});
  }
  const parts=headingMemberParts(group,members,p.state.defaults,canAssign);
  replacements.set(group[0].sourceRow,group.map((row,i)=>canonicalSessionLine({...row,continuous:true,members:parts[i]},byId.get(row.sessionId),plan.date)));
 }
 for(const [index,replacement] of [...replacements].sort((a,b)=>b[0]-a[0]))lines.splice(index,1,...replacement);
 return replacements.size?lines.join('\n'):plan.source;
}

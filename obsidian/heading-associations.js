import {fileTasks,taskNote} from './task-syntax.js';
import {eligibleBreakTask,dependencyIndex,tasksSnapshot,semanticTasks} from './break-task-policy.js';
import {validateSequence,taskWorkSeconds} from './shared-sessions.js';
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
// Materialize once into the existing daily member metadata. An explicit member
// list (including an empty list) is a user decision and must not be overwritten.
export async function materializeHeadings(daily,plan,context){
 const p=daily.plugin,sync=p.taskSync;
 if(!sync||!plan.records||plan.date<localDateString())return plan.source;
 const byId=new Map(plan.sessions.map(s=>[s.id,s]));
 const rows=plan.records.filter(r=>r.canonical&&r.planned&&!r.locked&&!r.conflict&&r.members===undefined&&r.linkedNotes?.some(headingRef)&&(!r.start||byId.has(r.sessionId)&&+sessionBounds(byId.get(r.sessionId)).start>Date.now()));
 if(!rows.length)return plan.source;
 const docs=new Map();
 for(const file of p.app.vault.getMarkdownFiles())docs.set(file.path,await daily.readMarkdown(file));
 const native=tasksSnapshot(p),lineMap=new Map([...docs].map(([path,text])=>[path,text.split(/\r?\n/)]));
 const deps=native===null?dependencyIndex(docs.values()):semanticTasks(native,lineMap,[]).deps;
 const lines=plan.source.split(/\r?\n/);
 for(const r of rows){
  const found=[],seen=new Set();
  for(const note of r.linkedNotes){
   const ref=headingRef(note);if(!ref)continue;
   const file=p.app.metadataCache?.getFirstLinkpathDest?.(ref.path,context.file.path)||p.app.vault.getAbstractFileByPath(ref.path)||p.app.vault.getAbstractFileByPath(ref.path+'.md');
   if(!file||!docs.has(file.path))throw Error('Nota del riferimento non trovata: '+ref.path);
   let tasks=headingTasks(docs.get(file.path),ref.heading,{candidate:sync.candidateTaskGrammar===true}).map(t=>({...t,path:file.path}));
   if(native!==null)tasks=semanticTasks(native,lineMap,tasks).tasks;
   for(const t of tasks){
    const key=t.path+'#'+(t.id||t.index);
    if(seen.has(key)||!eligibleBreakTask(t,r.date,deps,{includeUndated:true})||t.area&&t.area.toLowerCase()!==r.area.toLowerCase())continue;
    const seconds=taskWorkSeconds(t);if(!seconds)continue;
    seen.add(key);found.push({...t,workSeconds:seconds});
   }
  }
  if(!found.length)continue;
  const draft={...r,continuous:true,members:found.map(t=>({...taskNote({...t,id:t.id||'pending-'+t.index}),seconds:t.workSeconds}))};
  validateSequence(draft,Math.round(r.minutes*60),p.state.defaults);
  draft.members=[];
  for(const t of found){
   // Refresh the text from disk; earlier ID writes must not invalidate later tasks.
   const file=p.app.vault.getAbstractFileByPath(t.path),current=await daily.readMarkdown(file);
   const live=sync.index(t.path,current).find(n=>n.index===t.index&&n.line===t.line);
   if(!live)throw Error('Una task dell’heading è cambiata. Riapri la daily.');
   const identified=await sync.identify({...live,actionable:t.actionable});
   draft.members.push({...taskNote(identified),seconds:t.workSeconds});
  }
  lines[r.sourceRow]=canonicalSessionLine(draft,byId.get(r.sessionId),plan.date);
 }
 return lines.join('\n');
}

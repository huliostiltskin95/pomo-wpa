import {localDateString,sessionBounds} from '../core/tempo-core.js';

// The selector edits a distinct future daily row, never an active timer.
export function nextBreakTarget(sessions,phase,active){
 if(phase?.kind!=='break')return null;
 const boundary=+phase.end;
 if(active&&boundary<+sessionBounds(active).end)return null;
 return sessions.filter(s=>!s.finished&&!s.paused&&!s.dailyRetired&&!s.manualSuperseded&&s.noteBlockId&&+sessionBounds(s).start>=boundary)
  .sort((a,b)=>+sessionBounds(a).start-+sessionBounds(b).start)[0]||null;
}
const visible=line=>String(line||'').replace(/<!--.*?-->|(\x60+).*?\1/g,' ');
export function tasksDates(line){
 const text=visible(line);
 const date=(emoji,field)=>new RegExp(emoji+'\\s*(\\d{4}-\\d{2}-\\d{2})','u').exec(text)?.[1]||new RegExp('(?:\\[|\\()'+field+'::\\s*(\\d{4}-\\d{2}-\\d{2})(?:\\]|\\))','iu').exec(text)?.[1];
 return {start:date('🛫','start'),scheduled:date('⏳','scheduled'),due:date('📅','due')};
}
export function eligibleBreakTask(task,day,dependencies,{includeUndated=false}={}){
 if(!task||task.error||!(task.actionable??(!task.done&&/^\s*(?:[-*+]|\d+[.)])\s+\[[ \/]\]\s+/u.test(task.line||''))))return false;
 const {start,scheduled,due}=task.dates||tasksDates(task.line);
 if(start&&start>day||scheduled&&scheduled>day)return false;
 if(!includeUndated&&!start&&!scheduled&&!due)return false;
 // Unknown or ambiguous dependency IDs fail closed.
 return (task.depends||[]).every(id=>dependencies.get(id)===true);
}
export function breakTaskCandidates(tasks,session,dependencies,options={}){
 const day=localDateString(sessionBounds(session).start),capacity=options.capacity??Math.round((+sessionBounds(session).end-+sessionBounds(session).start)/1000);
 return tasks.filter(t=>eligibleBreakTask(t,day,dependencies,options)&&(!options.compatible||options.compatible(t)))
  .map(t=>{const residual=Math.max(0,Number(options.remaining?.(t)??t.count*(t.seconds??t.minutes*60))||0);
   return {...t,residual,fits:residual>0&&residual<=capacity,dates:t.dates||tasksDates(t.line)};})
  .sort((a,b)=>(b.priority??2)-(a.priority??2)||(a.dates.due||'9999').localeCompare(b.dates.due||'9999')||Number(b.fits)-Number(a.fits)||a.residual-b.residual||a.path.localeCompare(b.path)||a.index-b.index);
}
// Include dependencies from ordinary Markdown tasks, not just estimated tasks.
export function dependencyIndex(documents){
 const result=new Map(),duplicates=new Set();
 for(const markdown of documents){
  let fence=null,frontmatter=false;
  for(const [i,line] of String(markdown).split(/\r?\n/).entries()){
   if(i===0&&line.trim()==='---'){frontmatter=true;continue;}
   if(frontmatter){if(/^(?:---|\.\.\.)\s*$/.test(line))frontmatter=false;continue;}
   const marker=/^\s*(\x60{3,}|~{3,})(.*)$/.exec(line);
   if(fence){if(marker&&marker[1][0]===fence[0]&&marker[1].length>=fence.length&&!marker[2].trim())fence=null;continue;}
   if(marker){fence=marker[1];continue;}
   const match=/^\s*(?:[-*+]|\d+[.)])\s+\[([^\]])\]\s+/.exec(line);
   if(!match)continue;
   const id=/🆔\s*([\w-]+)/u.exec(visible(line))?.[1];
   if(!id)continue;
   if(result.has(id))duplicates.add(id);
   // Default Tasks DONE and CANCELLED statuses do not block dependent tasks.
   result.set(id,/[xX-]/.test(match[1]));
  }
 }
 for(const id of duplicates)result.set(id,false);
 return result;
}

// Read-only snapshot of Tasks' own interpretation, including inferred dates and
// custom statuses. Compare original Markdown before trusting cached values.
export const terminalStatus=type=>['DONE','CANCELLED','NON_TASK'].includes(type);
export const actionableStatus=type=>['TODO','IN_PROGRESS'].includes(type);
export function tasksSnapshot(plugin){
 const tasksPlugin=plugin.app.plugins?.getPlugin?.('obsidian-tasks')||plugin.app.plugins?.plugins?.['obsidian-tasks'];
 if(!tasksPlugin)return null;
 try{
  // getTasks is read-only here and includes dependencies hidden by Global Query.
  const list=typeof tasksPlugin.getTasks==='function'?tasksPlugin.getTasks():tasksPlugin.apiV1?.queryTasks?.('');
  if(!Array.isArray(list))return null;
  return list;
 }catch{return null;}
}
export function semanticTasks(list,documents,tasks){
 const byLine=new Map(),deps=new Map(),duplicates=new Set();
 const date=v=>v?.formatAsDate?.()||v?.format?.('YYYY-MM-DD')||undefined;
 for(const t of list){
  const path=t.path,index=t.lineNumber,line=documents.get(path)?.[index];
  if(line!==t.originalMarkdown)continue;
  const status=t.status?.type;
  byLine.set(path+'\0'+index,{actionable:actionableStatus(status),dates:{start:date(t.start||t.startDate),scheduled:date(t.scheduled||t.scheduledDate),due:date(t.due||t.dueDate)},depends:[...(t.dependsOn||[])]});
  if(t.id){if(deps.has(t.id))duplicates.add(t.id);deps.set(t.id,terminalStatus(status));}
 }
 for(const id of duplicates)deps.set(id,false);
 return {tasks:tasks.flatMap(t=>{const entry=byLine.get(t.path+'\0'+t.index);return entry?[{...t,...entry}]:[];}),deps};
}

import {localDateString,sessionBounds,getPhase} from '../core/tempo-core.js';
import {taskWorkSeconds} from './shared-sessions.js';

// An internal pause targets only the next cycle, not the entire remaining interval.
export function nextBreakTarget(sessions,phase,active){
 if(phase?.kind!=='break')return null;
 const boundary=+phase.end;
 if(active&&boundary<+sessionBounds(active).end){
  if(!active.noteBlockId||active.finished||active.paused)return null;
  const work=getPhase(active,new Date(boundary));
  if(work.kind!=='work'||+work.end<=boundary)return null;
  const end=+sessionBounds(active).end;
  const following=+work.end<end?getPhase(active,work.end):null;
  const until=following?.kind==='break'?+following.end:+work.end;
  return {...active,timerStartedAt:new Date(boundary).toISOString(),timerEndsAt:new Date(until).toISOString(),internalBoundary:boundary};
 }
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
  .map(t=>{const residual=t.unestimated?null:Math.max(0,Number(options.remaining?.(t)??taskWorkSeconds(t))||0);
   return {...t,residual,fits:residual!==null&&residual>0&&residual<=capacity,dates:t.dates||tasksDates(t.line)};})
  .sort((a,b)=>(b.priority??2)-(a.priority??2)||(a.dates.due||'9999').localeCompare(b.dates.due||'9999')||Number(b.fits)-Number(a.fits)||(a.residual??Infinity)-(b.residual??Infinity)||a.path.localeCompare(b.path)||a.index-b.index);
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
   const id=/🆔\s*([\w-]+)/u.exec(visible(line))?.[1]||/(?:\[|\()id::\s*([\w-]+)/iu.exec(visible(line))?.[1];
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
  if(!Array.isArray(list))return [];
  return list;
 }catch{return [];}
}
export function semanticTasks(list,documents,tasks){
 const byLine=new Map(),deps=new Map(),duplicates=new Set();
 const date=v=>{const s=v?.formatAsDate?.()||v?.format?.('YYYY-MM-DD');return /^\d{4}-\d{2}-\d{2}$/.test(s||'')?s:undefined;};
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

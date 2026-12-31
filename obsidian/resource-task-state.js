import {eligibleBreakTask} from './break-task-policy.js';
// Public Tasks API adapter. The Tasks query engine owns dates, statuses,
// priority ordering and dependency resolution. If it cannot identify the
// exact indexed line, fail closed instead of guessing its availability.
const key=t=>t.path+'\0'+t.lineNumber;
function exactPathQuery(path){
 const escaped=Array.from(path).map(c=>'\\^$.*+?()[]{}|/'.includes(c)?'\\'+c:c).join('');
 return 'path regex matches /^'+escaped+'$/';
}
export function queryResourceTaskState(api,path,day,tasks){
 const unknown=message=>({issues:[message],tasks:tasks.map(t=>({...t,availability:'unknown'}))});
 if(typeof api?.queryTasks!=='function')return unknown('Obsidian Tasks non espone queryTasks: idoneità non verificabile.');
 if(!/^\d{4}-\d\d-\d\d$/.test(day)||/[\r\n]/.test(path))return unknown('Data o percorso non rappresentabile nella query Tasks.');
 try{
  const query=extra=>api.queryTasks([exactPathQuery(path),extra].filter(Boolean).join('\n'),path).filter(t=>t.path===path);
  const all=query('sort by priority');
  const priorities=new Map();
  const matched=new Map(all.map((t,i)=>{
   // Tasks supplies priority order. Equal priorities share a rank so the
   // document order is deterministic even when its cache was rebuilt.
   if(t.priority==null)return [key(t),{t,rank:i}];
   if(!priorities.has(t.priority))priorities.set(t.priority,i);
   return [key(t),{t,rank:priorities.get(t.priority)}];
  }));
  const set=extra=>new Set(query(extra).map(key));
  const open=set('not done'),blocked=set('is blocked');
  // Tasks may include undated tasks in starts-after queries.
  // Require an actual date while preserving native Tasks semantics.
  const starts=set('has start date');
  const scheduled=set('has scheduled date');
  const future=new Set([
   ...[...set('starts after '+day)].filter(k=>starts.has(k)),
   ...[...set('scheduled after '+day)].filter(k=>scheduled.has(k))
  ]);
  const overdue=set('due before '+day);
  let missing=0;
  const result=tasks.flatMap(task=>{
   if(task.unestimated||task.error)return [task];
   const k=path+'\0'+task.index,entry=matched.get(k);
   // Appending a TEMPVS block ID does not change checkbox status, task ID,
   // dependencies or dates. The Tasks cache can still show the preceding line
   // while the user is switching segments. Other Markdown changes fail closed.
   const beforeId=task.id?.startsWith('tv-')&&task.line.endsWith(' ^'+task.id)
    ?task.line.slice(0,-task.id.length-2):null;
   if(!entry||(entry.t.originalMarkdown!==task.line&&entry.t.originalMarkdown!==beforeId)){
    missing++;return [{...task,availability:'unknown'}];
   }
   const status=entry.t.status?.type;
   if(status==='NON_TASK')return [];
   const done=status==='DONE'||status==='CANCELLED'||!open.has(k);
   const availability=done?'done':future.has(k)?'future':blocked.has(k)||status==='ON_HOLD'?'blocked':
    status==='TODO'||status==='IN_PROGRESS'?'ready':'unknown';
   return [{...task,done,availability,overdue:overdue.has(k),priorityRank:entry.rank,tasksId:entry.t.id,tasksDependsOn:entry.t.dependsOn}];
  });
  return {tasks:result,issues:missing?['Alcune task non sono ancora identificabili nella cache o nei filtri di Obsidian Tasks.']:[]};
 }catch(error){return unknown('Interrogazione Obsidian Tasks non riuscita: '+String(error?.message||error));}
}

// Used only for planning when Obsidian Tasks is absent. Its custom statuses
// and inferred dates must always come from its own query engine when installed.
export function markdownResourceTaskState(files,tasks,day){
 const dependencies=new Map();
 for(const indexed of files.values())for(const task of indexed){
  if(task.taskId)dependencies.set(task.taskId,!dependencies.has(task.taskId)&&task.done===true);
 }
 return {issues:[],tasks:tasks.map(task=>({...task,
  availability:task.done?'done':eligibleBreakTask(task,day,dependencies,{includeUndated:true})?'ready':'blocked',
  priorityRank:-(task.priority??2)}))};
}

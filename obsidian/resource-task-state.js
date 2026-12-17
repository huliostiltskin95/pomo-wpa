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
  const matched=new Map(all.map((t,i)=>[key(t),{t,rank:i}]));
  const set=extra=>new Set(query(extra).map(key));
  const open=set('not done'),blocked=set('is blocked');
  const future=new Set([...set('starts after '+day),...set('scheduled after '+day)]);
  const overdue=set('due before '+day);
  let missing=0;
  const result=tasks.flatMap(task=>{
   if(task.unestimated||task.error)return [task];
   const k=path+'\0'+task.index,entry=matched.get(k);
   if(!entry||entry.t.originalMarkdown!==task.line){missing++;return [{...task,availability:'unknown'}];}
   const status=entry.t.status?.type;
   if(status==='NON_TASK')return [];
   const done=!open.has(k);
   const availability=done?'done':future.has(k)?'future':blocked.has(k)||status==='ON_HOLD'?'blocked':
    status==='TODO'||status==='IN_PROGRESS'?'ready':'unknown';
   return [{...task,done,availability,overdue:overdue.has(k),priorityRank:entry.rank,tasksId:entry.t.id,tasksDependsOn:entry.t.dependsOn}];
  });
  return {tasks:result,issues:missing?['Alcune task non sono ancora identificabili nella cache o nei filtri di Obsidian Tasks.']:[]};
 }catch(error){return unknown('Interrogazione Obsidian Tasks non riuscita: '+String(error?.message||error));}
}

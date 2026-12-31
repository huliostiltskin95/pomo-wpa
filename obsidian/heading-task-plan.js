import {orderedResourceNodes,resourceOrderKey} from './resource-task-order.js';
import {taskNote,taskTarget} from './task-syntax.js';

export function headingTaskCandidate(row){
 return !!row&&row.planned!==false&&!row.completed&&!row.locked&&!row.conflict&&!row.continuous&&
  !row.members?.length&&row.actualWorkSeconds===undefined&&
  !row.linkedNotes?.some(taskTarget)&&row.linkedNotes?.some(note=>/^.*#[^#^].*$/.test(note.path));
}

function availableEstimate(sync,task,estimate,sessionId){
 if(!task.id)return estimate;
 const rows=sync.stats(task).rows;
 // Existing explicit allocations reserve their individual shares. Actual
 // records already expose their measured share through TaskSync.stats.
 const assigned=rows.filter(row=>row.sessionId!==sessionId).reduce((sum,row)=>sum+Math.round(row.minutes*60),0);
 return Math.max(0,estimate-assigned);
}

export function planHeadingTasks(plugin,row,sourcePath,budgetSeconds,excludedKeys=[]){
 const segments=[],excluded=new Set(excludedKeys),seen=new Set();
 let free=Math.max(0,Math.floor(budgetSeconds));
 const sync=plugin.taskSync;
 if(!sync||!headingTaskCandidate(row))return {segments,unassignedSeconds:free};
 for(const note of row.linkedNotes){
  if(!note.path.includes('#')||!free)continue;
  const model=sync.resourceTasks(note,sourcePath,row.date||row.registerDay,true);
  if(!model)continue;
  const ordered=nodes=>orderedResourceNodes(nodes,row.resourceOrder,model.mode==='routine');
  function visit(nodes){
   for(const node of ordered(nodes)){
    if(!free)break;
    if(!node.workUnit){visit(node.children);continue;}
    const task=node.task;
    if(task.done||task.availability!=='ready'||!node.seconds||
       task.area&&task.area.toLowerCase()!==row.area?.toLowerCase())continue;
    const identity=task.path+'\0'+task.index;
    if(seen.has(identity))continue;
    seen.add(identity);
    const key=resourceOrderKey(task);
    if(excluded.has(key))continue;
    const remainingSeconds=availableEstimate(sync,task,node.seconds,row.sessionId);
    const seconds=Math.min(free,remainingSeconds);
    if(!seconds)continue;
    const ref=task.id?taskNote(task):null;
    segments.push({key,label:task.title,path:ref?.path??null,note:ref,task,remainingSeconds,seconds,
     sourcePath,resource:note,mode:model.mode,day:row.date||row.registerDay});
    free-=seconds;
   }
  }
  visit(model.roots);
 }
 return {segments,unassignedSeconds:free};
}

// Only a segment actually starting needs a durable register reference. Reuse
// TaskSync's guarded Markdown edit so the source task keeps its existing body.
export async function identifyHeadingSegment(plugin,segment){
 const sync=plugin.taskSync;
 const {task}=await sync.refreshTask(segment.task);
 if(task.line!==segment.task.line)throw Error('La task è cambiata prima dell’avvio.');
 const model=sync.resourceTasks(segment.resource,segment.sourcePath,segment.day,true);
 const ready=model?.units.find(n=>n.task.index===task.index&&n.task.line===task.line&&n.task.availability==='ready');
 if(!ready)throw Error('La task non è più disponibile per questa sezione.');
 const identified=await sync.identify({...task,actionable:true});
 const note=taskNote(identified);
 return {...segment,key:resourceOrderKey(identified),path:note.path,note,task:identified,mode:model.mode};
}

import {taskWorkSeconds} from './shared-sessions.js';

// Read-only projection of the indexed tasks. Obsidian's cached headings and
// list item parents determine scope and hierarchy; never use a global text match.
const lineOf=item=>item.position.start.line;
const normal=text=>String(text).normalize('NFC').trim();
export function resourceTaskModel(tasks,headings=[],listItems=[],heading){
 const ordered=[...headings].sort((a,b)=>lineOf(a)-lineOf(b));
 let from=-1,to=Infinity;
 if(heading!==undefined){
  const hits=ordered.filter(h=>normal(h.heading)===normal(heading));
  if(hits.length!==1)return {mode:'ordinary',roots:[],units:[],remainingSeconds:0,issues:[hits.length?'Heading ambiguo.':'Heading non trovato nell’indice Obsidian.']};
  const h=hits[0];from=lineOf(h);
  to=lineOf(ordered.find(next=>lineOf(next)>from&&next.level<=h.level)||{position:{start:{line:Infinity}}});
 }
 const scoped=tasks.filter(t=>t.index>from&&t.index<to&&!t.unestimated).sort((a,b)=>a.index-b.index);
 const issues=scoped.filter(t=>t.error).map(t=>({line:t.index+1,message:t.error}));
 const nodes=new Map(scoped.filter(t=>!t.error).map(task=>[task.index,{task,children:[],seconds:taskWorkSeconds(task)}]));
 const parents=new Map(listItems.map(item=>[lineOf(item),item.parent]));
 const roots=[];
 for(const node of nodes.values()){
  let parent=parents.get(node.task.index),ancestor;
  const seen=new Set([node.task.index]);
  while(Number.isInteger(parent)&&parent>=0&&parent<node.task.index&&!seen.has(parent)){
   seen.add(parent);
   if(parent<=from||ordered.some(h=>lineOf(h)>parent&&lineOf(h)<node.task.index))break;
   ancestor=nodes.get(parent);
   if(ancestor)break;
   parent=parents.get(parent);
  }
  if(ancestor)ancestor.children.push(node);else roots.push(node);
 }
 const units=[];
 function walk(node){
  const children=node.children.map(walk);
  const hasEstimatedDescendant=children.some(c=>c.hasEstimate);
  const ownUnit=!hasEstimatedDescendant;
  if(ownUnit)units.push(node);
  const hasEstimate=node.seconds!==null||hasEstimatedDescendant;
  const remaining=ownUnit?(node.task.done?0:node.seconds??0):children.reduce((sum,c)=>sum+c.remaining,0);
  node.remainingSeconds=remaining;
  node.workUnit=ownUnit;
  return {hasEstimate,remaining};
 }
 const remainingSeconds=roots.map(walk).reduce((sum,c)=>sum+c.remaining,0);
 // Completed and temporarily unavailable work units still determine the mode.
 const mode=!issues.length&&units.length&&units.every(n=>n.task.noBreak===true)?'routine':'ordinary';
 return {mode,roots,units,remainingSeconds,issues};
}

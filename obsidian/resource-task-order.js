// An order override is a presentation preference scoped to a daily session.
// Unidentified tasks use exact original Markdown, never a mutable line number.
export function resourceOrderKey(task){
 const tasksId=task.tasksId||task.taskId;
 return JSON.stringify([task.path,task.id?'block:'+task.id:tasksId?'tasks:'+tasksId:'line:'+task.line]);
}
export function orderedResourceNodes(nodes,order=[],routine=false){
 const rank=new Map(order.map((key,i)=>[key,i]));
 function position(task){
  const current=rank.get(resourceOrderKey(task));
  if(current!==undefined||!task.id)return current;
  // A timer can append a block ID after the daily's manual order was saved.
  const line=task.line?.replace(/\s+\^[\w-]+\s*$/,'');
  return rank.get(resourceOrderKey({...task,id:undefined,line}))??
   rank.get(JSON.stringify([task.path,'line:'+line]));
 }
 return [...nodes].sort((a,b)=>{
  const x=position(a.task),y=position(b.task);
  if(x!==undefined||y!==undefined)return (x??Infinity)-(y??Infinity);
  return routine?a.task.index-b.task.index:(a.task.priorityRank??Infinity)-(b.task.priorityRank??Infinity)||a.task.index-b.task.index;
 });
}
const flatten=nodes=>nodes.flatMap(n=>[n,...flatten(n.children||[])]);
export function moveResourceNode(nodes,index,delta,previous=[]){
 const other=index+delta;
 if(!nodes[index]||!nodes[other]||Math.abs(delta)!==1)throw Error('Spostamento non valido.');
 const left=flatten([nodes[Math.min(index,other)]]),right=flatten([nodes[Math.max(index,other)]]);
 const ids=new Set(left.map(n=>n.task.tasksId||n.task.taskId).filter(Boolean));
 if(right.some(n=>(n.task.tasksDependsOn||n.task.depends||[]).some(id=>ids.has(id))))
  throw Error('L’ordine violerebbe una dipendenza di Obsidian Tasks.');
 const keys=nodes.map(n=>resourceOrderKey(n.task));
 if(new Set(keys).size!==keys.length)throw Error('Occorrenze indistinguibili: ordine non modificabile.');
 [keys[index],keys[other]]=[keys[other],keys[index]];
 const group=new Set(keys);
 return [...previous.filter(k=>!group.has(k)),...keys];
}
export function encodeResourceOrder(order){
 if(!Array.isArray(order)||order.length>1000||new Set(order).size!==order.length||order.some(k=>typeof k!=='string'||k.length>8192))throw Error('Ordine task non valido.');
 return encodeURIComponent(JSON.stringify(order));
}
export function decodeResourceOrder(value){
 try{const order=JSON.parse(decodeURIComponent(value));encodeResourceOrder(order);return order;}catch{throw Error('Ordine task non leggibile.');}
}

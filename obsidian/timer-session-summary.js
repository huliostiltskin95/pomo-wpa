// Read-only summary of the references actually associated with a session.
export function timerSessionSummary(session,row,resolveResource){
 const notes=row?.linkedNotes??session?.linkedNotes??[];
 const description=String(row?.description||session?.description||
  (session?.title&&session.title!==session.area?session.title:'')).trim();
 const references=[],tasks=[],seenRefs=new Set(),seenTasks=new Set();
 const addTask=(key,title,done,availability)=>{
  if(!title||seenTasks.has(key))return;
  seenTasks.add(key);tasks.push({title,done:Boolean(done),availability});
 };
 for(const note of notes){
  if(!note?.path||seenRefs.has(note.path))continue;
  seenRefs.add(note.path);
  const model=resolveResource?.(note);
  const scope=note.path.split('#').slice(1).join('#');
  references.push({path:note.path,label:(model?.title||note.label||note.path)+(scope?' · '+scope:'')});
  const walk=nodes=>{for(const n of nodes||[]){
   const t=n.task;
   if(t) addTask((t.path||model.path)+'\0'+t.index,t.title,t.done,t.availability);
   walk(n.children);
  }};
  if(model)walk(model.roots);
 }
 for(const member of row?.members||[]){
  if(!seenRefs.has(member.path))addTask(member.path,member.label?.replace(/^⌚\s*/,''),false,undefined);
 }
 return {description,references,tasks,unassigned:!references.length};
}

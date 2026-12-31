import {activeResource} from './resource-sequence.js';
import {routineDraft} from './resource-routine.js';
import {orderedResourceNodes,moveResourceNode} from './resource-task-order.js';
import {Modal,Notice} from 'obsidian';
import {headingTaskCandidate,planHeadingTasks} from './heading-task-plan.js';
import {remainingHeadingBudget} from './heading-clock.js';
import {localDateString,sessionBounds} from '../core/tempo-core.js';
import {readableDuration} from './area-register.js';
import {membersOf} from './shared-sessions.js';
import {taskTarget} from './task-syntax.js';
import {editable,memberEdit} from './session-edit.js';
import {inspectLegacyResource} from './resource-sequence-legacy.js';

export function isResourceSession(row){
 return Boolean(row?.canonical&&!row.continuous&&!membersOf(row).length&&
  row.cycleAttributions===undefined&&row.actualWorkSeconds===undefined&&
  !(row.linkedNotes||[]).some(taskTarget));
}
function action(el,label,fn){
 const b=el.createEl('button',{text:label,attr:{type:'button'}});
 b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){new Notice(e.message);}finally{b.disabled=false;}};
 return b;
}
function resolveLegacyModal(p,id,row,expected,candidates){
 allowed(p);
 const modal=new Modal(p.app);modal.onClose=()=>modal.contentEl.empty();
 modal.onOpen=()=>{
  const el=modal.contentEl;el.createEl('h3',{text:'Risolvi attribuzione legacy'});
  el.createEl('p',{text:'La riga e i crediti restano invariati finché non registri una destinazione e una motivazione.'});
  const select=el.createEl('select',{attr:{'aria-label':'Destinazione esplicita'}});
  for(const note of candidates)select.createEl('option',{text:note.label+' · '+note.path,attr:{value:note.path}});
  const reason=el.createEl('textarea',{attr:{'aria-label':'Motivazione documentabile',placeholder:'Motivazione documentabile (almeno 8 caratteri)'}});
  action(el,'Registra attribuzione',async()=>{
   allowed(p);const note=candidates.find(item=>item.path===select.value);
   if(!note)throw Error('La destinazione non è più disponibile.');
   if(reason.value.trim().length<8)throw Error('Inserisci una motivazione documentabile di almeno 8 caratteri.');
   await p.daily.editResourceSequence(id,row.sessionId,{note,adapt:true,reason:reason.value.trim(),expected});
   modal.close();
  });
 };
 modal.open();
}
const allowed=p=>{if(p.breakOverlay?.visible)throw Error('Durante la pausa immersiva usa soltanto il selettore protetto.');};
function resourceModal(p,id,row,expected,append=false){
 allowed(p);
 const modal=new Modal(p.app);
 modal.onClose=()=>modal.contentEl.empty();
 modal.onOpen=()=>{
  const el=modal.contentEl;
  el.createEl('h3',{text:append?'Aggiungi risorsa':'Associa risorsa'});
  const search=el.createEl('input',{attr:{type:'search',placeholder:'Cerca una nota','aria-label':'Cerca nota'}});
  const list=el.createDiv(),selected=el.createDiv();
  let file=null;
  const title=f=>String(p.app.metadataCache?.getFileCache?.(f)?.frontmatter?.title||f.basename||f.path);
  function choose(f){
   file=f;selected.empty();selected.createEl('strong',{text:title(f)});
   const scope=selected.createEl('select',{attr:{'aria-label':'Sezione della risorsa'}});
   scope.createEl('option',{text:'Intero file',attr:{value:''}});
   const headings=p.app.metadataCache?.getFileCache?.(f)?.headings||[];
   for(const h of headings){
    if(headings.filter(x=>x.heading===h.heading).length!==1)continue;
    scope.createEl('option',{text:h.heading,attr:{value:h.heading}});
   }
   action(selected,'Conferma risorsa',async()=>{
    allowed(p);
    if(p.app.vault.getAbstractFileByPath(file.path)!==file)throw Error('La nota è stata spostata.');
    const heading=scope.value,path=file.path+(heading?'#'+heading:'');
    if(/[\[\]|\r\n]/.test(path))throw Error('Risorsa non rappresentabile in un wikilink.');
    if(heading&&!(p.app.metadataCache?.getFileCache?.(file)?.headings||[]).some(h=>h.heading===heading))throw Error('La sezione è cambiata.');
    const label=(title(file)+(heading?' · '+heading:'')).replace(/[\[\]|\r\n]/g,' ');
    if(row.resourceSequence||!append){
     await p.daily.editResourceSequence(id,row.sessionId,{note:{path,label},expected});
     modal.close();return;
    }
    await memberEdit(p.daily,id,expected,update=>update(row.sessionId,draft=>{
     if(draft.locked||!isResourceSession(draft))throw Error('Sessione non disponibile per l’associazione.');
     if(append){if(draft.linkedNotes.some(n=>n.path===path))throw Error('Risorsa già associata.');draft.linkedNotes.push({path,label});}else draft.linkedNotes=[{path,label}];delete draft.resourceOrder;
    }),()=>allowed(p));
    modal.close();
   });
  }
  function show(){
   list.empty();const query=search.value.toLowerCase();
   const files=(p.app.vault.getMarkdownFiles?.()||[]).filter(f=>(title(f)+' '+f.path).toLowerCase().includes(query));
   for(const f of files.slice(0,100))action(list,title(f)+' · '+f.path,()=>choose(f));
   if(files.length>100)list.createEl('small',{text:'Affina la ricerca per visualizzare le altre note.'});
  }
  search.oninput=show;show();
  if(!append&&row.linkedNotes?.length)action(el,'Rimuovi associazione',async()=>{
   await memberEdit(p.daily,id,expected,update=>update(row.sessionId,draft=>{
    if(draft.locked||!isResourceSession(draft))throw Error('Sessione non disponibile.');
    draft.linkedNotes=[];delete draft.resourceOrder;
   }),()=>allowed(p));modal.close();
  });
 };
 modal.open();
}
export function renderResourcePanel(parent,p,row,id,session,view){
 const canAdapt=row?.canonical&&row.planned&&!row.resourceSequence&&!row.locked&&!row.conflict&&
  (row.linkedNotes?.length>1||session?.actualSeconds>0||row.cycleAttributions!==undefined||row.actualWorkSeconds!==undefined)&&row.linkedNotes?.length&&
  !row.linkedNotes.some(taskTarget);
 if(canAdapt){
  if(row.cycleAttributions!==undefined||row.actualWorkSeconds!==undefined)
   parent.createEl('small',{text:'Adeguamento legacy sospeso: il consuntivo persistito non è rappresentabile senza ricalcolare la semantica dei crediti.',attr:{role:'alert'}});
  else if(session?.actualSeconds>0){
   const inspected=inspectLegacyResource(row,session,Date.now());
   if(inspected.status==='unique')action(parent,'Adegua attribuzione univoca',
    ()=>p.daily.editResourceSequence(id,row.sessionId,{note:inspected.note,adapt:true,expected:p.daily.bindings[id]?.source}));
   else if(inspected.status==='ambiguous'){
    parent.createEl('small',{text:'Attribuzione ambigua da risolvere; riga e crediti legacy restano invariati.',attr:{role:'alert'}});
    action(parent,'Risolvi attribuzione legacy',()=>resolveLegacyModal(p,id,row,p.daily.bindings[id]?.source,inspected.candidates));
   }else parent.createEl('small',{text:'Adeguamento legacy sospeso: '+inspected.reason,attr:{role:'alert'}});
  }else for(const note of row.linkedNotes)action(parent,'Adegua sequenza con '+note.label,
   ()=>p.daily.editResourceSequence(id,row.sessionId,{note,adapt:true,expected:p.daily.bindings[id]?.source}));
  return true;
 }
 if(!isResourceSession(row))return false;
 const binding=p.daily.bindings[id];if(!binding)return false;
 const canEdit=!row.resourceSequence&&editable(row,session);
 const sequenceActive=row.resourceSequence&&activeResource(row.resourceSequence);
 if(row.resourceSequence){
  const active=activeResource(row.resourceSequence);
  for(const r of row.resourceSequence.resources)parent.createEl('div',{text:r.note.label+(r.completed?' · conclusa':' · attiva')});
  if(row.planned&&!row.locked){
   if(active)action(parent,'Concludi risorsa',()=>p.daily.editResourceSequence(id,row.sessionId,{complete:true,expected:binding.source}));
   else action(parent,'Aggiungi risorsa',()=>resourceModal(p,id,row,binding.source,true));
  }
 }
 if(canEdit&&!row.locked){action(parent,'Associa risorsa',()=>resourceModal(p,id,row,binding.source));}
 if(canEdit){
  const settings=parent.createEl('details');settings.createEl('summary',{text:'Opzioni sessione'});
  const change=fn=>memberEdit(p.daily,id,binding.source,update=>update(row.sessionId,fn),()=>allowed(p));
  const mode=settings.createEl('select',{attr:{'aria-label':'Pause della sessione'}});
  for(const [value,text] of [['auto','Pause: automatiche'],['on','Pause: attive'],['off','Pause: disattivate']])mode.createEl('option',{text,attr:{value}});
  mode.value=row.pauseMode||(row.visibleNoBreak?'off':'auto');
  mode.onchange=async()=>{try{await change(d=>{d.pauseMode=mode.value==='auto'?undefined:mode.value;if(mode.value==='off')d.visibleNoBreak=true;else delete d.visibleNoBreak;});}catch(e){mode.value=row.pauseMode||(row.visibleNoBreak?'off':'auto');new Notice(e.message);}};
  action(settings,row.locked?'Sblocca sessione':'Blocca sessione',()=>change(d=>{d.locked=!d.locked;}));
 }
 const notes=row.resourceSequence?(sequenceActive?[sequenceActive]:[]):row.linkedNotes;
 if(!row.planned||!notes?.length)return true;
 const key='resource:'+row.sessionId,opened=view.memberPanels??=new Set();
 const details=parent.createEl('details',{cls:'tempvs-resource-task-panel'});
 details.createEl('summary',{text:'Task'});details.open=opened.has(key);
 let content=null,showUnavailable=false;
 function draw(){
  if(!details.open){content?.remove();content=null;return;}
  if(content)return;
  content=details.createDiv({cls:'tempvs-member-list'});
  const day=row.date||binding.date,seen=new Set();
  const start=session && +sessionBounds(session).start;
  const preview=!row.resourceSequence&&headingTaskCandidate(row)&&start>Date.now()
   ?planHeadingTasks(p,row,binding.path,remainingHeadingBudget(session,start)):null;
  const allocations=new Map((preview?.segments||[]).map(segment=>[segment.task.path+'\0'+segment.task.index,segment]));
  const toggle=content.createEl('label',{text:'Mostra task non disponibili '}).createEl('input',{attr:{type:'checkbox'}});
  toggle.checked=showUnavailable;toggle.onchange=()=>{showUnavailable=toggle.checked;content.remove();content=null;draw();};
  const saveOrder=order=>memberEdit(p.daily,id,binding.source,update=>update(row.sessionId,draft=>{if(draft.locked||!isResourceSession(draft))throw Error('Sessione non disponibile.');draft.resourceOrder=order;}),()=>allowed(p));
  if(canEdit&&!row.locked&&row.resourceOrder?.length)action(content,'Ripristina ordine originale',()=>saveOrder([]));
  for(const note of notes){
   const model=p.taskSync.resourceTasks(note,binding.path,day,Boolean(row.resourceSequence||note.path.includes('#')));
   const group=content.createDiv();
   group.createEl('strong',{text:model?.title||note.label||note.path});
   if(!model){group.createEl('small',{text:'Risorsa non trovata.'});continue;}
   const suffix=note.path.split('#').slice(1).join('#');if(suffix)group.createEl('small',{text:suffix});
   group.createEl('small',{text:'Stima residua · '+readableDuration(model.remainingSeconds)});
   if(!row.resourceSequence&&model.mode==='routine'&&notes.length===1&&!suffix){
    const draft=routineDraft(model,row.resourceOrder);
    group.createEl('small',{text:'Routine · acquisizione all’avvio · '+readableDuration(draft.seconds)+' stimate'});
    if(draft.seconds>Math.round(row.minutes*60))group.createEl('small',{text:'Stima superiore alla fascia: estensione automatica se necessaria e compatibile con le sessioni successive.',attr:{role:'alert'}});
    if(draft.blocked.length)group.createEl('small',{text:'Task bloccate: scansione automatica sospesa.',attr:{role:'alert'}});
   }
   for(const issue of model.issues)group.createEl('small',{text:typeof issue==='string'?issue:issue.message,attr:{role:'alert'}});
   const visible=n=>!n.task.done&&(n.task.availability!=='future'||showUnavailable||n.task.overdue)||n.children.some(visible);
   const order=nodes=>orderedResourceNodes(nodes,row.resourceOrder,model.mode==='routine');
   function render(nodes,host){
    const ordered=order(nodes);
    for(const [index,n] of ordered.entries()){
     const task=n.task,k=task.path+'\0'+task.index;
     if(!visible(n))continue;
     if(seen.has(k)){render(n.children,host);continue;}
     seen.add(k);
     const line=host.createDiv(),label=line.createEl('label');
     const check=label.createEl('input',{attr:{type:'checkbox','aria-label':'Completa '+task.title}});
     check.checked=task.done;
     check.disabled=task.done||!p.taskSync.tasksApi()?.executeToggleTaskDoneCommand||task.availability!=='ready'||day!==localDateString()||Boolean(p.breakOverlay?.visible);
     label.createSpan({text:task.title+(task.done?' · completata':task.availability==='blocked'?' · bloccata':task.availability==='future'?' · futura':task.availability==='unknown'?' · stato non verificato':'')+(task.overdue?' · scaduta':'')});
     if(canEdit&&!row.locked)for(const [delta,label] of [[-1,'↑'],[1,'↓']])if(ordered[index+delta])action(line,label,()=>saveOrder(moveResourceNode(ordered,index,delta,row.resourceOrder)));
     const slot=allocations.get(k);
     if(slot)line.createEl('small',{text:'In sessione '+readableDuration(slot.seconds)+' · residuo stimato '+readableDuration(slot.remainingSeconds)});
     else if(n.seconds!=null)line.createEl('small',{text:readableDuration(n.workUnit?n.seconds:n.remainingSeconds)});
     check.onchange=async()=>{if(!check.checked)return;check.disabled=true;try{await p.taskSync.completeResource(task,day);}catch(e){check.checked=false;check.disabled=false;new Notice(e.message);}};
     if(n.children.some(visible)){
      const child=line.createEl('details');child.createEl('summary',{text:'Sottotask'});child.open=true;render(n.children,child);
     }
    }
   }
   render(model.roots,group);
  }
  if(allocations.size&&preview.unassignedSeconds>0)content.createEl('small',{text:'Tempo produttivo non assegnato · '+readableDuration(preview.unassignedSeconds)});
 }
 details.ontoggle=()=>{if(!details.isConnected)return;if(details.open)opened.add(key);else opened.delete(key);draw();};draw();
 return true;
}

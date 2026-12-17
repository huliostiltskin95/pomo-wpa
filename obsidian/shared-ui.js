import {renderResourcePanel} from './resource-task-ui.js';
import {Modal,Notice} from 'obsidian';
import {formatTime,localDateString} from '../core/tempo-core.js';
import {readableDuration} from './area-register.js';
import {membersOf,splitCredit,taskWorkSeconds,taskUnitSeconds,pausePolicy,sequenceCapacity,validateSequence} from './shared-sessions.js';
import {taskNote} from './task-syntax.js';
import {dayRecords,editable,liveTask,assertCompatible,memberEdit} from './session-edit.js';
import {propose,applyOrder} from './alternate.js';

function action(el,label,fn){
 const button=el.createEl('button',{text:label,attr:{type:'button'}});
 button.onclick=async()=>{button.disabled=true;try{await fn();}catch(e){new Notice(e.message);}finally{button.disabled=false;}};
 return button;
}
function sessionOptions(p,task,day){
 const rows=[];
 for(const [id,b] of Object.entries(p.daily.bindings)){
  if(b.date!==day)continue;
  for(const row of dayRecords(p,id)){
   const s=p.state.sessions.find(s=>s.id===row.sessionId),members=membersOf(row);
   if(!editable(row,s)||members.some(m=>m.path===task.path+'#^'+task.id))continue;
   try{assertCompatible(p,row,members,task);}catch{continue;}
   const capacity=validateSequence(row,Math.round(row.minutes*60),p.state.defaults).capacity;
   rows.push({row,capacity,fits:capacity>=((row.continuous||members.length?taskWorkSeconds(task):task.noBreak?taskUnitSeconds(task):task.seconds)??1),id,source:b.source});
  }
 }
 return rows.sort((a,b)=>Number(b.fits)-Number(a.fits)||Number(b.capacity>0)-Number(a.capacity>0)||(a.row.start||'99').localeCompare(b.row.start||'99'));
}
async function addTasks(p,id,key,tasks,expected,origin){
 const current=dayRecords(p,id).find(row=>row.sessionId===key);
 if(!current)throw Error('Sessione non disponibile.');
 const selected=membersOf(current).slice();
 const multiple=selected.length+tasks.length>1;
 const composite=current.continuous||multiple||tasks.some(t=>t.noBreak);
 const secondsFor=t=>multiple?taskWorkSeconds(t):t.noBreak?taskUnitSeconds(t):composite?taskWorkSeconds(t):t.seconds;
 for(const t of tasks){
  assertCompatible(p,current,selected,t);
  selected.push({...taskNote({...t,id:t.id||'pending-'+t.index}),seconds:secondsFor(t)});
 }
 if(!origin){
  try{splitCredit(Math.round(current.minutes*60),selected);}
  catch(error){
   if(!error.message.startsWith('Capacità insufficiente'))throw error;
   const candidate=dayRecords(p,id).find(row=>{
    if(row.sessionId===key||!editable(row,p.state.sessions.find(s=>s.id===row.sessionId)))return false;
    const members=[...membersOf(row)];
    try{
     for(const t of tasks){assertCompatible(p,row,members,t);members.push({...taskNote({...t,id:t.id||'pending-'+t.index}),seconds:row.continuous||members.length+tasks.length>1?taskWorkSeconds(t):t.seconds});}
     splitCredit(Math.round(row.minutes*60),members);return true;
    }catch{return false;}
   });
   throw Error(error.message+(candidate?' Disponibile: '+candidate.area+' · '+(candidate.start||'senza orario')+' · '+readableDuration(candidate.minutes*60)+'.':''));
  }
 }
 const pending=[];
 for(const t of tasks)pending.push(await p.taskSync.identify(t));
 await memberEdit(p.daily,id,expected,update=>{
  let moving;
  if(origin)update(origin,draft=>{
   const index=draft.members.findIndex(m=>m.path===taskNote(pending[0]).path);
   if(index<0)throw Error('Associazione cambiata.');
   [moving]=draft.members.splice(index,1);
  });
  update(key,draft=>{
   for(const task of pending){
    assertCompatible(p,draft,draft.members,task);
    draft.members.push(moving||{...taskNote(task),seconds:secondsFor(task),...(task.noBreak&&!multiple&&task.count>1?{portion:true}:{})});
   }
  });
 });
}
export function chooseSession(p,task,day,origin){
 const modal=new Modal(p.app);modal.onClose=()=>modal.contentEl.empty();
 modal.onOpen=()=>{
  modal.contentEl.createEl('h3',{text:'Sessioni compatibili · '+task.title});
  const options=sessionOptions(p,task,day);
  if(!options.length)modal.contentEl.createEl('p',{text:'Nessuna sessione compatibile in questa daily. Programma una sessione dal pannello della task.'});
  for(const o of options)action(modal.contentEl,(o.row.start||'Senza orario')+' · '+o.row.area+' · '+readableDuration(o.capacity)+' disponibili',async()=>{
   await addTasks(p,o.id,o.row.sessionId,[task],o.source,origin);modal.close();
  });
 };modal.open();
}
function chooseTasks(p,id,row,expected){
 const modal=new Modal(p.app);modal.onClose=()=>modal.contentEl.empty();
 modal.onOpen=()=>{
  const el=modal.contentEl;el.createEl('h3',{text:'Aggiungi task · '+row.area});
  const selected=new Set(),existing=membersOf(row);
  const search=el.createEl('input',{attr:{type:'search',placeholder:'Cerca task o file'}});
  const list=el.createDiv();
  function show(){
   list.empty();
   for(const tasks of p.taskSync.files.values())for(const t of tasks){
    if(t.error||t.done||existing.some(m=>m.path===t.path+'#^'+t.id))continue;
    if(!(t.path+' '+t.title).toLowerCase().includes(search.value.toLowerCase()))continue;
    const label=list.createDiv().createEl('label'),check=label.createEl('input',{attr:{type:'checkbox'}});
    label.createSpan({text:t.title+' · '+t.path+(t.area?' @'+t.area:'')});
    check.checked=selected.has(t);check.onchange=()=>check.checked?selected.add(t):selected.delete(t);
   }
  }
  search.oninput=show;show();
  action(el,'Associa le task selezionate',async()=>{
   if(!selected.size)return;
   await addTasks(p,id,row.sessionId,[...selected],expected);modal.close();
  });
 };modal.open();
}
export function sessionTasks(parent,p,row,id,session,view){
 if(!row||!id)return;
 const b=p.daily.bindings[id];if(!b)return;
 if(renderResourcePanel(parent,p,row,id,session,view))return;
 const canEdit=editable(row,session);
 const members=membersOf(row),{shares,residual}=validateSequence(row,Math.round(row.minutes*60),p.state.defaults);
 if(!canEdit&&!shares.length)return;
 const details=parent.createEl('details',{cls:'tempvs-session-tasks'}),key=row.sessionId;
 const opened=view.memberPanels??=new Set();
 details.open=opened.has(key);
 details.createEl('summary',{text:(members.length?members.length+' task':'Gestisci task')+(row.locked?' · bloccata':'')+(pausePolicy(row)===false?' · senza pause':'')});
 if(canEdit){parent.dataset.taskDrop=key;parent.dataset.dayBlock=id;}
 const change=fn=>memberEdit(p.daily,id,b.source,update=>update(key,fn));
 let content;
 function renderMembers(){
  if(!details.open){content?.remove();content=null;return;}
  if(content)return;
  content=details.createDiv({cls:'tempvs-member-list'});
  for(const [index,m] of shares.entries()){
   const line=content.createDiv(),task=liveTask(p,m);
   const title=task?.title||m.label.replace(/^⌚ /,'');
   line.createSpan({text:(task?(task.done?'☑ ':'☐ '):'')+title+' · '+readableDuration(m.share)+' ('+(m.portion?'quota suddivisa':m.seconds==null?'calcolata':'esplicita')+') '+(m.noBreak?' · senza pausa':'')});
   const path=m.path.split('#')[0];
   const link=line.createEl('a',{cls:'internal-link',text:path,attr:{href:m.path}});
   link.onclick=e=>{e.preventDefault();p.app.workspace.openLinkText(m.path,b.path,false);};
   if(!canEdit)continue;
   for(const [delta,label] of [[-1,'↑'],[1,'↓']]){
    if(!members[index+delta])continue;
    action(line,label,()=>change(d=>{const [member]=d.members.splice(index,1);d.members.splice(index+delta,0,member);}));
   }
   action(line,'Rimuovi',()=>change(d=>{d.members.splice(index,1);}));
   if(task&&!task.done){
    action(line,'Trasferisci',()=>chooseSession(p,task,b.date,key));
    const handle=line.createEl('button',{text:'⠿',cls:'tempvs-drag-handle',attr:{type:'button','aria-label':'Trascina '+title}});
    handle.onpointerdown=e=>{
     if(e.button!==0||view.orderGesture)return;
     e.preventDefault();const pointer=e.pointerId,doc=handle.ownerDocument;
     handle.setPointerCapture(pointer);view.orderGesture=true;
     const finish=event=>{
      if(event.pointerId!==pointer)return;
      handle.onpointerup=null;handle.onpointercancel=null;view.orderGesture=false;
      const target=event.type==='pointerup'&&doc.elementFromPoint(event.clientX,event.clientY)?.closest('[data-task-drop]');
      if(target&&target.dataset.taskDrop!==key&&target.dataset.dayBlock===id)
       addTasks(p,id,target.dataset.taskDrop,[task],b.source,key).catch(err=>new Notice(err.message));
      if(view.orderRefreshPending){view.orderRefreshPending=false;view.update(true);}
     };
     handle.onpointerup=finish;handle.onpointercancel=finish;
    };
   }
  }
  if(residual)content.createEl('small',{text:readableDuration(residual)+' senza task'});
  if(canEdit){
   action(content,'Aggiungi task',()=>chooseTasks(p,id,row,b.source));
   const mode=content.createEl('select',{attr:{'aria-label':'Pause della sessione'}});
   for(const [value,text] of [['auto','Pause: automatiche'],['on','Pause: attive'],['off','Pause: disattivate']])mode.createEl('option',{text,attr:{value}});
   mode.value=row.pauseMode||'auto';
   mode.onchange=async()=>{try{await change(d=>{d.pauseMode=mode.value==='auto'?undefined:mode.value;if(d.canonical&&mode.value==='off')d.visibleNoBreak=true;else delete d.visibleNoBreak;});}catch(e){mode.value=row.pauseMode||'auto';new Notice(e.message);}};
   action(content,row.locked?'Sblocca sessione':'Blocca sessione',()=>change(d=>{d.locked=!d.locked;}));
  }
 }
 details.ontoggle=()=>{
  if(!details.isConnected)return;
  if(details.open)opened.add(key);else opened.delete(key);
  renderMembers();
 };
 renderMembers();
}
export function alternateModal(p,day){
 const modal=new Modal(p.app);modal.onClose=()=>modal.contentEl.empty();let split=true;
 const show=()=>{
  const box=modal.contentEl;box.empty();box.createEl('h3',{text:'Alterna le sessioni · '+day});
  const check=box.createEl('label',{text:'Suddividi le sessioni flessibili oltre 60 minuti '}).createEl('input',{attr:{type:'checkbox'}});
  check.checked=split;check.onchange=()=>{split=check.checked;show();};
  let plan;try{plan=propose(p,day,split);plan.allowSplit=split;}catch(e){box.createEl('p',{text:e.message});return;}
  if(!plan.changes.length)box.createEl('p',{text:'Gli orari restano invariati.'});
  for(const c of plan.changes)box.createDiv({text:formatTime(new Date(c.old))+' → '+formatTime(new Date(c.time))+' · '+readableDuration(c.ms/1000)+' · '+c.label+(c.split?' (suddivisione)':'')});
  if(plan.exceptions.length)box.createEl('p',{text:'Eccezioni · '+plan.exceptions.join(' · ')});
  if(plan.changes.length)action(box,'Applica alla daily',async()=>{await applyOrder(p.daily,plan);modal.close();});
 };
 modal.onOpen=show;modal.open();
}
export function installAlternate(p){
 p.addCommand({id:'alternate-day',name:'Alterna le sessioni della giornata',callback:()=>{
  const file=p.app.workspace.getActiveFile?.();
  const day=(file&&p.daily.panelDay(file))||p.app.workspace.getLeavesOfType?.('tempvs-timer')?.[0]?.view?.day||localDateString();
  alternateModal(p,day);
 }});
 p.addCommand({id:'undo-alternate-day',name:'Annulla ultimo riordinamento automatico',callback:()=>undoAlternate(p)});
}
export function undoAlternate(p){
 if(!p.daily.lastAutoOrder){new Notice('Nessun riordinamento automatico da annullare.');return;}
 return applyOrder(p.daily,p.daily.lastAutoOrder,true).catch(e=>new Notice(e.message));
}

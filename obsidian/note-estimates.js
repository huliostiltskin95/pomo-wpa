import {creditedWork} from './daily-register.js';
import {Modal, Notice} from 'obsidian';
import {parseNoteEstimate,compactEstimateTime,estimatedSeconds,estimatesOf,matchesArea,estimateProgress,estimateTime,estimateResult,setEstimateCompleted} from '../core/tempo-estimates.js';
import {localDateString,sessionBounds,formatTime} from '../core/tempo-core.js';
import {grossCycle,manualSessionEnd} from '../core/tempo-simple.js';
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const action=(el,label,fn)=>{const b=el.createEl('button',{text:label});b.onclick=()=>Promise.resolve().then(fn).catch(e=>new Notice(e.message));return b;};
export class NoteEstimates {
 constructor(plugin){this.plugin=plugin;this.preferences=new Map();}
 get notes(){return estimatesOf(this.plugin.state);}
 get vault(){return this.plugin.app.vault?.getName?.()||'';}
 find(path){return this.notes.find(n=>n.path===path&&n.vault===this.vault);}
 async sync(context){
  const {file,block}=context,{entries,completed}=parseNoteEstimate(block.source,this.plugin.config.areas),old=this.find(file.path);
  const activity=completed!==undefined;
  if(old&&!old.archived&&Boolean(old.activity)===activity&&(!activity||old.completed===completed)&&JSON.stringify(old.entries)===JSON.stringify(entries))return;
  await this.plugin.change(()=>{
   const notes=this.plugin.config.noteEstimates??={};const preferred='note:'+encodeURIComponent(this.vault)+'/'+encodeURIComponent(file.path);
   const id=old?.id||(notes[preferred]?preferred+'/'+uid():preferred);
   const note=notes[id]={...old,...(!old?this.plugin.noteFlags?.[file.path]:{}),id,vault:this.vault,path:file.path,title:file.basename,entries,archived:false,completed:old?.completed||(!old&&this.plugin.noteFlags?.[file.path]?.completed)||false};
   if(activity){
    note.activity=true;
    if(note.completed!==completed){
     const live=completed?this.liveProgress(note,this.totals(false)):undefined;
     setEstimateCompleted(note,this.plugin.state,completed,live);
    }
   }else delete note.activity;
  });
 }
 async archive(path){
  const note=this.find(path);if(!note||note.archived)return;
  await this.plugin.change(()=>{this.plugin.config.noteEstimates[note.id].archived=true;});
 }
 available(session){return this.notes.filter(n=>!n.archived&&!n.completed&&n.entries.some(e=>matchesArea(e,session)));}
 async assign(sessionId,noteId){
  const note=this.notes.find(n=>n.id===noteId);
  await this.plugin.setSessionNote([sessionId],note?'[['+note.path+'|'+note.title+']]':'',{replacePrimary:true});
 }
 async assignDay(note,day){
  const sessions=this.plugin.state.sessions.filter(s=>s.date===day&&!s.linkedNotes?.length&&!s.noteEstimateId&&!s.finished&&sessionBounds(s).start>new Date()&&note.entries.some(e=>matchesArea(e,s)));
  if(!sessions.length){
   const areas=this.plugin.config.areas.filter(area=>note.entries.some(e=>matchesArea(e,{area:area.name,areaId:area.id})));
   return this.fromBudget(note,areas,day);
  }
  for(const s of sessions)await this.assign(s.id,note.id);
  new Notice(`${sessions.length} sessioni collegate a ${note.title}.`);
 }
 renderBudgetAction(parent,note,areas,day){
  action(parent,'Assegna dal budget',()=>this.fromBudget(note,areas,day||localDateString()));
 }
 async fromBudget(note,areas,day){
  const {file,budgets}=await this.plugin.daily.dayBudgets(day);
  const available=budgets.filter(b=>areas.some(a=>a.id===b.areaId));
  if(!available.length)throw Error('Nessun budget residuo per questa nota nella daily del '+day+'.');
  const modal=new Modal(this.plugin.app);
  modal.onOpen=()=>{
   modal.contentEl.createEl('h2',{text:'Assegna dal budget'});
   modal.contentEl.createEl('p',{text:note.title+' · '+day});
   const form=modal.contentEl.createEl('form',{cls:'tempvs-form'});
   const area=form.createEl('label',{text:'Area'}).createEl('select');
   for(const b of available)area.createEl('option',{text:b.area,attr:{value:b.areaId}});
   const balance=form.createEl('p');
   const duration=form.createEl('label',{text:'Minuti da assegnare'}).createEl('input',{attr:{type:'number',min:'1',step:'1',required:''}});
   const selected=()=>available.find(b=>b.areaId===area.value);
   const refresh=()=>{
    const b=selected(),left=Math.floor((b.seconds-b.assigned)/60);
    balance.textContent='Tempo disponibile: '+compactEstimateTime(b.seconds-b.assigned)+' su '+compactEstimateTime(b.seconds);
    duration.max=String(Math.min(left,1440));
    duration.value=String(Math.min(Number(duration.max),this.preferences.get(note.id)?.minutes||30));
   };
   area.onchange=refresh;refresh();
   const error=form.createDiv({attr:{role:'alert'}});
   const save=form.createEl('button',{text:'Assegna alla nota',cls:'mod-cta',attr:{type:'submit'}});
   form.onsubmit=async event=>{
    event.preventDefault();
    if(save.disabled)return;
    save.disabled=true;
    try{
     const minutes=duration.valueAsNumber;
     if(!Number.isInteger(minutes)||minutes<1||minutes>Number(duration.max))throw Error('Scegli una durata entro il budget disponibile.');
     const row=minutes+'m [['+note.path+'|'+note.title+']]';
     await this.plugin.daily.appendPlannerRow(file,row,selected().area,day);
     modal.close();new Notice(minutes+' minuti assegnati a '+note.title+'.');
    }catch(e){error.textContent=e.message;}
    finally{save.disabled=false;}
   };
  };
  modal.onClose=()=>modal.contentEl.empty();
  modal.open();
 }
 async start(note,entry){
  if(entry.kind==='total')throw Error('La stima @14h non imposta un’area: avvia una sessione dall’agenda e collega la nota.');
  await this.plugin.start(entry.area,entry.minutes,25,undefined,{path:note.path,label:note.title},entry.minutes);
 }
 planStudy(note,area,minutes){
  const modal=new Modal(this.plugin.app);
  modal.onOpen=()=>{
   modal.contentEl.createEl('h2',{text:'Assegna tempo di studio'});
   modal.contentEl.createEl('p',{text:note.title+' · '+area.name});
   const form=modal.contentEl.createEl('form',{cls:'tempvs-form'});
   const date=form.createEl('label',{text:'Giorno di studio'}).createEl('input',{attr:{type:'date',required:'',value:localDateString()}});
   const duration=form.createEl('label',{text:'Durata · minuti'}).createEl('input',{attr:{type:'number',required:'',min:'1',max:'1439',value:String(minutes)}});
   const error=form.createDiv({attr:{role:'alert'}});
   const save=form.createEl('button',{text:'Assegna tempo',cls:'mod-cta',attr:{type:'submit'}});
   form.onsubmit=async event=>{
    event.preventDefault();
    if(save.disabled)return;
    save.disabled=true;
    try{
     await this.plugin.assignTime({area:area.name,areaId:area.id,minutes:duration.valueAsNumber},date.value,{path:note.path,label:note.title});
     modal.close();
     new Notice('Tempo di studio assegnato al '+date.value+'.');
    }catch(e){error.textContent=e.message;}
    finally{save.disabled=false;}
   };
  };
  modal.onClose=()=>modal.contentEl.empty();
  modal.open();
 }
 totals(includePlannedIntervals=true){
  const cache=this.plugin.app.metadataCache;
  return creditedWork(this.plugin.state,(p,source)=>this.plugin.daily?.resolveCreditPath?this.plugin.daily.resolveCreditPath(p,source):cache?.getFirstLinkpathDest?.(p,source)?.path,id=>this.plugin.dailyNotes?.[id]?.path,undefined,{includePlannedIntervals,dailyOnly:true,partialDays:this.plugin.daily?.partialDays});
 }
 liveProgress(note,totals){
  return {estimated:estimatedSeconds(note),done:totals.get(note.path)||0};
 }
 progress(note,totals){
  return estimateProgress({...note,completion:undefined},this.plugin.state,{live:this.liveProgress(note,totals.legacy)});
 }
 progressTotals(){
  return {legacy:this.totals(),focus:this.totals(false)};
 }
 render(parent,note,day=localDateString(),panel=false,totals=this.progressTotals()){
  const p=this.progress(note,totals),box=parent.createDiv({cls:'tempvs-estimate'});
  if(panel)action(box,note.title,()=>this.plugin.app.workspace.openLinkText(note.path,'',false));
  const names=[...new Set(note.entries.map(entry=>entry.area).filter(Boolean))];
  const time=note.activity?compactEstimateTime(p.done)+'/'+compactEstimateTime(p.estimated):
   'Tempo in daily '+estimateTime(p.done)+' su '+estimateTime(p.estimated);
  box.createEl('p',{text:(names.join(' / ')||'Tutte le aree')+' · '+time});
  box.createEl('strong',{text:estimateResult(note,p)});
  const actions=box.createDiv({cls:'tempvs-estimate-actions'});
  const choices=this.preferences.get(note.id)||{};
  const areas=this.plugin.config.areas.filter(area=>note.entries.some(entry=>matchesArea(entry,{area:area.name,areaId:area.id})));
  const area=areas.find(a=>a.id===choices.areaId)||areas[0];
  if(!note.completed&&area){
   this.renderBudgetAction(actions,note,areas,day);
   action(actions,'Assegna tempo',()=>this.planStudy(note,area,choices.minutes||30));
   action(actions,'Avvia '+area.name,()=>{
    const selected=areas.find(a=>a.id===choices.areaId)||area;
    return this.start(note,{area:selected.name,areaId:selected.id,minutes:choices.minutes||30});
   });
  }
  const menu=actions.createEl('details',{cls:'tempvs-estimate-menu'});
  menu.createEl('summary',{text:'⋯',attr:{'aria-label':'Azioni studio'}});
  if(!note.completed){
   if(areas.length>1){
    const select=menu.createEl('select',{attr:{'aria-label':'Area di avvio'}});
    for(const a of areas)select.createEl('option',{text:a.name,attr:{value:a.id}});
    select.value=area.id;
    select.onchange=()=>{choices.areaId=select.value;this.preferences.set(note.id,choices);this.plugin.refresh(true);};
   }
   const label=menu.createEl('label',{text:'Durata sessione '});
   const input=label.createEl('input',{attr:{type:'number',min:1,max:1439,value:choices.minutes||30}});
   input.onchange=()=>{
    const minutes=input.valueAsNumber;
    if(!Number.isInteger(minutes)||minutes<1||minutes>1439){input.value=String(choices.minutes||30);new Notice('Scegli da 1 a 1439 minuti.');return;}
    choices.minutes=minutes;this.preferences.set(note.id,choices);
   };
   action(menu,'Collega alle sessioni libere del giorno',()=>this.assignDay(note,day));
  }
  action(menu,note.completed?'Riapri attività':'Segna completata',()=>{
   if(note.activity)return this.plugin.daily.toggleActivity(note.path,!note.completed);
   return this.plugin.change(()=>{
    const current=this.plugin.config.noteEstimates[note.id];
    setEstimateCompleted(current,this.plugin.state,!current.completed,this.liveProgress(current,this.totals()));
   });
  });
  return box;
 }
 renderPanel(parent,day){
  const open=new Set([...parent.querySelectorAll('.tempvs-estimate-details[open]')].map(el=>el.dataset.noteId));
  const menus=new Set([...parent.querySelectorAll('.tempvs-estimate-menu[open]')].map(el=>el.closest('.tempvs-estimate-details').dataset.noteId));
  parent.empty();const notes=this.notes.filter(n=>!n.archived);
  const totals=this.progressTotals(),estimatedPaths=new Set(notes.map(n=>n.path));
  if(!notes.length&&!totals.legacy.size)return;
  parent.createEl('h4',{text:'Note e stime'});
  for(const [path,seconds] of totals.legacy)if(!estimatedPaths.has(path)){
   const row=parent.createDiv();
   action(row,path.split('/').pop().replace(/\.md$/i,''),()=>this.plugin.app.workspace.openLinkText(path,'',false));
   row.createSpan({text:' · '+estimateTime(seconds)});
  }
  for(const note of notes){
   const details=parent.createEl('details',{cls:'tempvs-estimate-details'});
   details.dataset.noteId=note.id;details.open=open.has(note.id);
   details.createEl('summary',{text:note.title+' · '+(note.completed?'completato':Math.floor(this.progress(note,totals).percent)+'%')});
   this.render(details,note,day,true,totals);
   details.querySelector('.tempvs-estimate-menu').open=menus.has(note.id);
  }
 }
 selector(parent,session){
  const notes=this.available(session),current=this.notes.find(n=>n.id===session.noteEstimateId);
  if(!notes.length&&!current)return;
  if(current&&!notes.includes(current))notes.push(current);
  const select=parent.createEl('select',{cls:'tempvs-note-assignment',attr:{'aria-label':'Nota della sessione '+session.start}});
  select.createEl('option',{value:'',text:'Solo area · nessuna nota'});
  for(const n of notes)select.createEl('option',{value:n.id,text:n.title+(n.completed?' (completata)':'')});
  select.value=session.noteEstimateId||'';
  select.onchange=()=>this.assign(session.id,select.value).catch(e=>new Notice(e.message));
 }
}

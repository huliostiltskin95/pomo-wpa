import {creditedWork} from './daily-register.js';
import {freeBudgetSessions,readableDuration} from './area-register.js';
import {preciseClock} from './plain-syntax.js';
import {Modal, Notice} from 'obsidian';
import {parseNoteEstimate,compactEstimateTime,estimatedSeconds,estimatesOf,matchesArea,estimateProgress,estimateTime,estimateResult,setEstimateCompleted} from '../core/tempo-estimates.js';
import {localDateString,sessionBounds} from '../core/tempo-core.js';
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
 freeGroups(day,area){
  const groups=new Map(),history=new Map(this.plugin.state.history.map(r=>[r.sessionId,r]));
  const occupied=new Set();
  for(const s of this.plugin.state.sessions){
   if(s.dailyRetired||s.manualSuperseded)continue;
   const record=history.get(s.id);
   if((record?.registerDay||s.date)!==day||s.area!==area.name)continue;
   const key=Number.isInteger(record?.sourceRow)&&!(record.planned&&record.end)?JSON.stringify([record.registerBlock,record.sourceRow]):s.id;
   const group=groups.get(key)||[];
   group.push(s);groups.set(key,group);
   if(s.finished||s.members?.length||s.linkedNotes?.length||s.noteEstimateId||sessionBounds(s).start<=new Date())occupied.add(key);
  }
  return [...groups].filter(([key])=>!occupied.has(key)).map(([,sessions])=>sessions)
   .sort((a,b)=>sessionBounds(a[0]).start-sessionBounds(b[0]).start);
 }
 async linkFree(note,day,area,ids){
  const free=new Set(this.freeGroups(day,area).flat().map(s=>s.id));
  if(!ids.length||ids.some(id=>!free.has(id)))throw Error('Le sessioni sono cambiate. Riapri la pianificazione.');
  await this.plugin.setSessionNote(ids,this.noteLink(note),{onlyFree:true});
 }
 noteLink(note){
  return '[['+note.path+'|'+note.title.replace(/[\[\]|\r\n]/g,' ').trim()+']]';
 }
 availableAreas(note){
  return this.plugin.config.areas.filter(area=>note.entries.some(entry=>matchesArea(entry,{area:area.name,areaId:area.id})));
 }
 renderPlanAction(parent,note,areas,day){
  action(parent,'Pianifica nota',()=>this.planNote(note,areas,day||localDateString()));
 }
 async planNote(note,areas,day=localDateString()){
  if(!areas.length)throw Error('Nessuna area disponibile per questa nota.');
  const daily=this.plugin.daily;
  let info=await daily.dayBudgets(day);
  const modal=new Modal(this.plugin.app);
  modal.onOpen=()=>{
   modal.contentEl.createEl('h2',{text:'Pianifica nota'});
   const form=modal.contentEl.createEl('form',{cls:'tempvs-form'});
   const summary=form.createEl('p');
   const sessionLabel=form.createEl('label',{text:'Sessione'});
   const session=sessionLabel.createEl('select',{attr:{'aria-label':'Sessione'}});
   const minutesLabel=form.createEl('label',{text:'Minuti da assegnare'});
   const minutes=minutesLabel.createEl('input',{attr:{type:'number',min:'1',step:'1',required:''}});
   const balance=form.createEl('small');
   const more=form.createEl('details');
   more.createEl('summary',{text:'Cambia giorno o area'});
   const date=more.createEl('label',{text:'Giorno di studio'}).createEl('input',{attr:{type:'date',required:'',value:day}});
   const areaLabel=more.createEl('label',{text:'Area'});
   const select=areaLabel.createEl('select');
   for(const a of areas)select.createEl('option',{text:a.name,attr:{value:a.name}});
   areaLabel.hidden=areas.length===1;
   const error=form.createDiv({attr:{role:'alert'}});
   const save=form.createEl('button',{text:'Conferma',cls:'mod-cta',attr:{type:'submit'}});
   let groups=[],revision=0;
   const area=()=>areas.find(a=>a.name===select.value);
   const budget=()=>info.budgets.find(b=>b.area===select.value);
   const updateMode=()=>{
    const existing=session.value!=='new';
    minutes.disabled=minutesLabel.hidden=existing;
    save.disabled=!existing&&Number(minutes.max)<1;
   };
   const update=()=>{
    const a=area(),b=budget();
    summary.textContent=note.title+' · '+a.name+' · '+(date.value===localDateString()?'Oggi':date.value);
    groups=this.freeGroups(date.value,a);
    session.empty();
    for(const [i,group] of groups.entries()){
     const label=group.map(s=>{const {start,end}=sessionBounds(s);return preciseClock(start)+'–'+preciseClock(end);}).join(', ');
     session.createEl('option',{text:label,attr:{value:String(i)}});
    }
    if(groups.length>1)session.createEl('option',{text:'Tutte le sessioni libere',attr:{value:'all'}});
    const free=freeBudgetSessions(b);
    for(const {seconds,count} of free){
     session.createEl('option',{text:'Una sessione da '+readableDuration(seconds)+' senza orario ('+count+(count===1?' disponibile)':' disponibili)'),attr:{value:'budget-'+seconds}});
    }
    session.createEl('option',{text:'Tempo senza orario',attr:{value:'new'}});
    sessionLabel.hidden=!groups.length&&!free.length;
    const left=b?Math.max(0,Math.floor((b.seconds-b.assigned)/60)):1439;
    balance.textContent=b?'Tempo disponibile: '+compactEstimateTime(Math.max(0,b.seconds-b.assigned))+' su '+compactEstimateTime(b.seconds):'';
    minutes.max=String(Math.min(b?1440:1439,left));
    minutes.value=String(Math.min(Number(minutes.max),this.preferences.get(note.id)?.minutes||30));
    error.empty();updateMode();
   };
   const chooseArea=()=>{
    const withSessions=areas.filter(a=>this.freeGroups(date.value,a).length);
    const withBudget=areas.filter(a=>info.budgets.some(b=>b.area===a.name&&b.seconds>b.assigned));
    select.value=(withSessions.find(a=>a.name==='Studio')||withSessions[0]||withBudget.find(a=>a.name==='Studio')||withBudget[0]||areas.find(a=>a.name==='Studio')||areas[0]).name;
    update();
   };
   select.onchange=update;session.onchange=updateMode;
   date.oninput=async()=>{
    const ticket=++revision;save.disabled=select.disabled=session.disabled=true;
    try{
     if(!date.validity.valid)return;
     const next=await daily.dayBudgets(date.value);
     if(ticket!==revision)return;
     info=next;chooseArea();select.disabled=session.disabled=false;
    }catch(e){if(ticket===revision)error.textContent=e.message;}
   };
   chooseArea();
   form.onsubmit=async event=>{
    event.preventDefault();
    if(save.disabled)return;
    const chosen=area(),target=date.value,b=budget(),mode=session.value;
    const amount=minutes.valueAsNumber;
    save.disabled=date.disabled=select.disabled=session.disabled=true;
    try{
     if(mode.startsWith('budget-')){
      await daily.takeBudgetSession(info.file,target,chosen.name,Number(mode.slice(7)),{link:this.noteLink(note)});
     }else if(mode!=='new'){
      const slots=mode==='all'?groups.flat():groups[Number(mode)];
      await this.linkFree(note,target,chosen,slots.map(s=>s.id));
     }else{
      if(!Number.isInteger(amount)||amount<1||amount>Number(minutes.max))throw Error('Controlla i minuti disponibili.');
      if(b)await daily.appendPlannerRow(info.file,amount+'m '+this.noteLink(note),chosen.name,target);
      else await this.plugin.assignTime({area:chosen.name,areaId:chosen.id,minutes:amount},target,{path:note.path,label:note.title},true);
     }
     modal.close();new Notice('Nota collegata alla giornata del '+target+'.');
    }catch(e){error.textContent=e.message;date.disabled=select.disabled=session.disabled=false;updateMode();}
   };
  };
  modal.onClose=()=>modal.contentEl.empty();
  modal.open();
 }
 async start(note,entry){
  if(entry.kind==='total')throw Error('La stima @14h non imposta un’area: avvia una sessione dall’agenda e collega la nota.');
  await this.plugin.start(entry.area,entry.minutes,25,undefined,{path:note.path,label:note.title},entry.minutes);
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
  const areas=this.availableAreas(note);
  const area=areas.find(a=>a.id===choices.areaId)||areas[0];
  if(!note.completed&&area)this.renderPlanAction(actions,note,areas,day);
  const menu=actions.createEl('details',{cls:'tempvs-estimate-menu'});
  menu.createEl('summary',{text:'⋯',attr:{'aria-label':'Azioni studio'}});
  if(!note.completed&&area)action(menu,'Avvia '+area.name,()=>this.start(note,{area:area.name,areaId:area.id,minutes:choices.minutes||30}));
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

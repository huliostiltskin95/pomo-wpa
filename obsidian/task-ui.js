import {chooseSession} from './shared-ui.js';
// @ts-check
import {EditorSuggest,Modal,Notice} from 'obsidian';
import {localDateString,formatTime} from '../core/tempo-core.js';
import {readableDuration} from './area-register.js';
import {suggestRange,suggestionTokens,taskNote,taskTarget,taskSlotMinutes} from './task-syntax.js';
import {taskWorkSeconds} from './shared-sessions.js';
import {validDay} from './daily-plan.js';

const action=(el,label,fn)=>{
 const b=el.createEl('button',{text:label,attr:{type:'button'}});
 b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){new Notice(e.message);}finally{b.disabled=false;}};
 return b;
};
const field=(el,label,type,value,attrs={})=>el.createEl('label',{text:label+' '}).createEl('input',{attr:{type,value,required:'',...attrs}});
export function installTaskSuggest(plugin){
 if(!plugin.registerEditorSuggest)return;
 class Suggest extends EditorSuggest{
  onTrigger(cursor,editor,file){
   const line=editor.getLine(cursor.line),range=suggestRange(line,cursor.ch);
   if(!range)return null;
   const sections=plugin.app.metadataCache.getFileCache(file)?.sections;
   if(sections?.some(s=>['code','yaml','frontmatter'].includes(s.type)&&s.position.start.line<=cursor.line&&s.position.end.line>=cursor.line))return null;
   return {start:{line:cursor.line,ch:range.from},end:{line:cursor.line,ch:range.to},query:line.slice(range.from,cursor.ch)};
  }
  getSuggestions({query}){
   if(query.startsWith('+')){
    const next=new Date(),hour=formatTime(next);
    return [...new Set([/^\+(?:[01]\d|2[0-3]):[0-5]\d$/.test(query)?query:'+'+hour,'+09:00','+15:00','+18:00'])].concat('Scegli orario…');
   }
   return [...suggestionTokens,'⌚️1x30m=5m','⌚️1x30m!','Durata personalizzata…'];
  }
  renderSuggestion(value,el){
   const m=/(\d+)x(\d+)m/.exec(value);
   el.createSpan({text:value});
   if(value.endsWith('!'))el.createEl('small',{text:' · senza pausa automatica'});
   else if(value.includes('='))el.createEl('small',{text:' · sessione 30 min, quota task 5 min'});
   else if(m)el.createEl('small',{text:' · '+readableDuration(Number(m[1])*Number(m[2])*60)+' lordi'});
  }
  selectSuggestion(value){
   const {editor,start,end}=this.context,original=editor.getRange(start,end);
   const insert=text=>{if(editor.getRange(start,end)!==original)throw Error('La riga è cambiata.');
    editor.replaceRange(text,start,end);editor.setCursor({line:start.line,ch:start.ch+text.length});};
   if(!value.endsWith('…')){insert(value);return;}
   const modal=new Modal(plugin.app);modal.onClose=()=>modal.contentEl.empty();modal.onOpen=()=>{
    modal.contentEl.createEl('h3',{text:value.slice(0,-1)});
    const form=modal.contentEl.createEl('form',{cls:'tempvs-form'});
    const time=value.startsWith('Scegli')?field(form,'Inizio','time',formatTime(new Date())):null;
    const count=!time&&field(form,'Sessioni','number','1',{min:'1',step:'1'});
    const minutes=!time&&field(form,'Minuti lordi','number','30',{min:'1',max:'1439',step:'1'});
    const noBreak=!time&&form.createEl('label',{text:'Senza pausa automatica '}).createEl('input',{attr:{type:'checkbox'}});
    form.createEl('button',{text:'Inserisci',attr:{type:'submit'}});
    form.onsubmit=e=>{e.preventDefault();try{insert(time?'+'+time.value:'⌚️'+count.value+'x'+minutes.value+'m'+(noBreak&&noBreak.checked?'!':''));modal.close();}catch(err){new Notice(err.message);}};
   };modal.open();
  }
 }
 plugin.registerEditorSuggest(new Suggest(plugin.app));
}
export function renderTaskList(el,plugin,path){
 const tasks=plugin.taskSync?.files.get(path);
 if(!tasks?.length)return;
 const list=el.createDiv({cls:'tempvs-task-list'});list.createEl('strong',{text:'Task'});
 list.createEl('small',{text:'Tempo svolto nella nota · '+readableDuration(plugin.taskSync.totals(path))});
 for(const task of tasks){
  if(task.error){list.createEl('small',{text:task.error,attr:{role:'alert'}});continue;}
  const stats=plugin.taskSync.stats(task),estimated=taskWorkSeconds(task)??0,left=estimated-stats.seconds;
  const details=list.createEl('details');
  // Preserve open history across daily refreshes, including e-ink devices.
  const key=path+'#'+(task.id||task.index),open=plugin.taskPanels??=new Set();
  details.open=open.has(key);details.ontoggle=()=>{if(details.isConnected){if(details.open)open.add(key);else open.delete(key);}};
  details.createEl('summary',{text:(task.done?'☑ ':'☐ ')+task.title+(task.noBreak?' · senza pausa':'')+' · '+stats.done+'/'+task.count+' svolte'});
  details.createEl('small',{text:'Stima '+readableDuration(estimated)+' · '+stats.scheduled+' programmate · '+readableDuration(stats.seconds)+' svolti · '+(left<0?'oltre la stima ':'residuo ')+readableDuration(Math.abs(left))});
  if(!task.done)action(details,'Pianifica task',()=>taskModal(plugin,task));
  for(const row of stats.rows){
   const line=details.createDiv();
   line.createSpan({text:row.date+' · '+(row.start||'Senza orario')+' · '+readableDuration(row.minutes*60)+' · '+(row.done?'svolta':'programmata')});
   if(!row.locked&&row.start)action(line,'Modifica orario',()=>timeModal(plugin,row));
  }
 }
}
function timeModal(plugin,row){
 const modal=new Modal(plugin.app);modal.onClose=()=>modal.contentEl.empty();
 modal.onOpen=()=>{
  const time=field(modal.contentEl,'Nuovo inizio','time',row.start.slice(0,5));
  action(modal.contentEl,'Salva',async()=>{
   if(!time.reportValidity())return;
   const target=+new Date(row.date+'T'+time.value);
   await plugin.daily.moveTimes(new Map([[row.sessionId,target]]));modal.close();
  });
 };modal.open();
}
function assertTaskDialogAllowed(plugin){
 if(plugin.breakOverlay?.visible)throw Error('Durante la pausa immersiva usa soltanto il selettore della prossima sessione.');
}
export async function openTaskAtCursor(plugin,editor,file){
 assertTaskDialogAllowed(plugin);
 if(!file?.path||file.extension!=='md')throw Error('Apri una nota Markdown.');
 const snapshot=editor.getValue(),index=editor.getCursor().line;
 const text=await plugin.daily.readMarkdown(file);
 assertTaskDialogAllowed(plugin);
 if(editor.getValue()!==snapshot||editor.getCursor().line!==index||snapshot.replace(/\r\n/g,'\n')!==text.replace(/\r\n/g,'\n'))throw Error('La nota è cambiata. Salva e riprova.');
 const task=plugin.taskSync.index(file.path,text).find(t=>t.index===index);
 if(!task||task.error||task.done||task.unestimated)throw Error('Posiziona il cursore su una task aperta con stima TEMPVS valida.');
 return taskModal(plugin,task);
}
export async function taskModal(plugin,original){
 assertTaskDialogAllowed(plugin);
 const sync=plugin.taskSync,task=(await sync.refreshTask(original)).task,areas=sync.areas(task);
 if(task.line!==original.line||task.done||task.unestimated)throw Error('La task è cambiata. Riapri la nota.');
 assertTaskDialogAllowed(plugin);
 const modal=new Modal(plugin.app);modal.onClose=()=>modal.contentEl.empty();
 modal.onOpen=()=>{
  modal.contentEl.createEl('h3',{text:task.title});
  const form=modal.contentEl.createDiv({cls:'tempvs-form'});
  const area=form.createEl('label',{text:'Area '}).createEl('select');
  for(const a of areas)area.createEl('option',{text:a.name,attr:{value:a.name}});
  const day=field(form,'Giorno','date',localDateString());
  const time=field(form,'Inizio','time',task.times[0]||formatTime(new Date()));
  const count=field(form,'Sessioni','number','1',{min:'1',step:'1',...(task.slotMinutes?{max:String(task.count)}:{})});
  const additional=task.slotMinutes?form.createEl('label',{text:'Sessioni aggiuntive (oltre la stima) '}).createEl('input',{attr:{type:'checkbox'}}):null;
  const check=async()=>{
   assertTaskDialogAllowed(plugin);
   const live=(await sync.refreshTask(task)).task;
   assertTaskDialogAllowed(plugin);
   if(live.line!==task.line)throw Error('La task è cambiata. Riapri la nota.');
   if(live.done)throw Error('La task è completata.');
   if(!validDay(day.value))throw Error('Scegli una giornata.');
  };
  if(task.times.length&&task.signature!==task.token)
   action(form,'Applica gli orari scritti nella task',()=>sync.enqueue(async()=>{await check();await sync.apply(task,area.value);modal.close();}));
  action(form,'Programma nella daily',()=>sync.enqueue(async()=>{
   await check();if(!count.reportValidity()||!time.reportValidity())return;
   await sync.scheduleManual(task,day.value,area.value,time.value,count.valueAsNumber,Boolean(additional?.checked));
   modal.close();
  }));
  action(form,'Associa a una sessione esistente',async()=>{await check();modal.close();chooseSession(plugin,task,day.value);});
  action(form,'Assegna sessioni libere o budget',async()=>{
   await check();const note=taskNote(await sync.identify(task));assertTaskDialogAllowed(plugin);modal.close();
   await plugin.estimates.planNote({id:note.path,path:note.path,title:note.label},areas.filter(a=>a.name===area.value),day.value);
  });
  action(form,'Avvia timer adesso',async()=>{
   await check();
   await sync.enqueue(async()=>{await check();await sync.startManual(task,area.value,Boolean(additional?.checked));});
   modal.close();
  });
 };modal.open();
}
export function taskCaption(plugin,note){
 const target=plugin.taskSync?.resolve(note)||taskTarget(note);if(!target)return null;
 const task=plugin.taskSync?.files.get(target.path)?.find(t=>t.id===target.id);
 return (task?.title||target.title)+(task?' ('+plugin.taskSync.stats(task).done+'/'+task.count+')':'');
}

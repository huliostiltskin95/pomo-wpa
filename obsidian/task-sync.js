import {queryResourceTaskState,markdownResourceTaskState} from './resource-task-state.js';
import {headingTiming} from './cycle-attribution.js';
import {resourceTaskModel} from './resource-task-model.js';
import {PILOT_PROFILE} from './pilot-profile.js';
import {completedOccurrence} from './task-agenda.js';
import {membersOf,splitCredit,fileCredits,recordedShares,reservationShares,individualTaskShares} from './shared-sessions.js';
// @ts-check
import {Notice} from 'obsidian';
import {localDateString,formatTime,sessionBounds} from '../core/tempo-core.js';
import {fileTasks,markTask,taskNote,taskTarget,startsFor,taskStats,taskSlotMinutes,taskTimingText,remainingTaskSlots} from './task-syntax.js';
import {findDailyBlocks,replaceDailyBlock,validDay} from './daily-plan.js';
import {appendUnifiedAllocation} from './daily-allocations.js';
import {isCanonicalDaily} from './canonical-daily.js';
import {legacyRecords,legacyRow} from './session-order.js';
import {isRegister} from './daily-register.js';
import {noteLinks} from './notes-integration.js';

const makeId=()=>'tv-'+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
export class TaskSync {
 constructor(plugin){
  this.plugin=plugin;this.candidateTaskGrammar=PILOT_PROFILE;this.files=new Map();this.timers=new Map();this.errors=new Map();this.ledgerAreas=new Map();this.chain=Promise.resolve();
 }
 get daily(){return this.plugin.daily;}
 // No writes or scheduling: resolve the permanent file/heading association.
 resourceTasks(note,source='',day,allowMarkdown=false){
  const [raw,...parts]=String(note?.path||'').split('#');
  if(!raw||parts[0]?.startsWith('^'))return null;
  const app=this.plugin.app;
  const file=app.vault.getAbstractFileByPath(raw)||app.vault.getAbstractFileByPath(raw.replace(/(?:\.md)?$/i,'.md'))||app.metadataCache?.getFirstLinkpathDest?.(raw,source);
  if(!file||file.extension!=='md')return null;
  const cache=app.metadataCache?.getFileCache?.(file);
  const indexed=this.files.get(file.path)||[];
  const installed=this.plugin.app.plugins;
  const hasTasks=['obsidian-tasks-plugin','obsidian-tasks'].some(id=>installed?.getPlugin?.(id)||installed?.plugins?.[id]);
  const state=!day?{tasks:indexed,issues:[]}:allowMarkdown&&!hasTasks?
   markdownResourceTaskState(this.files,indexed,day):queryResourceTaskState(this.tasksApi(),file.path,day,indexed);
  const model=resourceTaskModel(state.tasks,cache?.headings||[],cache?.listItems||[],parts.length?parts.join('#'):undefined);
  return {path:file.path,title:String(cache?.frontmatter?.title||file.basename||note.label||file.path),...model,issues:[...model.issues,...state.issues]};
 }
 tasksApi(){return this.plugin.app.plugins?.getPlugin?.('obsidian-tasks-plugin')?.apiV1||
  this.plugin.app.plugins?.plugins?.['obsidian-tasks-plugin']?.apiV1||this.plugin.app.plugins?.getPlugin?.('obsidian-tasks')?.apiV1||this.plugin.app.plugins?.plugins?.['obsidian-tasks']?.apiV1;}
 async completeResource(task,day){
  return this.enqueue(async()=>{
   if(this.plugin.breakOverlay?.visible)throw Error('Durante la pausa immersiva non puoi completare task.');
   const current=await this.refreshTask(task),api=this.tasksApi();
   if(current.task.line!==task.line)throw Error('La task è cambiata. Riapri la sessione.');
   const state=queryResourceTaskState(api,current.file.path,day,[current.task]).tasks[0];
   if(state?.availability!=='ready'||typeof api?.executeToggleTaskDoneCommand!=='function')
    throw Error('Obsidian Tasks non conferma che la task sia eseguibile.');
   const output=api.executeToggleTaskDoneCommand(current.task.line,current.file.path);
   const replacement=completedOccurrence(current.task,output,this.candidateTaskGrammar,true);
   const lines=current.text.split(/\r?\n/);lines.splice(current.task.index,1,...replacement);
   const after=lines.join(current.text.includes('\r\n')?'\r\n':'\n');
   if(this.plugin.breakOverlay?.visible)throw Error('Durante la pausa immersiva non puoi completare task.');
   await this.daily.replaceAllocationText(current.file,current.text,after);
   this.index(current.file.path,after);this.daily.refresh(current.file.path);this.plugin.refresh?.(true);
  });
 }
 index(path,text){
  const tasks=fileTasks(text,true,{candidate:this.candidateTaskGrammar}).map(t=>({...t,path}));
  if(tasks.length){
   const names=new Set(findDailyBlocks(text).flatMap(b=>b.source.split(/\r?\n/)).map(l=>/^\s*T:.*?\s+@(.+?)\s*$/i.exec(l)?.[1]).filter(Boolean));
   this.ledgerAreas.set(path,names);
  }else this.ledgerAreas.delete(path);
  if(tasks.length)this.files.set(path,tasks);else this.files.delete(path);
  return tasks;
 }
 enqueue(fn){
  const result=this.chain.then(()=>{if(!this.closed)return fn();});
  this.chain=result.catch(()=>{});return result;
 }
 notify(path,message){
  if(this.errors.get(path)!==message)new Notice('TEMPVS · '+path+': '+message);
  this.errors.set(path,message);
 }
 schedule(path){
  if(this.closed)return;
  clearTimeout(this.timers.get(path));
  this.timers.set(path,setTimeout(()=>{
   this.timers.delete(path);
   this.enqueue(()=>this.reconcile(path)).catch(e=>this.notify(path,e.message));
  },650));
 }
 destroy(){this.closed=true;for(const timer of this.timers.values())clearTimeout(timer);}
 async refreshTask(task){
  const file=this.plugin.app.vault.getAbstractFileByPath(task.path);
  if(!file)throw Error('La nota è stata spostata.');
  const text=await this.daily.readMarkdown(file),tasks=this.index(file.path,text);
  const hits=tasks.filter(t=>task.id?('id' in t&&t.id===task.id):t.index===task.index&&t.line===task.line);
  if(hits.length!==1||'error' in hits[0])throw Error('La task è cambiata o ha un identificatore duplicato.');
  return {file,text,task:hits[0]};
 }
 async edit(task,fn){
  const current=await this.refreshTask(task);
  if(current.task.line!==task.line)throw Error('La task è cambiata. Riapri la nota.');
  const line=fn(current.task.line);
  if(line===current.task.line)return current.task;
  const lines=current.text.split(/\r?\n/);lines[current.task.index]=line;
  const text=lines.join(current.text.includes('\r\n')?'\r\n':'\n');
  await this.daily.replaceAllocationText(current.file,current.text,text);
  const updated=this.index(task.path,text).find(t=>t.index===current.task.index);
  if(!updated||'error' in updated)throw Error('Parametro non valido dopo la modifica.');
  return updated;
 }
 async complete(task){
  return this.enqueue(async()=>{
   if(this.plugin.breakOverlay?.visible)throw Error('Durante la pausa immersiva non puoi completare task.');
   const current=await this.refreshTask(task);
   if(current.task.line!==task.line||current.task.done)throw Error('La task è cambiata. Riapri la sessione.');
   const api=this.plugin.app.plugins?.getPlugin?.('obsidian-tasks-plugin')?.apiV1||
    this.plugin.app.plugins?.plugins?.['obsidian-tasks-plugin']?.apiV1;
   if(typeof api?.executeToggleTaskDoneCommand!=='function')throw Error('Attiva o aggiorna Obsidian Tasks per completare la task da TEMPVS.');
   this.plugin.record?.(false);
   const output=api.executeToggleTaskDoneCommand(current.task.line,current.file.path);
   const replacement=completedOccurrence(current.task,output,this.candidateTaskGrammar);
   const lines=current.text.split(/\r?\n/);
   lines.splice(current.task.index,1,...replacement);
   const after=lines.join(current.text.includes('\r\n')?'\r\n':'\n');
   if(this.plugin.breakOverlay?.visible)throw Error('Durante la pausa immersiva non puoi completare task.');
   await this.daily.replaceAllocationText(current.file,current.text,after);
   this.index(current.file.path,after);
   this.plugin.taskCompletionChanged?.();this.daily.refresh(current.file.path);
  });
 }
 async identify(task){
  const current=(await this.refreshTask(task)).task;
  if(current.line!==task.line)throw Error('La task è cambiata prima dell’associazione.');
  if(current.done&&!task.actionable)throw Error('La task è già completata.');
  return current.id?current:this.edit(current,line=>markTask(line,makeId()));
 }
 areas(task){
  if(task.area)return this.plugin.config.areas.filter(a=>a.name.toLowerCase()===task.area.toLowerCase());
  const note=this.plugin.estimates.find(task.path);
  if(note&&!note.archived){
   const areas=new Set(note.entries?.map(entry=>entry.area?.trim().toLowerCase()).filter(Boolean)||[]);
   if(areas.size)return this.plugin.config.areas.filter(a=>areas.has(a.name.toLowerCase()));
  }
  const names=this.ledgerAreas.get(task.path);
  return names?.size?this.plugin.config.areas.filter(a=>names.has(a.name)):this.plugin.config.areas;
 }
 resolve(note,source){
  const target=taskTarget(note);if(!target)return null;
  if(!this.plugin.app.vault.getAbstractFileByPath(target.path)){
   target.path=this.plugin.app.metadataCache?.getFirstLinkpathDest?.(target.path,source||'')?.path||target.path;
  }
  return target;
 }
 totals(path,area,day){
  let seconds=0;
  const seen=new Set(),now=Date.now();
  const add=(row,source,gross)=>{
   if(!path){seconds+=gross;return;}
   for(const c of fileCredits(row,Math.round(gross),raw=>this.daily.resolveCreditPath(raw,source))){
    const raw=c.path?.split('#')[0];
    if(raw&&(raw===path||this.daily.resolveCreditPath(raw,source)===path))seconds+=c.seconds;
   }
  };
  const sessions=this.plugin.state.sessions;
  const byId=new Map(sessions.map(s=>[s.id,s]));
  for(const r of this.plugin.state.history){
   const source=this.daily.bindings[r.registerBlock]?.path;
   if(!source)continue;
   seen.add(r.sessionId);
   if(area&&area!==r.area||day&&day!==r.registerDay)continue;
   const s=byId.get(r.sessionId);
   if(r.resourceSequence||s?.headingTimer||r.continuous||r.actualWorkSeconds!==undefined||r.cycleAttributions!==undefined){if(r.completed)add(r,source,r.completedSeconds??Math.round(r.minutes*60));}
   else if(!r.planned||s&&(s.finished||+sessionBounds(s).end<=now))add(r,source,r.completedSeconds??Math.round(r.minutes*60));
  }
  for(const s of sessions){
   const source=this.daily.bindings[s.noteBlockId]?.path;
   if(!source||seen.has(s.id)||s.dailyRetired||s.manualSuperseded||area&&area!==s.area||day&&day!==s.date)continue;
   const {start,end}=sessionBounds(s);
   if(!s.continuous&&(s.finished||+end<=now))add(s,source,(+end-+start)/1000);
  }
  return seconds;
 }
 stats(task){
  // The state object is replaced on every committed daily edit.
  if(this.lastState!==this.plugin.state){
   this.lastState=this.plugin.state;this.byTask=new Map();
   const records=[...this.lastState.history];
   const native=new Set(records.map(r=>r.sessionId));
   const legacyBlocks=new Set(this.lastState.sessions.filter(s=>!native.has(s.id)&&!s.dailyRetired&&!s.manualSuperseded&&taskTarget(s.linkedNotes?.[0])).map(s=>s.noteBlockId));
   for(const id of legacyBlocks){
    const binding=this.daily.bindings[id];if(!binding||isRegister(binding.source,this.plugin.config.areas))continue;
    records.push(...legacyRecords(binding,this.plugin.config.areas,this.lastState.sessions.filter(s=>s.noteBlockId===id)));
   }
   for(const r of records)for(const m of individualTaskShares(r,r.completed?(r.completedSeconds??Math.round(r.minutes*60)):Math.round(r.minutes*60))){
    const ref=this.resolve(m,this.daily.bindings[r.registerBlock]?.path);if(!ref||!r.registerBlock)continue;
    const key=ref.path+'#'+ref.id;
    if(!this.byTask.has(key))this.byTask.set(key,[]);
    this.byTask.get(key).push({...r,grossMinutes:r.minutes,minutes:m.share/60});
   }
   this.sessions=new Map(this.lastState.sessions.map(s=>[s.id,s]));
  }
  return taskStats(this.byTask.get(task.path+'#'+task.id)||[],this.sessions);
 }
 async reconcile(path){
  await this.daily.ready;
  const file=this.plugin.app.vault.getAbstractFileByPath(path);
  if(!file||file.extension!=='md')return;
  const tasks=this.index(path,await this.daily.readMarkdown(file));
  let issue='';
  for(const task of tasks){
   try{
    if('error' in task)throw Error(task.error);
    if(task.done)continue;
    if(task.id)await this.daily.syncMemberEstimate?.(task);
    if(task.unestimated)continue;
    if(task.token===task.signature){await this.reflect(task);continue;}
    if(task.times.length||task.day&&task.signature?.includes(','))await this.apply(task);
    else if(task.day){
     // An estimate edit alone must never remove independent panel assignments.
     await this.edit(task,line=>markTask(line,task.id,task.day,task.token));
    }
    else if(task.id&&this.stats(task).rows.length)await this.reflect(task);
   }catch(e){issue=e.message;}
  }
  if(issue)this.notify(path,issue);else this.errors.delete(path);
  this.daily.refresh(path);this.plugin.refresh?.(true);
 }
 // The task-specific transform is the only route that appends ordinary
 // task links; writeAllocations keeps its generic area-only guard.
 assertRegisterTaskSource(text){
  const blocks=findDailyBlocks(text,true);
  if(blocks.length!==findDailyBlocks(text).length||blocks.length>1)throw Error('Controlla i blocchi TEMPVS della daily.');
  const source=blocks[0]?.source;
  if(source?.trim()&&!isRegister(source,this.plugin.config.areas))throw Error('L’avvio preciso di una task richiede un blocco giornaliero per aree. La daily storica non viene convertita.');
 }
 appendTaskRequests(text,requests,task,source){
  if(source?.trim()&&!isRegister(source,this.plugin.config.areas)&&requests.length){
   if(task.noBreak)throw Error('Usa un blocco giornaliero per aree per programmare task senza pausa.');
   if(requests.some(r=>r.offsetMs!==undefined))throw Error('L’avvio preciso di una task richiede un blocco giornaliero per aree.');
   const current=findDailyBlocks(text)[0];
   const extra=requests.map(r=>legacyRow(r.area,r.minutes,r.start,r.dayOffset,[r.note],r.minutes,undefined,undefined));
   return replaceDailyBlock(text,current,[current.source,...extra].filter(Boolean).join('\n'));
  }
  // A second-exact legacy row must be writable by the completion writer:
  // its existing explicit-member form preserves the sole task's gross share.
  const legacy=!isCanonicalDaily(source);
  return requests.reduce((body,row)=>appendUnifiedAllocation(body,legacy&&!Number.isInteger(row.minutes)&&row.note.seconds===undefined?
   {...row,note:{...row.note,seconds:Math.round(row.minutes*60)}}:row,this.plugin.config.areas,{candidate:this.candidateTaskGrammar}),text);
 }
 async startManual(original,area,additional=false){
  const now=new Date();
  return this.scheduleManual(original,localDateString(now),area,formatTime(now),1,additional,now.getSeconds()*1000+now.getMilliseconds());
 }
 async scheduleManual(original,day,area,clock,count,additional=false,offsetMs){
  const current=(await this.refreshTask(original)).task;
  if(current.line!==original.line)throw Error('La task è cambiata. Riapri la nota.');
  if(current.done||current.unestimated)throw Error('Serve una task aperta con stima.');
  if(!validDay(day)||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clock))throw Error('Scegli una giornata e un orario validi.');
  if(offsetMs!==undefined&&(!Number.isSafeInteger(offsetMs)||offsetMs<0||offsetMs>=60000||count!==1))throw Error('Avvio preciso non valido.');
  if(!Number.isSafeInteger(count)||count<1||current.slotMinutes&&count>current.count)throw Error('Numero di sessioni non valido.');
  if(!this.areas(current).some(a=>a.name===area))throw Error('Scegli un’area valida per la task.');
  const remaining=task=>task.slotMinutes?(additional?task.slotMinutes:remainingTaskSlots(task,task.id?this.stats(task).rows:[])):null;
  const available=remaining(current);
  if(available&&count>available.length)throw Error('Numero di sessioni superiore a quelle residue. Per altro lavoro scegli sessioni aggiuntive.');
  const requiresRegister=offsetMs!==undefined||Boolean(current.slotMinutes)||Boolean(current.noBreak);
  // Q10: reject a historical source or template before assigning a task ID.
  if(requiresRegister)this.assertRegisterTaskSource(await this.daily.allocationDraft(day));
  const task=await this.identify(current);
  const selected=remaining(task);
  if(JSON.stringify(selected)!==JSON.stringify(available))throw Error('Le sessioni della task sono cambiate. Riapri la pianificazione.');
  const selection={...task,count,times:[clock],...(selected?{slotMinutes:selected.slice(0,count)}:{})};
  const requests=startsFor(selection,day).map((s,i)=>({id:'slot-'+makeId(),date:day,area,start:s.start,minutes:taskSlotMinutes(selection,i),cycleMinutes:taskSlotMinutes(selection,i),dayOffset:s.date!==day,note:taskNote(task),...(offsetMs!==undefined?{offsetMs}:{})}));
  const binding=Object.values(this.daily.bindings).find(b=>b.date===day);
  await this.daily.writeAllocations([{date:day,area}],false,text=>{
   if(requiresRegister)this.assertRegisterTaskSource(text);
   const block=findDailyBlocks(text)[0];
   if(binding&&(binding.source??'')!==(block?.source??''))throw Error('La daily è cambiata. Attendi la sincronizzazione.');
   if(JSON.stringify(remaining(task))!==JSON.stringify(selected))throw Error('Le sessioni della task sono cambiate. Riapri la pianificazione.');
   return this.appendTaskRequests(text,requests,task,block?.source);
  });
 }
 async apply(original,chosenArea){
  let task=await this.identify(original);
  const {rows}=this.stats(task);
  if(rows.some(r=>r.members!==undefined)){
   if(task.times.length&&task.signature!==task.token)throw Error('Questa task condivide una sessione. Modifica gli orari dalla daily.');
   return;
  }
  const days=new Set(rows.map(r=>r.registerDay));
  if(days.size>1)throw Error('La task è distribuita su più giornate. Modifica gli orari nelle rispettive daily.');
  const day=task.day||[...days][0]||localDateString();
  const firstSchedule=!task.day||task.signature==='pending';
  if(!task.day)task=await this.edit(task,line=>markTask(line,task.id,day,'pending'));
  const areas=this.areas(task);
  const area=chosenArea||([...new Set(rows.map(r=>r.area))].length===1?rows[0].area:areas.length===1?areas[0].name:null);
  if(!area)throw Error('Scegli l’area in Pianifica task per confermare gli orari.');
  const slots=startsFor(task,day);
  const protectedRows=rows.filter(r=>r.locked);
  const mutable=rows.filter(r=>!r.locked);
  const keep=new Set(protectedRows.map(r=>r.sourceRow));
  const remove=new Set(mutable.map(r=>r.sourceRow));
  if([...remove].some(row=>!Number.isInteger(row)||keep.has(row)))throw Error('La riga contiene anche sessioni svolte. Modifica le sessioni future dalla daily.');
  if(!firstSchedule&&slots.slice(protectedRows.length).some(s=>s.instant<=Date.now()))throw Error('Modifica soltanto gli orari futuri. Le sessioni svolte sono nello storico.');
  const requests=slots.slice(protectedRows.length).map((s,i)=>({id:'slot-'+(mutable[i]?.sessionId||makeId()),date:day,area,minutes:taskSlotMinutes(task,i+protectedRows.length),cycleMinutes:taskSlotMinutes(task,i+protectedRows.length),
   start:s.start,dayOffset:s.date!==day,note:taskNote(task)}));
  const binding=Object.values(this.daily.bindings).find(b=>b.date===day);
  const transform=text=>{
   const block=findDailyBlocks(text)[0];
   if((binding?.source??'')!==(block?.source??''))throw Error('La daily è cambiata. Attendi la sincronizzazione.');
   if(remove.size){
    const lines=block.source.split(/\r?\n/);
    text=replaceDailyBlock(text,block,lines.filter((_,i)=>!remove.has(i)).join('\n'));
   }
   return this.appendTaskRequests(text,requests,task,binding?.source);
  };
  if(requests.length||remove.size)await this.daily.writeAllocations([{date:day,area}],false,transform);
  task=await this.edit(task,line=>markTask(line,task.id,day,task.token));
  return task;
 }
 async reflect(task){
  const {rows}=this.stats(task);
  const scheduled=rows.filter(r=>!headingTiming(r.cycleAttributions));
  if(rows.length&&!scheduled.length)return;
  const list=scheduled.sort((a,b)=>a.date.localeCompare(b.date)||(a.start||'').localeCompare(b.start||''));
  const full=list.length===task.count&&list.every((r,i)=>r.start&&r.start.length===5&&(r.grossMinutes??r.minutes)===taskSlotMinutes(task,i)&&r.registerDay===list[0].registerDay);
  let clocks=[];
  if(full){
   const times=list.map(r=>r.start);
   // A compact consecutive schedule can represent a crossing of midnight.
   const consecutive=startsFor({...task,times:[times[0]]},list[0].registerDay);
   const compact=consecutive.every((s,i)=>s.date===list[i].date&&s.start===times[i]);
   if(compact&&task.times.length===1)clocks=[times[0]];
   else if(list.every(r=>r.date===r.registerDay))clocks=times;
   else if(compact)clocks=[times[0]];
  }
  if(clocks.join()===task.times.join())return;
  const {text,token}=taskTimingText(task,clocks);
  await this.edit(task,line=>markTask(line.slice(0,task.start)+text+line.slice(task.end),task.id,list[0]?.registerDay||task.day,token));
 }
 changed(before='',after=''){
  if(this.daily.indexing||before===after)return;
  const paths=new Set();
  for(const text of [before,after])for(const note of noteLinks(text)){
   const task=this.resolve(note);if(task)paths.add(task.path);
  }
  for(const path of paths)this.schedule(path);
 }
}

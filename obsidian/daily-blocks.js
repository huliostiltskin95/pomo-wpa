import {expandRoutines,readRun} from './native-routine.js';
import {importLegacyResource} from './resource-sequence-legacy.js';
import {activeResource,addResource,completeResource,createResourceSequence,createResourceTransition,resourceSessionIdentity} from './resource-sequence.js';
import {readResourceSequenceRow,resourceSequenceRow} from './resource-sequence-syntax.js';
import {PILOT_PROFILE,DAILY_AUTHORITY} from './pilot-profile.js';
import {continuousIntervals,continuousDateTime} from './continuous-intervals.js';
import {registerSummary} from './daily-summary.js';
import {taskTarget} from './task-syntax.js';
import {materializeHeadings} from './heading-associations.js';
import {expandCompletedRows,retrospectiveTotals} from './retrospective.js';
import {movedTarget,moveBlockLinks} from './moved-links.js';
import {bareSessionRow,membersOf,withMembers,distributeParts,taskWorkSeconds} from './shared-sessions.js';
import {memberEdit,editable,dayRecords,sessionLine,replaceSessionRows} from './session-edit.js';
import {canonicalSessionLine} from './canonical-session.js';
import {legacyRecords,legacyRow,rewriteTimes} from './session-order.js';
import {dailyInterval,timeFirstRow,flexibleAllocation,matchCalendarEntry} from './plain-syntax.js';
import {freeBudgetSessions,readableDuration,matchBudgetHeading,readableCreditSlots,parseAreaRegister,diagnoseCanonicalRegister} from './area-register.js';
import {isCanonicalDaily} from './canonical-daily.js';
import {appendAreaRow,allocationBlock,appendUnifiedAllocation,mergeAllocationBlocks,readAllocations,canonicalPlannerRows} from './daily-allocations.js';
import {DailyPlannerModal,CanonicalPreviewModal} from './daily-planner-modal.js';
import {intervalRow,splitRows,preserveSplitTimer,preserveSplitTimerParts} from './split-session.js';
import {renderManualEstimates} from './manual-estimates.js';
import {isLedger,isAutomaticLedger,updateAutomaticLedger} from './note-ledger.js';
import {renderSyntaxLine} from './syntax.js';
import {isEstimateSource,isActivitySource,markActivity} from '../core/tempo-estimates.js';
import {MarkdownRenderChild,Notice,moment} from 'obsidian';
import {normalizeArchive} from '../core/tempo-simple.js';
import {sessionBounds} from '../core/tempo-core.js';
import {validDay,isRegister,applyRegister,findDailyBlocks,blockIdentity,explicitDay,resolveDailyDate,replaceDailyBlock,prepareDailyPlan,applyDailyPlan,serializeDailyPlan,archivePlanningKey,daySessions,isLocked,assertRegisterReplaySafe,replayKey} from './daily-plan.js';

function newDailyPlanIds(plan, state) {
  const existing = new Set(state.sessions.map((session) => session.id));
  if (plan.records) {
    // A register row can already have a history ID without a timed session.
    for (const record of state.history) existing.add(record.sessionId);
    // Explicit slot IDs are parsed directly and must not also be fed to the
    // generator for the next unmarked slot on a clean reload.
    const explicit=new Set([...(plan.source||'').matchAll(/<!-- tempvs-allocation:slot-([\w-]+) -->/g)].map(m=>m[1]));
    return plan.records.map((record) => record.sessionId).filter((id) => !existing.has(id)&&!explicit.has(id));
  }
  return plan.sessions.map((session) => session.id).filter((id) => !existing.has(id));
}

const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
// Beta.3 group and block markers have no authority. Remove only their exact
// recognized forms inside a daily; never touch other Markdown or task metadata.
const hasResourceRows=source=>/ <!-- tempvs-resources:/.test(source);
const withoutShadowMarkers=source=>hasResourceRows(source)?source:source.replace(/^\s*<!-- tempvs-block:[A-Za-z0-9-]{1,100} -->[ \t]*(?:\r?\n|$)/gm,'').replace(/ <!-- tempvs-group:[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12} -->[ \t]*(?=\r?$)/gm,'');
const plain=source=>source.split(/\r?\n/).filter(line=>hasResourceRows(source)||!/^\s*<!-- tempvs-block:/.test(line)).map(line=>line.replace(/\s*<!-- tempvs-session:[^>]+-->\s*$/,'')).join('\n');
// Restore row identities behind the editor, so the visible form stays ordinary text.
export function restoreRowIds(original,edited){
 const rows=original.split(/\r?\n/).filter(line=>line.trim()&&!/^\s*(?:date:|<!-- tempvs-block:)/i.test(line));
 const next=edited.split(/\r?\n/);const actual=next.filter(line=>line.trim()&&!/^\s*date:/i.test(line));
 const used=new Set();let at=0;
 return next.map(line=>{
  if(!line.trim()||/^\s*date:/i.test(line))return line;
  const same=rows.findIndex((row,i)=>!used.has(i)&&plain(row)===line);
  const index=same>=0?same:actual.length===rows.length&&!used.has(at)?at:-1;at++;
  if(index<0)return line;used.add(index);
  return line+(rows[index].match(/\s*<!-- tempvs-session:[^>]+-->\s*$/)?.[0]||'');
 }).join('\n');
}
export class DailyBlocks {
 constructor(plugin){this.plugin=plugin;this.children=new Set();this.chain=Promise.resolve();this.destroyed=false;this.applying=false;this.timers=new Map();this.errors=new Map();this.detached=new Set();this.ledgerVersions=new Map();this.partialDays=new Map();this.allocationsByDay=new Map();}
 get bindings(){return this.plugin.dailyNotes;}
 start(){
  for(const language of ['TEMPVS','tempvs','TEMPUS','tempus'])this.plugin.registerMarkdownCodeBlockProcessor(language,(source,el,ctx)=>ctx.addChild(new DailyBlock(el,this,ctx,source)));
  this.plugin.registerMarkdownCodeBlockProcessor('tempvs-assegnazioni',(source,el)=>{
   el.createEl('strong',{text:'TEMPVS · Da programmare'});
   el.createEl('pre').createEl('code',{text:source.replace(/\s+<!-- tempvs-allocation:[\w-]+ -->/g,'')});
  });
  const vault=this.plugin.app.vault;
  if(this.plugin.app.workspace.on)this.plugin.registerEvent(this.plugin.app.workspace.on('editor-change',(_editor,view)=>{if(view?.file?.extension==='md')this.schedule(view.file.path);}));
  if(this.plugin.app.workspace.on)this.plugin.registerEvent(this.plugin.app.workspace.on('file-open',file=>{
   const date=this.panelDay(file);
   if(date)this.selectDay(file.path,date);
   else for(const {view} of this.plugin.app.workspace.getLeavesOfType?.('tempvs-timer')||[]){
    if(file&&view)view.dailyContext=null;
   }
   if(file?.extension==='md'&&!date){this.schedule(file.path);}
  }));
  if(vault?.on){
   this.plugin.registerEvent(vault.on('modify',file=>{if(file.extension==='md'){this.schedule(file.path);}}));
   this.plugin.registerEvent(vault.on('delete',file=>{
    
    this.plugin.taskSync?.files.delete(file.path);this.plugin.taskSync?.ledgerAreas.delete(file.path);
    for(const [day,entries] of this.allocationsByDay)if(entries.some(entry=>entry.file.path===file.path))this.allocationsByDay.delete(day);
    const hadPartial=this.partialDays.delete(file.path);
    const id=this.bindingId(file.path);
    if(id){
     // Block ledger writes until the missing binding is safely reconciled.
     (this.unreadDays??=new Set()).add(file.path);
     this.queue(async()=>{
      if(this.bindings[id]?.path!==file.path||vault.getAbstractFileByPath(file.path))return;
      this.removeMissingBinding(id);
      this.unreadDays.delete(file.path);this.errors.delete(file.path);
      await this.syncLedgers();this.plugin.refresh(true);
     }).catch(error=>{this.errors.set(file.path,error.message);(this.unreadDays??=new Set()).add(file.path);new Notice('TEMPVS: '+error.message);this.plugin.refresh?.(true);});
    }else if(hadPartial||this.unreadDays?.delete(file.path))this.queue(()=>this.syncLedgers());
    this.plugin.refresh?.(true);
   }));
   this.plugin.registerEvent(vault.on('delete',file=>{this.plugin.estimates?.archive(file.path).catch(e=>new Notice(e.message));}));
   this.plugin.registerEvent(vault.on('rename',(file,oldPath)=>{
    const newPath=file.path;
    this.plugin.taskSync?.files.delete(oldPath);this.plugin.taskSync?.ledgerAreas.delete(oldPath);this.schedule(newPath);
    this.queue(()=>this.moveReferences(oldPath,newPath)).catch(e=>new Notice('TEMPVS: '+e.message));
   }));
  }
  if(vault?.on)this.plugin.registerEvent(vault.on('create',file=>{if(file.extension==='md'){this.schedule(file.path);this.queue(()=>this.syncLedgers()).catch(error=>new Notice(error.message));}}));
  const cache=this.plugin.app.metadataCache;
  if(cache?.on){
   for(const event of ['changed','deleted','resolved']){
    this.plugin.registerEvent(cache.on(event,()=>{
     this.creditAliases=null;
     clearTimeout(this.creditRefresh);
     this.creditRefresh=setTimeout(()=>{
      // Tasks and heading indexes can settle after the vault modify event.
      // Refresh the Timer once the Obsidian metadata cache has caught up.
      if(!this.destroyed&&this.plugin.taskSync?.files.size)this.plugin.refresh?.(true);
      this.queue(()=>this.syncLedgers()).catch(()=>{});
     },350);
    }));
   }
  }
  // Daily Markdown owns each session; detaching would leave an orphan.

  this.plugin.addCommand({id:'rebuild-note-ledgers',name:'Ricalcola consuntivi delle note',callback:async()=>{
   if(this.rebuildingLedgers)return;this.rebuildingLedgers=true;
   try{await this.ready?.catch(()=>{});await this.initialize();if(this.unreadDays?.size)throw Error('Correggi le daily non leggibili prima di ricalcolare.');new Notice('TEMPVS: consuntivi ricalcolati.');}catch(e){new Notice(e.message);}finally{this.rebuildingLedgers=false;}
  }});
  this.plugin.addCommand({id:'plan-daily-note',name:'Pianifica la giornata',callback:async()=>{
   try{new DailyPlannerModal(this,await this.plannerTarget()).open();}
   catch(error){new Notice(error.message);}
  }});
  this.plugin.addCommand({id:'insert-daily-plan',name:'Inserisci blocco TEMPVS nella nota',editorCallback:editor=>editor.replaceSelection('```TEMPVS\n'+this.plugin.state.defaults.simple.areas.map(a=>'@'+a.name+' = 0h').join('\n\n')+'\n```\n')});
  this.plugin.app.workspace.onLayoutReady?.(()=>{
   this.ready=this.initialize().catch(error=>{new Notice('TEMPVS: '+error.message);throw error;});
   this.ready.catch(()=>{});
  });
 }
 dailyLocation(date){
  const {workspace,vault,internalPlugins}=this.plugin.app;
  const active=workspace.getActiveFile?.();
  const binding=Object.values(this.bindings).find(entry=>entry.date===date);
  const settings=internalPlugins?.getPluginById('daily-notes')?.instance?.options||{};
  const format=settings.format||'YYYY-MM-DD';
  const name=moment?.(date,'YYYY-MM-DD',true)?.format?.(format)||date;
  const path=[settings.folder,name+'.md'].filter(Boolean).join('/').replace(/^\/+|\/+(?=\/)/g,'');
  const activeMatches=active?.extension==='md'&&(active.basename===date||active.basename===name.split('/').at(-1));
  const cached=this.allocationsByDay.get(date)?.[0]?.file;
  const file=(binding&&vault?.getAbstractFileByPath(binding.path))||
   vault?.getAbstractFileByPath(path)||(activeMatches&&(!settings.folder||active.path===path)?active:null)||(cached&&vault?.getAbstractFileByPath(cached.path));
  return {file:file?.extension==='md'?file:null,path,settings};
 }
 async dailyTemplate(date,path,settings){
  const {vault}=this.plugin.app;
  const template=settings.template&&(
   this.plugin.app.metadataCache?.getFirstLinkpathDest?.(settings.template,'')||
   vault.getAbstractFileByPath(settings.template)
  );
  const initial=template?.extension==='md'?await vault.read(template):'';
  const day=moment?.(date,'YYYY-MM-DD',true);
  const title=path.split('/').at(-1).slice(0,-3);
  const body=initial.replace(/{{title}}/gi,()=>title)
   .replace(/{{date(?::([^}]+))?}}/gi,(_all,format)=>day?.format?.(format||'YYYY-MM-DD')||date)
   .replace(/{{time(?::([^}]+))?}}/gi,(all,format)=>moment?.()?.format?.(format||'HH:mm')||all);
  return body;
 }
 async allocationDraft(date){
  await this.ready;
  const {file,path,settings}=this.dailyLocation(date);
  return file?this.readMarkdown(file):this.dailyTemplate(date,path,settings);
 }
 async loadAllocations(date,file=this.dailyLocation(date).file){
  if(!file){
   if(this.allocationsByDay.delete(date))this.plugin.refresh?.(true);
   return;
  }
  const markdown=await this.readMarkdown(file);
  this.cacheAllocations(date,file,markdown);
 }
 cacheAllocations(date,file,markdown){
  const entries=readAllocations(allocationBlock(markdown),file,date,this.plugin.state.defaults.simple.areas);
  const previous=this.allocationsByDay.get(date)||[];
  if(!entries.length)this.allocationsByDay.delete(date);
  else this.allocationsByDay.set(date,entries);
  if(JSON.stringify(previous.map(({file,...entry})=>entry))!==JSON.stringify(entries.map(({file,...entry})=>entry)))
   this.plugin.refresh?.(true);
 }
 writeAllocation(allocation,respectBudget=false){return this.writeAllocations([allocation],respectBudget);}
 async writeAllocations(rows,respectBudget=false,transform){
  await this.ready;
  if(rows.some(row=>row.note&&!(row.note.noBreak&&taskTarget(row.note))||row.notes?.length||row.members?.length))throw Error('Le sessioni appartengono soltanto alle aree.');
  const allocation=rows[0];
  if(!allocation||rows.some(r=>r.date!==allocation.date))throw Error('Usa una giornata per operazione.');
  const areas=this.plugin.state.defaults.simple.areas;
  const append=transform||(text=>rows.reduce((out,row)=>{
   const block=findDailyBlocks(out)[0];
   if(row.start&&!row.note?.noBreak&&row.note?.seconds==null&&row.note?.label?.startsWith('⌚ ')&&block?.source.trim()&&!isRegister(block.source,areas)){
    return replaceDailyBlock(out,block,block.source+'\n'+legacyRow(row.area,row.minutes,row.start,row.dayOffset,[row.note],row.cycleMinutes,row.focusMinutes,row.customBreakMinutes));
   }
   if(!respectBudget||isCanonicalDaily(block?.source))return appendUnifiedAllocation(out,row,areas);
   const blocks=findDailyBlocks(out,true);
   if(blocks.length>1||blocks[0]?.unclosed||blocks[0]&&isLedger(blocks[0].source))throw Error('Controlla i blocchi TEMPVS della daily.');
   const link=row.note?' [['+row.note.path+'|'+(row.note.label||row.note.path).replace(/[\[\]|\r\n]/g,' ').trim()+']]':'';
   return appendAreaRow(out,blocks[0],row.area,row.minutes+'m'+link,areas);
  },text));
  const file=await this.queue(async()=>{
   const {vault}=this.plugin.app;
   let markdown;
   let {file,path,settings}=this.dailyLocation(allocation.date);
   if(!file){
    const folders=path.split('/').slice(0,-1);
    for(let i=1;i<=folders.length;i++){
     const folder=folders.slice(0,i).join('/');
     if(!vault.getAbstractFileByPath(folder))await vault.createFolder(folder);
    }
    const body=await this.dailyTemplate(allocation.date,path,settings);
    markdown=append(body);
    this.validateAllocationSource(markdown,allocation.date,path,respectBudget?allocation.area:null);
    file=await vault.create(path,markdown);
   }else{
    const before=await this.readMarkdown(file);
    if(!allocation.id||!findDailyBlocks(before)[0]?.source.includes('<!-- tempvs-allocation:'+allocation.id+' -->')){
     markdown=append(before);
     this.validateAllocationSource(markdown,allocation.date,file.path,respectBudget?allocation.area:null);
     await this.replaceAllocationText(file,before,markdown,()=>this.validateAllocationSource(markdown,allocation.date,file.path,respectBudget?allocation.area:null));
    }
   }
   return file;
  });
  try{await this.syncFile(file.path);}
  catch(error){this.schedule(file.path);new Notice('Assegnazione salvata. Sincronizzazione TEMPVS: '+error.message);}
 }
 validateAllocationSource(markdown,date,path,area){
  const block=findDailyBlocks(markdown)[0];
  const blockId=this.bindingId(path)||blockIdentity(block.source)||uid();
  this.validateBinding(blockId,path,date);
  const plan=this.preparePlan({source:block.source,date,blockId,state:this.plugin.state,previousSource:this.bindings[blockId]?.source,
   protectedBlockIds:this.protectedBlocks(blockId),protectRegisterReplay:true,preserveRegisterHistory:true});
  const budget=plan.budgets?.find(b=>b.area===area);
  if(budget?.seconds!=null&&budget.assigned>budget.seconds)throw Error('Tempo superiore al budget disponibile.');
 }
 updateUnifiedAllocation(entry,start){
  return this.queue(async()=>{
   const context=await this.context(entry.file.path);
   const blockId=this.bindingId(entry.file.path);
   const lines=context?.block.source.split(/\r?\n/);
   if(context?.date!==entry.date||!blockId||lines?.[entry.index]!==entry.raw)
    throw Error('L’assegnazione è cambiata. Riapri la giornata e riprova.');
   const simple=timeFirstRow(entry.raw);
   if(isCanonicalDaily(context.block.source)){
    const siblings=this.plugin.state.history.filter(h=>h.registerBlock===blockId&&h.sourceRow===entry.index);
    if(!siblings.some(h=>h.sessionId===entry.id))throw Error('L’assegnazione non è più disponibile.');
    const byId=new Map(this.plugin.state.sessions.map(s=>[s.id,s]));
    const at=start?new Date(entry.date+'T'+start):null;
    if(at&&!Number.isFinite(+at))throw Error('Orario non valido.');
    lines.splice(entry.index,1,...siblings.flatMap(h=>h.sessionId===entry.id?
     (at?[canonicalSessionLine(h,null,entry.date,at)]:[]):
     [canonicalSessionLine(h,byId.get(h.sessionId),entry.date)]));
   }else if(entry.members&&start){
    const row={...entry,start,sessionId:entry.id};
    const instant=new Date(entry.date+'T'+start);
    lines[entry.index]=sessionLine(row,{timerStartedAt:instant.toISOString(),timerEndsAt:new Date(+instant+entry.minutes*60000).toISOString(),
     date:entry.date,start,end:start,cycleMinutes:entry.cycleMinutes,workMinutes:entry.focusMinutes},entry.date);
   }else
   if(simple){
    const rows=[];
    if(start)rows.push([start,(simple.repeated?'1x':'')+simple.duration,simple.links].filter(Boolean).join(' '));
    if(simple.count>1)rows.push([(simple.count-1)+'x'+simple.duration,simple.links].filter(Boolean).join(' '));
    lines.splice(entry.index,1,...rows);
   }else if(start && flexibleAllocation(entry.raw))lines[entry.index]=entry.raw.trimEnd()+' '+start;
   else if(start)lines[entry.index]=entry.raw.replace(/^(\s*-\s*(?:\[\[[^\]\[]+\]\]\s+)?@\d+(?:[.,]\d+)?[hms]?)(?=\s|$)/i,'$1 +'+start);
   else lines.splice(entry.index,1);
   const source=lines.join('\n');
   const plan=this.preparePlan({source,date:entry.date,blockId,state:this.plugin.state,previousSource:context.block.source,
    protectedBlockIds:this.protectedBlocks(blockId),protectRegisterReplay:true,preserveRegisterHistory:true});
   await this.commit({...context,...plan,originalSource:context.block.source,preserveSource:true});
   this.plugin.refresh?.(true);
  });
 }
 async replaceAllocationText(file,before,after,validate){
  const {vault,workspace}=this.plugin.app;
  await vault.process(file,current=>{
   if(current!==before||(workspace.getLeavesOfType?.('markdown')||[]).some(({view})=>
    view?.file?.path===file.path&&view.getMode?.()!=='preview'&&view.editor&&view.editor.getValue()!==current))
    throw Error('La nota sta cambiando. Attendi il salvataggio e riprova.');
   validate?.();
   return after;
  });
 }
 async consumeAllocation(entry,commit){
  await this.queue(async()=>{
   const {file,date,index,raw}=entry;
   const before=await this.readMarkdown(file),block=allocationBlock(before);
   const lines=block?.source.split(/\r?\n/);
   if(lines?.[index]!==raw)throw Error('L’assegnazione è cambiata. Riapri la giornata e riprova.');
   lines.splice(index,1);
   const after=replaceDailyBlock(before,block,lines.join('\n'));
   await this.replaceAllocationText(file,before,after);
   this.applying=true;
   try{if(commit)await commit();}
   catch(error){
    await this.replaceAllocationText(file,after,before);
    throw error;
   }finally{this.applying=false;}
   this.cacheAllocations(date,file,after);
  });
  if(commit)await this.archiveChanged();
 }
 async migrateAllocationBlock(file){
  const before=await this.readMarkdown(file);
  if(!/tempvs-assegnazioni/i.test(before)||!allocationBlock(before))return;
  const context=await this.context(file.path);
  const date=context?.date||this.panelDay(file);
  if(!date||context?.kind)return;
  const after=mergeAllocationBlocks(before,file,date,this.plugin.state.defaults.simple.areas);
  if(before===after)return;
  if(findDailyBlocks(after).length)this.validateAllocationSource(after,date,file.path);
  await this.replaceAllocationText(file,before,after);
 }
 async migrateAllocations(){
  for(const entry of this.plugin.allocations||[]){
   try{
    await this.writeAllocation(entry);
    await this.plugin.change(()=>{
     this.plugin.allocations=this.plugin.allocations.filter(item=>item.id!==entry.id);
    });
   }catch(error){new Notice('TEMPVS: assegnazione del '+entry.date+' ancora da trasferire. '+error.message);}
  }
 }
 async plannerTarget(){
  const {workspace,vault,internalPlugins}=this.plugin.app;
  const settings=internalPlugins?.getPluginById('daily-notes')?.instance?.options||{};
  const format=settings.format||'YYYY-MM-DD';
  const active=workspace.getActiveFile?.();
  if(active?.extension==='md'){
   if(this.bindingId(active.path)||moment(active.basename,format,true).isValid()||/^\d{4}-\d\d-\d\d$/.test(active.basename))return active;
   const context=await this.context(active.path).catch(()=>null);
   if(context?.date)return active;
  }
  const today=moment();
  const binding=Object.values(this.bindings).find(b=>b.date===today.format('YYYY-MM-DD'));
  const path=binding?.path||[settings.folder,today.format(format)+'.md'].filter(Boolean).join('/').replace(/^\/+|\/+(?=\/)/g,'');
  const file=vault.getAbstractFileByPath(path);
  if(file?.extension==='md')return file;
  throw Error('Apri la nota quotidiana da pianificare e richiama il comando.');
 }
 async dayBudgets(day){
  await this.ready;
  const {file}=this.dailyLocation(day);
  if(!file)return {budgets:[]};
  const context=await this.context(file.path);
  if(context?.date!==day||!context.block.source.split(/\r?\n/).some(line=>matchBudgetHeading(line,this.plugin.state.defaults.simple.areas)?.value!=null))return {budgets:[]};
  const {budgets}=parseAreaRegister(context.block.source,this.plugin.config.areas,this.plugin.state.defaults);
  return {file,budgets:budgets.filter(b=>b.seconds!==null)};
 }
 takeBudgetSession(file,day,area,seconds,{link,start}={}){
  const duration=seconds%60?seconds+'s':seconds/60+'m';
  return this.appendPlannerRow(file,[start,'1x'+duration,link].filter(Boolean).join(' '),area,day,seconds);
 }
 async appendPlannerRow(file,row,area,budgetDay,freeSeconds){
  if(!row.trim()||/[\r\n]/.test(row))throw Error('Inserisci una sola attività.');
  await this.queue(async()=>{
   const {vault,workspace,metadataCache,internalPlugins}=this.plugin.app;
   const context=await this.context(file.path);
   if(context?.kind)throw Error('Questa nota contiene una stima o un totale. Apri la nota quotidiana.');
   const markdown=context?.markdown??await this.readMarkdown(file);
   if(findDailyBlocks(markdown,true).length!==findDailyBlocks(markdown).length)throw Error('Chiudi il blocco TEMPVS prima di aggiungere una riga.');
   const original=context?.block.source||'';
   const areas=this.plugin.state.defaults.simple.areas;
   if(isCanonicalDaily(original)){
    if(!area)throw Error('Indica un’area presente nella daily.');
    row=canonicalPlannerRows(row,area,areas);
    parseAreaRegister('@'+area+' = 0h\n'+row,areas,this.plugin.state.defaults);
   }else if(area)parseAreaRegister('@'+area+'\n'+row,areas,this.plugin.state.defaults);
   let expectedAssigned;
   if(freeSeconds!==undefined){
    const {budgets}=parseAreaRegister(original,areas,this.plugin.state.defaults);
    const budget=budgets.find(b=>b.area===area);
    if(!freeBudgetSessions(budget).some(group=>group.seconds===freeSeconds))
     throw Error('Questa sessione libera è cambiata. Riapri la pianificazione.');
    expectedAssigned=budget.assigned+freeSeconds;
   }
   const next=appendAreaRow(markdown,context?.block,area,row,areas);
   const merged=findDailyBlocks(next)[0];
   if(!merged||!row.split('\n').every(line=>merged.source.split(/\r?\n/).includes(line)))throw Error('Chiudi il blocco di codice aperto nella nota.');
   const date=context?.date||resolveDailyDate('',file,{moment,format:internalPlugins?.getPluginById('daily-notes')?.instance?.options?.format||'YYYY-MM-DD',frontmatter:metadataCache?.getFileCache(file)?.frontmatter});
   const id=this.bindingId(file.path)||blockIdentity(original)||uid();
   this.validateBinding(id,file.path,date);
   const prepare=()=>this.preparePlan({source:merged.source,date,blockId:id,state:this.plugin.state,previousSource:this.bindings[id]?.source,protectedBlockIds:this.protectedBlocks(id),protectRegisterReplay:true,preserveRegisterHistory:true});
   const proposal=prepare();
   if(budgetDay){
    const budget=proposal.budgets?.find(b=>b.area===area);
    if(date!==budgetDay||budget?.seconds==null||budget.assigned>budget.seconds)
     throw Error('Il budget disponibile è cambiato o è insufficiente. Riapri l’assegnazione per vedere il residuo.');
    if(expectedAssigned!==undefined&&budget.assigned!==expectedAssigned)
     throw Error('Controlla le righe incomplete nella sezione '+area+' prima di assegnare questa sessione.');
   }
   await vault.process(file,current=>{
    if(current!==markdown||(workspace.getLeavesOfType?.('markdown')||[]).some(({view})=>view?.file?.path===file.path&&view.getMode?.()!=='preview'&&view.editor&&view.editor.getValue()!==current))throw Error('La nota sta cambiando. Attendi il salvataggio e riprova.');
    prepare();
    return next;
   });
   this.detached.delete(file.path);
  });
  // The row is already durable. A sync failure must not invite a duplicate submission.
  try{await this.syncFile(file.path);}
  catch(error){this.schedule(file.path);new Notice('Riga salvata. Sincronizzazione TEMPVS: '+error.message);}
 }
 async moveReferences(oldPath,newPath){
  const plugin=this.plugin;
  const relocated=path=>path===oldPath||path.startsWith(oldPath+'/')?newPath+path.slice(oldPath.length):path;
  for(const path of [...this.partialDays.keys()])if(relocated(path)!==path){this.partialDays.delete(path);this.schedule(relocated(path));}
  const notes=(plugin.estimates?.notes||[]).filter(n=>relocated(n.path)!==n.path);
  const bindings=Object.values(this.bindings).filter(b=>relocated(b.path)!==b.path);
  const changed=Object.entries(this.bindings).filter(([,b])=>moveBlockLinks(b.source,target=>movedTarget(target,oldPath,newPath,b.path,(p,s)=>plugin.app.metadataCache?.getFirstLinkpathDest?.(p,s)))!==b.source);
  if(this.ledgerVersions.has(oldPath)){this.ledgerVersions.delete(oldPath);this.ledgerVersions.set(newPath,null);}
  if(!notes.length&&!bindings.length&&!changed.length){await this.syncLedgers();return;}
  this.applying=true;
  try{await plugin.change(()=>{
   for(const n of notes){n.path=relocated(n.path);n.title=n.path.split('/').pop().replace(/\.md$/i,'');}
   for(const b of bindings)b.path=relocated(b.path);
  });
   for(const [id,b] of changed){const ctx=await this.context(b.path);if(!ctx||ctx.kind)continue;
    const source=moveBlockLinks(ctx.block.source,target=>movedTarget(target,oldPath,newPath,b.path,(p,s)=>plugin.app.metadataCache?.getFirstLinkpathDest?.(p,s)));
    if(source!==ctx.block.source)await this.writeSource(ctx.file,id,ctx.block.source,source,ctx.block.lineStart);
    this.schedule(b.path);
   }
  }finally{this.applying=false;this.refresh();}
  if(!changed.length)await this.syncLedgers();
 }
 queue(work){const result=this.chain.catch(()=>{}).then(()=>{if(this.destroyed)throw Error('TEMPVS non è attivo.');return work();});this.chain=result;return result;}
 refresh(path){for(const child of this.children)if(!path||child.ctx.sourcePath===path)child.refresh();}
 schedule(path){
  if(this.destroyed||this.detached.has(path))return;
  clearTimeout(this.timers.get(path));
  this.timers.set(path,setTimeout(()=>{this.timers.delete(path);this.syncFile(path).catch(error=>{this.errors.set(path,error.message);this.plugin.refresh?.(true);this.refresh(path);});},350));
 }
 resolveCreditPath(path,source){
  const {metadataCache,vault}=this.plugin.app;
  const destination=metadataCache?.getFirstLinkpathDest?.(path,source);
  if(destination)return destination.path;
  if(!metadataCache?.getFileCache||!path||path.includes('/'))return;
  if(!this.creditAliases){
   const index=new Map();
   for(const file of vault.getMarkdownFiles()){
    const fm=metadataCache.getFileCache(file)?.frontmatter;
    const aliases=Array.isArray(fm?.aliases)?fm.aliases:[fm?.aliases];
    for(const value of [fm?.title,...aliases]){
     if(typeof value!=='string')continue;
     const key=value.trim().normalize().toLowerCase();
     if(index.has(key)&&index.get(key)!==file.path)index.set(key,null);
     else index.set(key,file.path);
    }
   }
   this.creditAliases=index;
  }
  return this.creditAliases.get(path.trim().normalize().toLowerCase());
 }
 // T: entries remain manual; only generated C: rows are replaced.
 async syncLedgers(forcePath){
  const {app,state}=this.plugin,vault=app.vault;
  if(!vault?.process||this.indexing||this.unreadDays?.size)return;
  if(forcePath&&!this.ledgerVersions.has(forcePath)&&!state.history.some(r=>r.completed))return;
  const totals=retrospectiveTotals(state,id=>this.bindings[id]?.path,(target,source)=>this.resolveCreditPath(target,source),{includeHeadingTimers:false});
  const paths=forcePath?[forcePath]:new Set([...totals.keys(),...this.ledgerVersions.keys()]);
  for(const path of paths){
   const areas=totals.get(path)||new Map(),version=JSON.stringify([...areas].sort());
   if(!forcePath&&version===this.ledgerVersions.get(path))continue;
   const file=vault.getAbstractFileByPath(path);
   if(file?.extension!=='md'||file.path!==path||this.panelDay(file)){this.ledgerVersions.delete(path);continue;}
   try{
    const before=await this.readMarkdown(file),after=updateAutomaticLedger(before,areas);
    if(before!==after)await vault.process(file,current=>{if(current!==before)throw Error('Modifica in corso: consuntivo non aggiornato.');return after;});
    if(areas.size)this.ledgerVersions.set(path,version);else this.ledgerVersions.delete(path);
   }catch(error){this.errors.set(path,error.message);this.ledgerVersions.set(path,null);}
  }
 }
 preparePlan(options){
  const keepHeadingOpen=session=>Boolean(this.plugin.timerFlags?.[this.plugin.timerKey?.(session)]?.headingTimer);
  return prepareDailyPlan({...options,keepHeadingOpen});
 }
 editResourceSequence(blockId,id,{note,complete=false,automatic=false,adapt=false,reason,expected}){
  return this.queue(async()=>{
   const p=this.plugin,b=this.bindings[blockId];
   if(!b||expected!==undefined&&b.source!==expected||p.breakOverlay?.visible||this.indexing)throw Error('Associazione non disponibile: aggiorna la daily.');
   const context=await this.context(b.path);
   if(context?.block.source!==b.source)throw Error('La daily è cambiata.');
   const records=dayRecords(p,blockId),row=records.find(r=>r.sessionId===id);
   const live=p.state.sessions.find(s=>s.id===id);
   if(!row?.canonical||!row.planned||row.locked||row.conflict||!adapt&&(row.continuous||row.members?.length)||
      live?.finished||
      records.filter(r=>r.sourceRow===row.sourceRow).length!==1)throw Error('Sessione non disponibile per la sequenza.');
   if(adapt&&(row.cycleAttributions!==undefined||row.actualWorkSeconds!==undefined))
    throw Error('Adeguamento legacy sospeso: il consuntivo persistito non è rappresentabile senza ricalcolare la semantica dei crediti.');
   if(row.cycleAttributions!==undefined||row.actualWorkSeconds!==undefined)throw Error('Sessione non disponibile per la sequenza.');
   if(!row.resourceSequence&&!adapt&&!editable(row,live))throw Error('Adegua la sessione prima di avviarla.');
   if(live?.resourceSequence&&p.active()?.id===id)p.recordResource(live,Date.now(),Boolean(p.eink&&p.einkHidden),false);
   const sequence=live?.resourceSequence??row.resourceSequence;
   if(!sequence&&!adapt&&row.linkedNotes?.length>1)throw Error('Scegli esplicitamente la prima risorsa per adeguare la sessione.');
   p.resourceEditing=id;
   try{
    const active=sequence&&activeResource(sequence);
    const model=automatic&&active?p.taskSync?.resourceTasks(active,b.path,row.date,true):null;
    const next=complete?completeResource(sequence,{manual:!automatic,model,area:row.area}):
      sequence?addResource(sequence,note):adapt&&live?.actualSeconds>0?importLegacyResource(row,live,note,Date.now(),{reason}):createResourceSequence(note);
    if(live?.resourceClock)next.clock={...live.resourceClock,task:null,visited:[]};
    const lines=b.source.split(/\r?\n/);
    const original=lines[row.sourceRow];
    const planning=readResourceSequenceRow(original)?.planning??(adapt?bareSessionRow(original):original);
    const base=planning.replace(/\s+\[\[[^\[\]\n]+\]\]/g,'').replace(/\s+<!-- tempvs-allocation:[\w-]+ -->\s*$/,'');
    lines[row.sourceRow]=resourceSequenceRow(base+' <!-- tempvs-allocation:slot-'+id+' -->',next);
    if(!blockIdentity(b.source))lines.push('<!-- tempvs-block:'+blockId+' -->');
    const source=lines.join('\n');
    if(sequence)createResourceTransition({id:uid(),identity:resourceSessionIdentity(blockId,id),
      beforeSource:b.source,afterSource:source,beforeState:sequence,afterState:next});
    const edit={kind:'resource',id,before:replayKey(row),next,adapt};
    const plan=this.preparePlan({source,date:b.date,blockId,state:p.state,previousSource:b.source,
      protectedBlockIds:this.protectedBlocks(blockId),protectRegisterReplay:true,preserveRegisterHistory:true,registerEdit:edit});
    await this.commitResource({...context,...plan,originalSource:b.source,preserveSource:true});
   }finally{p.resourceEditing=null;}
  });
 }
 completeSessions(completed){
  return this.queue(async()=>{
   if(this.indexing||this.destroyed)return;
   for(const [id,binding] of Object.entries(this.bindings)){
    const records=this.plugin.state.history.filter(r=>r.registerBlock===id),selected=new Map([...completed].filter(([key])=>records.some(r=>r.sessionId===key&&r.planned)));
    if(!selected.size)continue;
    const context=await this.context(binding.path);
    if(context?.block.source!==binding.source){
     // The text wins, not a queued completion against obsolete text.
     if(DAILY_AUTHORITY){this.schedule(binding.path);continue;}
     throw Error('La daily è cambiata; sincronizza prima di registrare.');
    }
    const now=new Date();
    if(DAILY_AUTHORITY&&[...selected].every(([key,seconds])=>{
     const r=records.find(r=>r.sessionId===key),s=this.plugin.state.sessions.find(s=>s.id===key);
     return r?.canonical&&!r.resourceSequence&&s&&!s.headingTimer&&seconds===Math.round(r.minutes*60)&&+sessionBounds(s).end<=+now&&!r.continuous&&r.actualWorkSeconds===undefined&&r.cycleAttributions===undefined;
    })){
     const plan=this.preparePlan({source:binding.source,date:binding.date,blockId:id,state:this.plugin.state,previousSource:binding.source,protectedBlockIds:this.protectedBlocks(id),sourceAuthority:true,now});
     await this.commit({...context,...plan,originalSource:binding.source,keepSource:true,preserveSource:true});
     continue;
    }
    const source=expandCompletedRows(binding,records,this.plugin.state.sessions,selected,{dailyAuthority:DAILY_AUTHORITY});
    const plan=this.preparePlan({source,date:binding.date,blockId:id,state:this.plugin.state,previousSource:binding.source,protectedBlockIds:this.protectedBlocks(id),protectRegisterReplay:true,registerCompletions:[...selected],now});
    if(plan.records.length!==records.length)throw Error('Numero di sessioni cambiato durante la registrazione.');
    const prepared={...context,...plan,originalSource:binding.source,preserveSource:true};
    if(records.some(r=>r.resourceSequence&&selected.has(r.sessionId)))await this.commitResource(prepared);
    else await this.commit(prepared);
   }
  });
 }
 // Every automatic missing-file/block path uses the same pre-mutation guard.
 removeMissingBinding(id){
  const state=this.plugin.state;
  const removal={blockId:id,sessions:[],records:[],removeIds:state.sessions.filter(s=>s.noteBlockId===id).map(s=>s.id)};
  if(!DAILY_AUTHORITY)assertRegisterReplaySafe(state,removal);
  applyRegister(state,removal);
  delete this.bindings[id];
 }
 async commitResource(prepared){
  const p=this.plugin;
  if(p.resourceJournal)throw Error('Transizione risorse pendente: riapri TEMPVS per il recupero.');
  const journal={version:1,id:uid(),path:prepared.file.path,blockId:prepared.blockId,
    before:prepared.originalSource,after:plain(prepared.source),lineStart:prepared.block.lineStart};
  p.resourceJournal=journal;
  await p.persist();
  const saved=await p.loadData();
  if(JSON.stringify(saved?.resourceJournal)!==JSON.stringify(journal))throw Error('Scrittura journal non verificata.');
  try{await this.commit(prepared);}
  catch(error){
   // A rejected legacy edit can leave the original timer running. Discard
   // only an unapplied intent, never a partial write or a concurrent change.
   if(prepared.registerEdit?.adapt){
    const current=await this.context(journal.path);
    if(current?.block.source===journal.before&&this.bindings[journal.blockId]?.source===journal.before&&
       await p.app.vault.read(current.file)===current.markdown)await this.clearResourceJournal(journal);
   }
   throw error;
  }
  await this.closeResourceJournal(journal);
 }
 async closeResourceJournal(journal){
  const p=this.plugin,current=await this.context(journal.path);
  if(current?.block.source!==journal.after||this.bindings[journal.blockId]?.source!==journal.after)
   throw Error('Rilettura del registro risorse non corrispondente.');
  await this.clearResourceJournal(journal);
 }
 async clearResourceJournal(journal){
  const p=this.plugin;
  p.resourceJournal=null;
  try{
   await p.persist({duringIndex:true});
   if((await p.loadData())?.resourceJournal)throw Error('Chiusura journal non verificata.');
  }catch(error){p.resourceJournal=journal;throw error;}
 }
 async replayResourceJournal(journal){
  if(journal.version!==1||!journal.id||!journal.blockId||
     typeof journal.before!=='string'||typeof journal.after!=='string'||blockIdentity(journal.after)!==journal.blockId)
   throw Error('Journal risorse non valido.');
  const context=await this.context(journal.path);
  if(!context||![journal.before,journal.after].includes(context.block.source))
   throw Error('Daily modificata dopo l’interruzione: il journal risorse resta pendente.');
  // Check that the exact target can be replayed before the guarded write.
  const p=this.plugin,options={state:p.state,date:context.date,blockId:journal.blockId,sourceAuthority:true};
  const target=this.preparePlan({...options,source:journal.after});
  const pending=target.sessions.filter(s=>s.resourceSequence?.legacyResolution);
  if(pending.length){
   // Older builds kept measuring the legacy timer after a failed write. A
   // choice made at the snapshot cannot authorize attribution of later work.
   const original=this.preparePlan({...options,source:journal.before});
   for(const next of pending){
    const previous=original.sessions.find(s=>!s.resourceSequence&&s.timerStartedAt===next.timerStartedAt&&
     s.timerEndsAt===next.timerEndsAt&&s.area===next.area);
    if(!previous)continue;
    const flags=p.timerFlags[p.timerKey(previous)];
    if(!flags)continue;
    const sequence=next.resourceSequence;
    const measured=sequence.observations.reduce((sum,o)=>sum+o.ms,0);
    if(Math.round(flags.actualSeconds*1000)===measured&&!flags.paused&&!flags.finished)continue;
    if(context.block.source!==journal.before||flags.finished||flags.until<=Date.now())
     throw Error('Conflitto con le osservazioni legacy: recupero sospeso, journal conservato.');
    // Keep the original text and restore its exact timer flags before clearing
    // the superseded intent. The user must confirm the new total explicitly.
    return {key:p.timerKey(previous),flags};
   }
  }
  if(context.block.source===journal.before)await this.writeSource(context.file,journal.blockId,journal.before,journal.after,journal.lineStart);
 }
 async initialize(){
  this.indexing=true;
  const journal=this.plugin.resourceJournal;
  let cancelled;
  if(journal){
   try{cancelled=await this.replayResourceJournal(journal);}
   catch(error){this.indexing=false;this.recoveryBlocked=true;throw error;}
   this.recoveryBlocked=false;
  }
  this.unreadDays=new Set();
  const files=this.plugin.app.vault.getMarkdownFiles();
  for(const [id,binding] of Object.entries(this.bindings))if(!files.some(file=>file.path===binding.path)){
   try{this.removeMissingBinding(id);}
   catch(error){this.errors.set(binding.path,error.message);this.unreadDays.add(binding.path);}
  }
  for(const file of files){
   if(this.destroyed)return;
   let markdown;
   try{markdown=await this.readMarkdown(file);}catch(error){this.errors.set(file.path,error.message);if(this.panelDay(file))this.unreadDays.add(file.path);continue;}
   
   this.plugin.taskSync?.index(file.path,markdown);
   if(!/tempvs|tempus/i.test(markdown)&&!this.bindingId(file.path))continue;
   if(findDailyBlocks(markdown).some(block=>isAutomaticLedger(block.source)))this.ledgerVersions.set(file.path,null);
   try{await this.syncFile(file.path,{force:true});}catch(error){this.errors.set(file.path,error.message);if(this.panelDay(file)&&!this.bindingId(file.path))this.unreadDays.add(file.path);}
  }
  this.indexing=false;
  if(cancelled){
   const current=await this.context(journal.path);
   const live=this.plugin.state.sessions.find(s=>this.plugin.timerKey(s)===cancelled.key);
   if(current?.block.source!==journal.before||!live||live.actualSeconds!==cancelled.flags.actualSeconds||
      Boolean(live.paused)!==Boolean(cancelled.flags.paused))
    throw Error('Ripristino delle osservazioni legacy non verificato: journal conservato.');
   await this.clearResourceJournal(journal);
   new Notice('TEMPVS: osservazioni legacy aggiornate. Ripeti la scelta della risorsa.');
  }else if(journal)await this.closeResourceJournal(journal);
  await this.plugin.persist?.();
  await this.syncLedgers();
  this.plugin.refresh?.(true);
 }
 async reconcilePlans(){
  const vault=this.plugin.app.vault;
  const files=vault?.getMarkdownFiles?.()||Object.values(this.bindings).map(b=>vault?.getAbstractFileByPath(b.path)).filter(Boolean);
  for(const file of files){
   if(this.destroyed)return;
   try{const context=await this.context(file.path);if(context&&!context.kind)await this.syncFile(file.path,{force:true});}
   catch(error){this.errors.set(file.path,error.message);}
  }
  this.plugin.refresh?.(true);this.refresh();
 }
 protectedBlocks(id){return Object.entries(this.bindings).filter(([other,b])=>other!==id&&this.plugin.app.vault.getAbstractFileByPath(b.path)).map(([other])=>other);}
 panelDay(file=this.plugin.app.workspace.getActiveFile?.()){
  if(file?.extension!=='md')return null;
  const bound=this.bindings[this.bindingId(file.path)];
  if(bound)return bound.date;
  const options=this.plugin.app.internalPlugins?.getPluginById('daily-notes')?.instance?.options;
  if(options){
   const folder=(options.folder||'').replace(/^\/+|\/+$/g,'');
   const prefix=folder?folder+'/':'';
   if(!file.path.startsWith(prefix))return null;
   const name=file.path.slice(prefix.length,-3),format=options.format||'YYYY-MM-DD';
   if(format==='YYYY-MM-DD')return validDay(name)?name:null;
   const parsed=moment?.(name,format,true);
   return parsed?.isValid()?parsed.format('YYYY-MM-DD'):null;
  }
  try{
   return resolveDailyDate('',file,{
    moment:moment||globalThis.moment,
    format:this.plugin.app.internalPlugins?.getPluginById('daily-notes')?.instance?.options?.format||'YYYY-MM-DD',
    frontmatter:undefined
   });
  }catch{return null;}
 }
 selectDay(path,date){
  if(this.plugin.app.workspace.getActiveFile?.()?.path!==path)return;
  for(const {view} of this.plugin.app.workspace.getLeavesOfType?.('tempvs-timer')||[]){
   if(view?.dailyContext===path+':'+date)continue;
   if(view?.selectDay){view.dailyContext=path+':'+date;view.selectDay(date);}
  }
 }
 bindingId(path){return Object.keys(this.bindings).find(id=>this.bindings[id].path===path);}
 async readMarkdown(file){
  for(const leaf of this.plugin.app.workspace.getLeavesOfType?.('markdown')||[]){
   const view=leaf.view;
   if(view?.file?.path===file.path&&view.editor&&view.getMode?.()!=='preview')return view.editor.getValue();
  }
  return this.plugin.app.vault.read(file);
 }
 async context(path,renderSource,lineStart){
  const file=this.plugin.app.vault.getAbstractFileByPath(path);
  if(!file||file.extension!=='md')throw Error('La nota Markdown non è più disponibile.');
  const markdown=await this.readMarkdown(file),blocks=findDailyBlocks(markdown);
  this.plugin.taskSync?.index(file.path,markdown);
  if(!this.indexing&&!this.applying&&(this.routineSources?.has(path)||markdown.includes('tempvs-routine')&&
     this.plugin.state.history.some(r=>r.nativeRoutine&&r.planned))){
   try{await this.plugin.routines.review(path);}
   catch(error){new Notice('TEMPVS: '+error.message);}
  }
  if(findDailyBlocks(markdown,true).length!==blocks.length || !blocks.length && this.bindingId(path) && /^ {0,3}(?:`{1,2}|~{1,2})(?:tempvs|tempus)\s*$/im.test(markdown))
   throw Error('Chiudi il blocco TEMPVS. La giornata valida resta in uso.');
  const ledgers=blocks.filter(b=>isLedger(b.source));
  const ledger=ledgers.find(b=>b.lineStart===lineStart)||ledgers.find(b=>b.source===renderSource)||ledgers[0];
  if(ledger&&(ledgers.length===blocks.length||isLedger(renderSource)))return {file,block:ledger,markdown,kind:'ledger'};
  const plans=blocks.filter(b=>!isLedger(b.source));
  if(!plans.length){
   const value=this.plugin.app.metadataCache?.getFileCache(file)?.frontmatter?.tempvs;
   if(typeof value==='string'&&/^@?\d+(?:[.,]\d+)?[hm]$/i.test(value.trim()))return {file,kind:'estimate',block:{source:'@'+value.trim().replace(/^@/,'')}};
   return null;
  }
  if(plans.length!==1)throw Error('Usa un solo blocco TEMPVS per nota giornaliera.');
  const block=plans[0];
  if(!block.source.trim()&&this.plugin.estimates?.find(file.path))return {file,block,markdown,kind:"estimate-empty"};
  if(!block.parts&&!isCanonicalDaily(block.source)&&isEstimateSource(block.source.split(/\r?\n/).filter(line=>!flexibleAllocation(line)).join('\n')))return {file,block,markdown,kind:"estimate"};
  const date=this.panelDay(file);
  if(date&&explicitDay(block.source)&&explicitDay(block.source)!==date)throw Error('La data del blocco deve coincidere con la giornata.');
  if(!date)throw Error('Le sessioni vanno nella nota quotidiana. In questa nota usa una stima o un totale T:.');
  return {file,block,date,markdown};
 }
 async locate(child){
  const context=await this.context(child.ctx.sourcePath,child.source,child.ctx.getSectionInfo?.(child.containerEl)?.lineStart);
  if(!context)throw Error('Blocco TEMPVS non trovato.');
  return context;
 }
 toggleActivity(path,completed){
  return this.queue(async()=>{
   const context=await this.context(path);
   if(context?.kind!=='estimate'||!isActivitySource(context.block.source))throw Error('Il blocco attività TEMPVS è cambiato.');
   const {file,block}=context,source=markActivity(block.source,completed);
   const changed=source!==block.source;
   if(changed)await this.writeSource(file,undefined,block.source,source,block.lineStart);
   try{await this.syncEstimate({...context,block:{...block,source}},path);}
   catch(error){
    if(changed)await this.writeSource(file,undefined,source,block.source,block.lineStart);
    throw error;
   }
   this.errors.delete(path);this.refresh(path);
  });
 }
 async syncEstimate(context,path){
  this.applying=true;
  const previous=this.plugin.estimates?.find(path);
  try{if(context?.kind==='estimate')await this.plugin.estimates?.sync(context);else await this.plugin.estimates?.archive(path);}
  finally{this.applying=false;}
  if(context?.kind==='estimate'||previous&&!previous.archived)this.refresh();
 }
 syncFile(path,{force=false,candidateGrammar=PILOT_PROFILE}={}){return this.queue(async()=>{
  if(this.detached.has(path))return;
  const context=await this.context(path);
  const file=context?.file||this.plugin.app.vault.getAbstractFileByPath(path);
  const date=context?.date||this.panelDay(file);
  if(date&&file){
   const target=this.dailyLocation(date).file;
   if(context?.date||!target||target.path===file.path)await this.loadAllocations(date,file);
  }
  if(!context){
   const hadPartial=this.partialDays.delete(path);
   const id=this.bindingId(path);
   if(id){
    this.applying=true;
    try{await this.plugin.change(()=>{
     this.removeMissingBinding(id);
    });}catch(error){
     (this.unreadDays??=new Set()).add(path);this.errors.set(path,error.message);throw error;
    }finally{this.applying=false;}
   }
   const wasUnread=this.unreadDays?.delete(path);
   this.errors.delete(path);
   await this.syncEstimate(null,path);if(id||hadPartial||wasUnread)await this.syncLedgers();else if(!this.indexing)await this.syncLedgers(path);
   // Ordinary resource notes have no TEMPVS block. Their task index was
   // updated by context(), so notify Timer views before returning.
   if(!this.indexing)this.plugin.refresh?.(true);
   return;
  }
  if(context.kind==='ledger'){
   await this.syncEstimate(null,path);
   if(this.indexing&&isAutomaticLedger(context.block.source))this.ledgerVersions.set(path,null);
   this.errors.delete(path);await this.syncLedgers(path);this.refresh(path);return;
  }
  if(context.kind==="estimate-empty"){await this.syncEstimate(null,path);this.errors.delete(path);this.refresh(path);return;}
  if(context.kind==="estimate"){await this.syncEstimate(context,path);if(!this.indexing)await this.syncLedgers(path);this.errors.delete(path);this.refresh(path);return;}
  await this.syncEstimate(null,path);
  const blockId=this.bindingId(path)||blockIdentity(context.block.source)||uid();
  this.validateBinding(blockId,path,context.date);
  const authoritativeSource=DAILY_AUTHORITY?await expandRoutines(this,withoutShadowMarkers(context.block.source),path):context.block.source;
  const binding=this.bindings[blockId];
  if(!force&&!candidateGrammar&&!this.unreadDays?.has(path)&&binding?.agendaVersion===2&&binding.ratioVersion===1&&binding.defaultWorkMinutes===this.plugin.state.defaults.workMinutes&&binding.source===context.block.source){this.errors.delete(path);this.selectDay(path,context.date);this.refresh(path);return;}
  let plan;
  try{
   plan=this.preparePlan({source:authoritativeSource,date:context.date,blockId,previousSource:binding?.source,protectedBlockIds:this.protectedBlocks(blockId),protectRegisterReplay:true,candidateGrammar,sourceAuthority:DAILY_AUTHORITY,state:this.plugin.state});
  }catch(error){
   if(!binding){
    if(candidateGrammar)this.partialDays.delete(path);
    else this.partialDays.set(path,readableCreditSlots(context.block.source,this.plugin.config.areas,this.plugin.state.defaults));
    this.unreadDays?.add(path);
    await this.syncLedgers();
   }
   throw error;
  }
  const headingWarnings=[];
  // Historical writer remains available to replay its own fixture contract.
  // Production resource routines acquire their occurrences at actual start.
  const resolved=DAILY_AUTHORITY?plan.source:await materializeHeadings(this,plan,context,message=>headingWarnings.push(message));
  if(resolved!==plan.source)plan=this.preparePlan({source:resolved,date:context.date,blockId,previousSource:binding?.source,protectedBlockIds:this.protectedBlocks(blockId),protectRegisterReplay:true,candidateGrammar,sourceAuthority:DAILY_AUTHORITY,state:this.plugin.state});
  await this.commit({...context,...plan,originalSource:context.block.source,keepSource:resolved===context.block.source,preserveSource:true});
  if(headingWarnings.length)new Notice('TEMPVS: '+headingWarnings.join('\n'));
  this.errors.delete(path);
  if(this.unreadDays?.delete(path))await this.syncLedgers();
  this.selectDay(path,context.date);
  this.plugin.refresh?.(true);this.refresh(path);
 });}
 validateBinding(id,path,date){
  const bound=this.bindings[id];
  if(bound&&(bound.path!==path||bound.date!==date))throw Error('Questo blocco TEMPVS è già collegato a un’altra nota o data. Non copiare i commenti identificativi.');
  if(Object.entries(this.bindings).some(([other,b])=>other!==id&&b.date===date))throw Error('Esiste già un blocco collegato a questa giornata. Usa il blocco originale.');
 }
 async preview(child,edited){
  const context=await this.locate(child),id=this.bindingId(context.file.path)||blockIdentity(context.block.source)||uid();
  this.validateBinding(id,context.file.path,context.date);
  if(edited!==undefined&&context.block.source!==child.source)throw Error('La nota è cambiata mentre modificavi le righe. Riapri il blocco prima di riprovare.');
  const input=edited===undefined?context.block.source:restoreRowIds(context.block.source,edited);
  const source=DAILY_AUTHORITY?await expandRoutines(this,withoutShadowMarkers(input),context.file.path):input;
  const date=explicitDay(source)||context.date;
  if(date!==context.date)throw Error('Per cambiare giorno usa una daily note diversa.');
  const plan=this.preparePlan({source,date,blockId:id,previousSource:this.bindings[id]?.source,protectedBlockIds:this.protectedBlocks(id),protectRegisterReplay:true,sourceAuthority:DAILY_AUTHORITY,state:this.plugin.state});
  return {...context,...plan,originalSource:context.block.source,preserveSource:true};
 }
 async writeSource(file,id,original,replacement,lineStart){
  if(this.destroyed)throw Error('TEMPVS non è attivo.');
  await this.plugin.app.vault.process(file,current=>{
   for(const leaf of this.plugin.app.workspace.getLeavesOfType?.('markdown')||[]){
    if(leaf.view?.file?.path===file.path&&leaf.view.editor&&leaf.view.editor.getValue()!==current)throw Error('Modifica in corso: attendo il salvataggio della nota.');
   }
   const blocks=findDailyBlocks(current);
   let matches=id?blocks.filter(b=>blockIdentity(b.source)===id):[];
   if(!matches.length)matches=blocks.filter(b=>b.source===original&&(lineStart===undefined||b.lineStart===lineStart));
   if(matches.length!==1||matches[0].source!==original)throw Error('La nota è cambiata durante la preview. Prepara nuovamente le modifiche.');
   return replaceDailyBlock(current,matches[0],replacement);
  });
 }
 async commit(prepared){
  if(archivePlanningKey(this.plugin.state)!==prepared.planningKey)throw Error('Le sessioni sono cambiate durante la preview. Prepara nuovamente le modifiche.');
  this.validateBinding(prepared.blockId,prepared.file.path,prepared.date);
  const newIds=newDailyPlanIds(prepared, this.plugin.state);
  const fresh=this.preparePlan({source:prepared.source,date:prepared.date,blockId:prepared.blockId,previousSource:prepared.previousSource,protectedBlockIds:prepared.protectedBlockIds,protectRegisterReplay:prepared.protectRegisterReplay,preserveRegisterHistory:prepared.preserveRegisterHistory,registerCompletions:prepared.registerCompletions,registerEdit:prepared.registerEdit,registerCorrectionIds:prepared.registerCorrectionIds,candidateGrammar:prepared.candidateGrammar,dailyAuthority:prepared.dailyAuthority,sourceAuthority:prepared.sourceAuthority,now:prepared.authorityNow,state:this.plugin.state,id:()=>newIds.shift()||uid()});
  const body=prepared.keepSource||prepared.preserveSource||fresh.records?plain(prepared.source):serializeDailyPlan(fresh.sessions,prepared.date,prepared.source);
  const canonical=explicitDay(prepared.originalSource)&&!explicitDay(body)?'date: '+prepared.date+'\n'+body:body;
  const previousBinding=this.bindings[prepared.blockId];
  this.applying=true;
  const writesNote=!prepared.keepSource||canonical!==prepared.originalSource;
  try{
   if(writesNote)await this.writeSource(prepared.file,prepared.blockId,prepared.originalSource,canonical,prepared.block.lineStart);
   else {
    const current=await this.context(prepared.file.path);
    if(!current||current.block.source!==prepared.originalSource||current.date!==prepared.date)throw Error('La nota è cambiata durante la sincronizzazione.');
   }
   try{
    if(archivePlanningKey(this.plugin.state)!==fresh.planningKey)throw Error('Le sessioni sono cambiate durante il salvataggio. Prepara nuovamente le modifiche.');
    await this.plugin.change(()=>{
     const available=newDailyPlanIds(fresh, this.plugin.state);
     const checked=this.preparePlan({source:prepared.source,date:prepared.date,blockId:prepared.blockId,previousSource:prepared.previousSource,protectedBlockIds:prepared.protectedBlockIds,protectRegisterReplay:prepared.protectRegisterReplay,preserveRegisterHistory:prepared.preserveRegisterHistory,registerCompletions:prepared.registerCompletions,registerEdit:prepared.registerEdit,registerCorrectionIds:prepared.registerCorrectionIds,candidateGrammar:prepared.candidateGrammar,dailyAuthority:prepared.dailyAuthority,sourceAuthority:prepared.sourceAuthority,now:prepared.authorityNow,state:this.plugin.state,id:()=>available.shift()||uid()});
     const existing=new Set(this.plugin.state.sessions.map(s=>s.id));
     const original=prepared.split&&this.plugin.state.sessions.find(s=>s.id===prepared.split.id);
     applyDailyPlan(this.plugin.state,checked);
     this.plugin.restoreTimerFlags?.(this.plugin.state.sessions,existing);
     if(prepared.split){
      const partIds=prepared.split.partIds;
      const parts=partIds?partIds.map(id=>this.plugin.state.sessions.find(s=>s.id===id)):
       checked.records.filter(r=>r.sourceRow===prepared.split.row||r.sourceRow===prepared.split.row+1).map(r=>this.plugin.state.sessions.find(s=>s.id===r.sessionId));
      if(!original||parts.length!==(partIds?.length??2)||parts.some(s=>!s))throw Error('La fascia da dividere è cambiata.');
      preserveSplitTimerParts(original,parts);
     }
     this.plugin.state=normalizeArchive(this.plugin.state);
     this.bindings[prepared.blockId]={path:prepared.file.path,date:prepared.date,source:canonical,ratioVersion:1,agendaVersion:2,defaultWorkMinutes:this.plugin.state.defaults.workMinutes,hiddenSessionIds:checked.retainedIds,budgets:fresh.budgets,warnings:fresh.warnings,unusedMinutes:fresh.unusedMinutes};
    });
   }catch(error){
    if(previousBinding)this.bindings[prepared.blockId]=previousBinding;else delete this.bindings[prepared.blockId];
    try{if(writesNote)await this.writeSource(prepared.file,prepared.blockId,canonical,prepared.originalSource);}
    catch{throw Error('Salvataggio sessioni fallito e nota modificata nel frattempo. Le righe restano nella nota: verifica e riprepara la preview. '+error.message);}
    throw error;
   }
  }finally{this.applying=false;this.refresh(prepared.file.path);}
  
  this.partialDays.delete(prepared.file.path);
  await this.syncLedgers();
  return canonical;
 }
 apply(prepared){return this.queue(()=>this.commit(prepared));}
 splitSession(sessionId,clock,expectedSource){return this.queue(async()=>{
  const session=this.plugin.state.sessions.find(s=>s.id===sessionId);
  if(session?.nativeRoutine)throw Error('La routine richiede una fascia unica.');
  if(session?.resourceSequence)throw Error('La sessione sequenziale ha una sola fascia.');
  const id=session?.noteBlockId,binding=this.bindings[id];
  if(!binding||binding.source!==expectedSource)throw Error('La giornata è cambiata. Riapri la fascia.');
  const ctx=await this.context(binding.path);
  if(ctx?.block.source!==binding.source)throw Error('La nota è cambiata. Riapri la fascia.');
  const records=this.plugin.state.history.filter(h=>h.registerBlock===id);
  const row=records.find(h=>h.sessionId===sessionId)?.sourceRow;
  const lines=binding.source.split(/\r?\n/);
  const siblings=records.filter(h=>h.sourceRow===row);
  const interval=Number.isInteger(row)&&dailyInterval(lines[row]);
  const canonical=isCanonicalDaily(binding.source);
  if(!Number.isInteger(row)||siblings.length>1&&!interval&&!canonical)throw Error('Scegli una fascia su una riga individuale.');
  const scope=lines.slice(0,row).reverse().map(line=>matchBudgetHeading(line,this.plugin.state.defaults.simple.areas)).find(Boolean);
  const {rows,cut}=splitRows(session,binding.date,clock,scope?.name.toLowerCase()===session.area.toLowerCase(),Boolean(scope?.plain||scope?.duration||interval?.count));
  if(canonical){
   const {start,end}=sessionBounds(session),lengths=[(+cut-+start)/1000,(+end-+cut)/1000];
   const original=siblings.find(h=>h.sessionId===sessionId);
   if(original?.cycleAttributions!==undefined)throw Error('Una sessione con consuntivi di ciclo non può essere divisa manualmente.');
   const parts=session.members?distributeParts(session,lengths):null;
   const byId=new Map(this.plugin.state.sessions.map(s=>[s.id,s]));
   const replacement=siblings.flatMap(h=>h.sessionId!==sessionId?[canonicalSessionLine(h,byId.get(h.sessionId),binding.date)]:
    [start,cut].map((from,i)=>canonicalSessionLine({...original,sessionId:i?uid():sessionId,minutes:lengths[i]/60,
     linkedNotes:i&&!parts?[]:original.linkedNotes,...(parts?{members:parts[i]}:{})},session,binding.date,from)));
   const at=siblings.findIndex(h=>h.sessionId===sessionId);
   lines.splice(row,1,...replacement);
   const source=lines.join('\n');
   const plan=this.preparePlan({source,date:binding.date,blockId:id,state:this.plugin.state,previousSource:binding.source,protectedBlockIds:this.protectedBlocks(id),deferRegisterProtection:true});
   const partIds=plan.records.filter(r=>r.sourceRow===row+at||r.sourceRow===row+at+1).map(r=>r.sessionId);
   const registerEdit={kind:'split',id:sessionId,parts:partIds,before:replayKey(siblings.find(h=>h.sessionId===sessionId))};
   await this.commit({...ctx,...plan,protectRegisterReplay:true,preserveRegisterHistory:true,registerEdit,originalSource:binding.source,preserveSource:true,split:{id:sessionId,partIds}});
   return;
  }
  if(session.cycleAttributions!==undefined)throw Error('Una sessione con consuntivi di ciclo non può essere divisa manualmente.');
  if(session.members){
   const {start,end}=sessionBounds(session);
   const lengths=[(+cut-+start)/1000,(+end-+cut)/1000],parts=distributeParts(session,lengths);
   for(const [i,from] of [start,cut].entries()){
    const record={...siblings.find(h=>h.sessionId===sessionId),sessionId:i?uid():sessionId,minutes:lengths[i]/60,members:parts[i]};
    rows[i]=sessionLine(record,{...session,timerStartedAt:from.toISOString(),cycleMinutes:Math.min(lengths[i]/60,session.cycleMinutes||lengths[i]/60)},binding.date);
   }
  }
  const at=siblings.findIndex(h=>h.sessionId===sessionId);
  const explicit=(line,key)=>line.replace(/\s*<!-- tempvs-allocation:[\w-]+ -->\s*$/,'')+' <!-- tempvs-allocation:slot-'+key+' -->';
   const replacement=siblings.flatMap((h,i)=>i===at?rows.map((line,j)=>/<!-- tempvs-allocation:slot-[\w-]+ -->\s*$/.test(line)?line:explicit(line,j?uid():sessionId)):[explicit(intervalRow(h.start,h.end,true,h.date!==binding.date,h.linkedNotes),h.sessionId)]);
  lines.splice(row,1,...replacement);
  const source=lines.join('\n');
  const plan=this.preparePlan({source,date:binding.date,blockId:id,state:this.plugin.state,previousSource:binding.source,protectedBlockIds:this.protectedBlocks(id),deferRegisterProtection:true});
  const partIds=plan.records.filter(r=>r.sourceRow===row+at||r.sourceRow===row+at+1).map(r=>r.sessionId);
  const registerEdit={kind:'split',id:sessionId,parts:partIds,before:replayKey(siblings.find(h=>h.sessionId===sessionId))};
  await this.commit({...ctx,...plan,protectRegisterReplay:true,preserveRegisterHistory:true,registerEdit,originalSource:binding.source,preserveSource:true,split:{id:sessionId,partIds}});
 });}
 async syncMemberEstimate(task){
  const key=task.path+'#^'+task.id,byId=new Map(this.plugin.state.sessions.map(s=>[s.id,s]));
  const updates=new Map();
  for(const row of this.plugin.state.history){
   const m=membersOf(row).find(m=>m.path===key);
   if(!m||!editable(row,byId.get(row.sessionId))||(!row.members&&task.seconds==null&&!task.noBreak))continue;
   if(task.area&&task.area.toLowerCase()!==row.area.toLowerCase())throw Error('Conflitto di area nella sessione condivisa.');
   const label='⌚ '+task.title.replace(/[\[\]|\r\n]/g,' ').trim();
   const seconds=m.portion?m.seconds:row.continuous?taskWorkSeconds(task):task.seconds;
   if(m.seconds===seconds&&m.label===label&&Boolean(m.noBreak)===Boolean(task.noBreak))continue;
   const list=updates.get(row.registerBlock)||[];
   list.push({row,label});updates.set(row.registerBlock,list);
  }
  for(const [id,list] of updates)await memberEdit(this,id,this.bindings[id]?.source,update=>{
   for(const {row,label} of list)update(row.sessionId,draft=>{
    const m=draft.members.find(m=>m.path===key);
    if(m){if(!m.portion)m.seconds=draft.continuous&&!(draft.members.length===1&&!task.noBreak)?taskWorkSeconds(task):task.seconds;m.noBreak=task.noBreak===true;m.label=label;}
   });
  });
 }
 moveTimes(changes){return this.queue(async()=>{
  const first=this.plugin.state.sessions.find(s=>s.id===changes.keys().next().value);
  const id=first?.noteBlockId,b=this.bindings[id];
  if(!b)throw Error('La sessione non è più nella daily.');
  const ctx=await this.context(b.path);
  if(ctx?.block.source!==b.source)throw Error('La daily è cambiata.');
  const sessions=this.plugin.state.sessions.filter(s=>s.noteBlockId===id&&!s.dailyRetired&&!s.manualSuperseded);
  const legacy=!isRegister(b.source,this.plugin.config.areas);
  const records=legacy?legacyRecords(b,this.plugin.config.areas,sessions):this.plugin.state.history.filter(r=>r.registerBlock===id);
  const source=rewriteTimes(b,records,sessions,changes);
  const plan=this.preparePlan({source,date:b.date,blockId:id,state:this.plugin.state,previousSource:b.source,protectedBlockIds:this.protectedBlocks(id),protectRegisterReplay:true,preserveRegisterHistory:true});
  if(plan.sessions.length!==sessions.length||!legacy&&plan.records?.length!==records.length)throw Error('Il riordino cambierebbe il numero delle sessioni.');
  const byId=new Map(plan.sessions.map(s=>[s.id,s]));
  for(const s of sessions){
   const bounds=sessionBounds(s),expected=changes.get(s.id)??+bounds.start;
   const next=legacy?plan.sessions.find(n=>+sessionBounds(n).start===expected&&n.area===s.area):byId.get(s.id);
   if(!next)throw Error('La sessione ha perso il suo riferimento.');
   const after=sessionBounds(next);
   if(+after.start!==(changes.get(s.id)??+bounds.start)||after.end-after.start!==bounds.end-bounds.start||
      s.area!==next.area||s.workMinutes!==next.workMinutes||s.breakEnabled!==next.breakEnabled||
      s.customBreakMinutes!==next.customBreakMinutes||s.cycleMinutes!==next.cycleMinutes||
      JSON.stringify(s.linkedNotes)!==JSON.stringify(next.linkedNotes))throw Error('Il riordino modificherebbe una durata, una pausa o un collegamento.');
  }
  const before=b.source;
  await this.commit({...ctx,...plan,originalSource:before,preserveSource:true});
  this.lastOrder={id,day:b.date,before,after:source,until:Math.min(...[...changes].flatMap(([key,time])=>[time,+sessionBounds(sessions.find(s=>s.id===key)).start]))};
  this.plugin.refresh?.(true);
 });}
 undoOrder(){return this.queue(async()=>{
  const undo=this.lastOrder,b=undo&&this.bindings[undo.id];
  if(!b||b.source!==undo.after||Date.now()>=undo.until)throw Error('La daily è cambiata o la sessione è iniziata.');
  const ctx=await this.context(b.path);
  if(ctx?.block.source!==b.source)throw Error('La daily è cambiata.');
  const plan=this.preparePlan({source:undo.before,date:b.date,blockId:undo.id,state:this.plugin.state,previousSource:b.source,protectedBlockIds:this.protectedBlocks(undo.id),protectRegisterReplay:true,preserveRegisterHistory:true});
  await this.commit({...ctx,...plan,originalSource:b.source,preserveSource:true});
  this.lastOrder=null;this.plugin.refresh?.(true);
 });}
 async editTimedRows(updates){
  const first=this.plugin.state.sessions.find(s=>s.id===updates.keys().next().value);
  const id=first?.noteBlockId,binding=this.bindings[id];
  if(!binding)throw Error('Sessione assente dalla nota quotidiana.');
  if(!isRegister(binding.source,this.plugin.state.defaults.simple.areas)&&[...updates.values()].every(value=>value!==null))return this.updateSessionNotes(id,updates);
  return this.queue(async()=>{
    const ctx=await this.context(binding.path);
    if(ctx?.block.source!==binding.source)throw Error('La giornata è cambiata. Riapri il pannello.');
    const lines=binding.source.split(/\r?\n/);
    const rows=this.plugin.state.history.filter(h=>h.registerBlock===id);
    if(!isRegister(binding.source,this.plugin.state.defaults.simple.areas)){
      const remaining=this.plugin.state.sessions.filter(s=>s.noteBlockId===id&&!updates.has(s.id)&&!s.dailyRetired&&!s.manualSuperseded);
      const source=serializeDailyPlan(remaining,binding.date,binding.source);
      if(explicitDay(binding.source))lines.splice(0,lines.length,'date: '+binding.date,source);
      else lines.splice(0,lines.length,source);
    }else if(isCanonicalDaily(binding.source)){
      const sessions=this.plugin.state.sessions.filter(s=>s.noteBlockId===id);
      const byId=new Map(sessions.map(s=>[s.id,s]));
      const replacements=new Map();
      for(const [key,links] of updates){
       const row=rows.find(h=>h.sessionId===key);
       if(!row)throw Error('Sessione assente dalla daily.');
       replacements.set(key,links===null?[]:[canonicalSessionLine({...row,linkedNotes:links},byId.get(key),binding.date)]);
      }
      const rewritten=replaceSessionRows(binding,rows,sessions,replacements);
      lines.splice(0,lines.length,...rewritten.split('\n'));
    }else{
      const expanded=new Set();
      for(const [sessionId,links] of updates){
        const row=rows.find(h=>h.sessionId===sessionId);
        if(!Number.isInteger(row?.sourceRow))throw Error('Sessione assente dalla daily.');
        const index=row.sourceRow;
        if(expanded.has(index))continue;
        const siblings=rows.filter(h=>h.sourceRow===index);
        if(siblings.some(h=>!updates.has(h.sessionId))){
          if(!dailyInterval(lines[index]))throw Error('Questa riga raggruppa più sessioni. Modificala nella daily.');
          lines[index]=siblings.flatMap(h=>{
            const notes=updates.has(h.sessionId)?updates.get(h.sessionId):h.linkedNotes;
            return notes===null?[]:[intervalRow(h.start,h.end,true,h.date!==binding.date,notes)];
          }).join('\n');
          expanded.add(index);
          continue;
        }
        if(links===null){lines[index]=null;continue;}
        const wiki=links.map(n=>'[['+n.path+(n.label&&n.label!==n.path?'|'+n.label:'')+']]').join(' ');
        const original=bareSessionRow(lines[index]).replace(/\s+<!-- tempvs-allocation:[\w-]+ -->\s*$/,'');
        if(/\[\[[^\]]+\]\]/.test(original))lines[index]=original.replace(/\[\[[^\]]+\]\](?:\s+\[\[[^\]]+\]\])*/g,()=>wiki);
        else if(/^\s*-/.test(original))lines[index]=original.replace(/^(\s*-\s*)/,(_,prefix)=>prefix+wiki+' ');
        else lines[index]=original+' '+wiki;
        if(row.members)lines[index]=withMembers(lines[index],sessionId,row.members,row.locked,row.continuous,row.pauseMode,row.actualWorkSeconds,row.cycleAttributions,row.resourceOrder);
        else if(binding.source.split(/\r?\n/)[index].includes('<!-- tempvs-allocation:slot-'))lines[index]+=' <!-- tempvs-allocation:slot-'+sessionId+' -->';
      }
    }
    const source=lines.filter(line=>line!==null).join('\n');
    const plan=this.preparePlan({source,date:binding.date,blockId:id,state:this.plugin.state,previousSource:binding.source,protectedBlockIds:this.protectedBlocks(id),protectRegisterReplay:true,preserveRegisterHistory:true,registerCorrectionIds:[...updates.keys()]});
    await this.commit({...ctx,...plan,originalSource:binding.source,preserveSource:true});
  });
 }
 updateSessionNotes(blockId,updates){return this.queue(async()=>{
  const binding=this.bindings[blockId];if(!binding)throw Error('Nota giornaliera non collegata.');
  const context=await this.context(binding.path);
  if(!context||context.block.source!==binding.source)throw Error('La nota giornaliera sta cambiando: attendi la sincronizzazione e riprova.');
  if(isRegister(binding.source,this.plugin.state.defaults.simple.areas))throw Error("Modifica il wikilink nella riga della nota quotidiana.");
  const sessions=daySessions(this.plugin.state,binding.date,blockId).filter(s=>!binding.hiddenSessionIds?.includes(s.id)).map(s=>updates.has(s.id)?{...s,linkedNotes:updates.get(s.id)}:s);
  const body=serializeDailyPlan(sessions,binding.date,binding.source);
  const source=explicitDay(binding.source)?'date: '+binding.date+'\n'+body:body;
  const plan=this.preparePlan({source,date:binding.date,blockId,state:this.plugin.state,previousSource:binding.source,protectedBlockIds:this.protectedBlocks(blockId),protectRegisterReplay:true,preserveRegisterHistory:true});
  for(const session of plan.sessions)if(updates.has(session.id))delete session.noteEstimateId;
  await this.commit({...context,...plan,originalSource:context.block.source,keepSource:true});
 });}
 async includeDay(child){
  const context=await this.locate(child),blockId=this.bindingId(context.file.path)||blockIdentity(context.block.source)||uid();
  this.validateBinding(blockId,context.file.path,context.date);
  const source=serializeDailyPlan(daySessions(this.plugin.state,context.date,blockId),context.date,context.block.source);
  return {...context,...this.preparePlan({source,date:context.date,blockId,protectedBlockIds:this.protectedBlocks(blockId),protectRegisterReplay:true,preserveRegisterHistory:true,state:this.plugin.state}),originalSource:context.block.source};
 }
 detach(path){return this.queue(async()=>{
  this.detached.add(path);clearTimeout(this.timers.get(path));
  const previous=JSON.parse(JSON.stringify(this.bindings));
  const ids=new Set(Object.keys(this.bindings).filter(id=>this.bindings[id].path===path));
  this.applying=true;
  try{await this.plugin.change(()=>{
   for(const id of ids)delete this.bindings[id];
   for(const session of this.plugin.state.sessions)if(ids.has(session.noteBlockId))delete session.noteBlockId;
  });}catch(error){this.plugin.dailyNotes=Object.assign(Object.create(null),previous);throw error;}
  finally{this.applying=false;this.refresh(path);}
 });}
 archiveChanged(){
  if(this.applying||this.destroyed)return Promise.resolve();
  return this.queue(async()=>{
   for(const [blockId,binding] of Object.entries(this.bindings)){
    if(this.detached.has(binding.path))continue;
    try{
     const context=await this.context(binding.path);if(!context)continue;
     // Edits in the note win. Never replace incomplete or unsaved user input.
     if(context.kind==="estimate"||binding.agendaVersion!==2||binding.ratioVersion!==1||context.block.source!==binding.source){this.schedule(binding.path);continue;}
     const sessions=daySessions(this.plugin.state,binding.date,blockId).filter(s=>!binding.hiddenSessionIds?.includes(s.id));
     if(isRegister(binding.source,this.plugin.state.defaults.simple.areas)||sessions.some(s=>s.registerMinutes))continue;
     const body=serializeDailyPlan(sessions,binding.date,binding.source);
     const source=explicitDay(binding.source)?'date: '+binding.date+'\n'+body:body;
     if(source===binding.source)continue;
     const key=archivePlanningKey(this.plugin.state),previousSource=binding.source;
     this.applying=true;
     try{
      await this.writeSource(context.file,blockId,previousSource,source,context.block.lineStart);
      try{
       await this.plugin.change(()=>{
        if(archivePlanningKey(this.plugin.state)!==key)throw Error('Le sessioni sono cambiate durante il salvataggio della nota.');
        for(const session of this.plugin.state.sessions)if(sessions.some(s=>s.id===session.id))session.noteBlockId=blockId;
        this.bindings[blockId]={...binding,source,unusedMinutes:0};
       });
      }catch(error){
       this.bindings[blockId]=binding;
       await this.writeSource(context.file,blockId,source,previousSource,context.block.lineStart);
       throw error;
      }
     }finally{this.applying=false;}
     this.errors.delete(binding.path);
    }catch(error){this.errors.set(binding.path,error.message);}
   }
   await this.syncLedgers();
   this.refresh();
  });
 }

 destroy(){this.destroyed=true;clearTimeout(this.creditRefresh);for(const timer of this.timers.values())clearTimeout(timer);this.timers.clear();for(const child of this.children)child.disposed=true;this.children.clear();}
}
// Read-only projection of an already accepted register. Do not prepare/apply
// a second plan or reuse records for a changed source.
function renderRegisterSummary(el,binding,records,sessions,opened,openLink){
 const byId=new Map(sessions.map(s=>[s.id,s]));
 for(const {areaId:id,area,budgetSeconds,planned,recorded,remaining,count,rows} of registerSummary(binding,records)){
  const details=el.createEl('details',{cls:'tempvs-area-summary',attr:{'data-area-id':id}});
  details.open=opened.has(id);
  const heading=details.createEl('summary');
  heading.createEl('strong',{text:area});
  heading.createSpan({cls:'tempvs-summary-metrics',text:[
   'Budget '+(budgetSeconds==null?'—':readableDuration(budgetSeconds)),
   'Programmato '+readableDuration(planned),
   'Registrato '+readableDuration(recorded),
   count+' sessioni',
   remaining===null?'Residuo —':(remaining<0?'Eccedenza ':'Residuo ')+readableDuration(Math.abs(remaining))
  ].join(' · ')});
  if(!rows.length)details.createEl('p',{cls:'tempvs-muted',text:'Nessuna sessione.'});
  for(const row of rows){
   const item=details.createDiv({cls:'tempvs-summary-slot'});
   const session=byId.get(row.sessionId),bounds=session&&sessionBounds(session);
   const end=row.end||(bounds?bounds.end.toLocaleTimeString('it-IT',{hour:'2-digit',minute:'2-digit',...(bounds.end.getSeconds()?{second:'2-digit'}:{})}):null);
   const gross=row.completedSeconds??Math.round(row.minutes*60);
   const clock=row.start?(row.date!==row.registerDay?row.date+' ':'')+row.start+(end?'–'+end:''):'Senza orario';
   const pause=row.pauseMode==='off'||session?.breakEnabled===false?'Senza pausa':
    session?.customBreakMinutes!==undefined?'Pausa '+readableDuration(Math.round(session.customBreakMinutes*60)):
    row.cycleMinutes!==undefined?'Ciclo lordo '+readableDuration(Math.round(row.cycleMinutes*60))+' · focus/pausa 5:1':
    session?.breakEnabled?'Focus/pausa secondo timer':'Pausa secondo configurazione';
   item.createEl('div',{text:clock+' · '+readableDuration(gross)+' · '+(row.planned?'Pianificata':'Registrata')});
   item.createEl('small',{cls:'tempvs-muted',text:pause+(row.conflict?' · Conflitto orario':'')});
   for(const note of row.members??row.linkedNotes??[]){
    const link=item.createEl('a',{cls:'internal-link tempvs-summary-link',text:note.label||note.path,attr:{href:'#','data-href':note.path}});
    link.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();openLink(note.path,event.metaKey||event.ctrlKey);});
   }
  }
 }
}
class DailyBlock extends MarkdownRenderChild {
 constructor(el,controller,ctx,source){super(el);this.controller=controller;this.ctx=ctx;this.source=source;this.disposed=false;}
 onload(){this.controller.children.add(this);this.refresh();this.controller.schedule(this.ctx.sourcePath);}
 onunload(){this.disposed=true;this.controller.children.delete(this);}
 async refresh(){
  const version=this.version=(this.version||0)+1;
  try{
   const context=await this.controller.locate(this);if(this.disposed||version!==this.version)return;
   this.source=context.block.source;
   if(context.kind==="estimate"||context.kind==="estimate-empty"){
    const el=this.containerEl;
    const menuOpen=el.querySelector('.tempvs-estimate-menu')?.open;
    el.empty();el.addClass("tempvs-daily");
    const error=this.controller.errors.get(this.ctx.sourcePath);
    if(error)el.createEl("p",{text:error,cls:"tempvs-daily-error"});
    const note=this.controller.plugin.estimates?.find(this.ctx.sourcePath);
    if(note&&!note.archived){
     const box=this.controller.plugin.estimates.render(el,note);
     if(menuOpen&&box.querySelector('.tempvs-estimate-menu'))box.querySelector('.tempvs-estimate-menu').open=true;
    }
    return;
   }
   const el=this.containerEl;
   const opened=new Set(Array.from(el.querySelectorAll('.tempvs-area-summary[open]')).map(node=>node.getAttribute('data-area-id')));
   const sourceOpen=el.querySelector('.tempvs-register-source')?.open;
   el.empty();el.addClass('tempvs-daily');
   if(context.kind==='ledger'){
    renderManualEstimates(el,context.block.source,this.controller.plugin.config.areas,readableDuration);
    return;
   }
   const records=this.controller.plugin.state.history.filter(h=>h.registerBlock===this.controller.bindingId(this.ctx.sourcePath));
   const plannedRows=new Set(records.filter(r=>r.planned).map(r=>r.sourceRow));
   const areas=this.controller.plugin.config.areas;
   const register=isRegister(this.source,areas);
   const saved=this.controller.bindings[this.controller.bindingId(this.ctx.sourcePath)];
   const binding=saved?.source===this.source?saved:null;
   const error=this.controller.errors.get(this.ctx.sourcePath);
   const openLink=(target,newLeaf)=>this.controller.plugin.app.workspace.openLinkText(target,this.ctx.sourcePath,newLeaf).catch(e=>new Notice(e.message));
   const continuous=continuousIntervals(this.source,context.date);
   if(continuous.intervals.length||continuous.errors.length){
    const summary=el.createDiv({cls:'tempvs-continuous-summary'});
    for(const interval of continuous.intervals)summary.createEl('p',{text:interval.label+' · Fine prevista: '+continuousDateTime(interval.end)});
    for(const error of continuous.errors)summary.createEl('p',{cls:'tempvs-daily-error',text:'Timer continuo, riga '+error.line+': '+error.message});
   }
   let sourceRoot=el;
   if(register){
    const diagnostics=(!binding||error)&&isCanonicalDaily(this.source)?
     diagnoseCanonicalRegister(this.source,this.controller.plugin.state.defaults.simple.areas):[];
    if(error||diagnostics.length){
     const alert=el.createDiv({cls:'tempvs-daily-error',attr:{role:'alert'}});
     // Preserve binding/replay errors that do not originate in the row parser.
     if(error&&!diagnostics.some(d=>error==='Riga '+d.line+': '+d.message))alert.createEl('p',{text:error});
     for(const d of diagnostics){
      const label='Riga '+d.line+', colonna '+(d.focusColumn??d.column)+' · '+d.code+(d.status==='incomplete'?' · Incompleta':'');
      alert.createEl('p',{text:label+': '+d.message+(d.remedy!==d.message?' '+d.remedy:'')});
      if(d.suggestion){
       const suggestion=alert.createDiv({cls:'tempvs-diagnostic-suggestion'});
       suggestion.createEl('small',{text:'Suggerimento (nessuna modifica automatica): '});
       suggestion.createEl('code',{text:d.suggestion.replacement});
       const copy=suggestion.createEl('button',{text:'Copia riga corretta',attr:{type:'button'}});
       copy.addEventListener('click',async event=>{
        event.preventDefault();event.stopPropagation();
        try{
         await navigator.clipboard.writeText(d.suggestion.replacement);
         new Notice('Riga copiata. Incollala manualmente nel blocco TEMPVS.');
        }catch{new Notice('Clipboard non disponibile: seleziona e copia il suggerimento.');}
       });
      }
     }
    }
    if(!binding&&!error&&!diagnostics.length)el.createEl('small',{text:'Riepilogo in attesa di sincronizzazione.',attr:{role:'status'}});
    if(binding&&!error&&!diagnostics.length){
     renderRegisterSummary(el,binding,records,this.controller.plugin.state.sessions,opened,openLink);
     for(const warning of binding.warnings||[])el.createEl('p',{cls:'tempvs-daily-warning',text:warning,attr:{role:'status'}});
    }
    if(isCanonicalDaily(this.source)){
     const preview=el.createEl('button',{text:'Prova sintassi TEMPVS',attr:{type:'button'}});
     preview.addEventListener('click',event=>{
      event.preventDefault();event.stopPropagation();
      new CanonicalPreviewModal(this.controller.plugin.app,this.source,()=>this.controller.plugin.state.defaults.simple.areas).open();
     });
    }
    sourceRoot=el.createEl('details',{cls:'tempvs-register-source'});
    sourceRoot.open=Boolean(sourceOpen);
    sourceRoot.createEl('summary',{text:'Righe TEMPVS'});
   }
   const code=sourceRoot.createEl('pre').createEl('code');
   const shown=new Set();
   const lines=plain(this.source).split('\n');
   for(const [index,line] of lines.entries()){
    if(index)code.append('\n');
    if(register && binding && !error && !context.kind && (plannedRows.has(index)||records.some(r=>!r.planned&&r.sourceRow===index)))
     code.createSpan({cls:'tempvs-muted',text:plannedRows.has(index)?'Pianificata · ':'Registrata · '});
    const calendar=matchCalendarEntry(line);
    if(calendar){
     code.createSpan({text:'Google Calendar · '+calendar[1]+' · '+calendar[2]});
     continue;
    }
    const routine=readRun(line);
    if(routine){
     code.createEl('small',{text:'Routine · '+routine.path+' · '+routine.seconds/60+' min previsti'});
     for(const result of routine.results)code.createDiv({text:result.label+' · '+result.outcome+' · '+result.ms/1000+' s'});
     if(routine.pause)code.createDiv({text:'Pausa · '+routine.pause/1000+' s'});
    }
    renderSyntaxLine(code,bareSessionRow(line).replace(/\s+<!-- tempvs-allocation:[\w-]+ -->\s*$/,'').replace(/\s+<!-- tempvs-start:\d+ -->\s*$/,''),this.controller.plugin.config.areas,(target,newLeaf)=>
     this.controller.plugin.app.workspace.openLinkText(target,this.ctx.sourcePath,newLeaf).catch(e=>new Notice(e.message)));
    const heading=matchBudgetHeading(line,areas);
    if(heading?.plain){
     const budget=binding?.budgets?.find(b=>b.area===heading.name);
     if(budget){
      const seconds=budget.seconds===null?null:budget.seconds-budget.assigned;
      code.createSpan({cls:'tempvs-muted',text:' · Assegnato '+readableDuration(budget.assigned)+(seconds===null?'':' · '+(seconds<0?'Eccedenza ':'Residuo ')+readableDuration(Math.abs(seconds)))});
     }
    }
    for(const warning of binding?.warnings||[]){
     const prefix='Riga '+(index+1)+': ';
     if(warning.startsWith(prefix)){code.createSpan({cls:'tempvs-muted',text:' · '+warning.slice(prefix.length)});shown.add(warning);}
    }
   }
   if(register){
    const rows=this.controller.plugin.state.history.filter(h=>h.registerBlock===this.controller.bindingId(this.ctx.sourcePath));
    const minutes=items=>new Intl.NumberFormat('it-IT',{maximumFractionDigits:2}).format(items.reduce((sum,h)=>sum+(h.completedSeconds===undefined?h.minutes:h.completedSeconds/60),0));
    const planned=rows.filter(row=>row.planned),registered=rows.filter(row=>!row.planned);
    const summary=(planned.length?minutes(planned)+' min pianificati · ':'')+minutes(registered)+' min registrati, pause comprese';
    if(binding&&!error)sourceRoot.createEl('small',{text:summary,attr:{role:'status'}});
    const legacy=lines.map(line=>matchBudgetHeading(line,areas)).find(heading=>heading?.legacy);
    if(legacy&&!error)sourceRoot.createEl('small',{cls:'tempvs-muted',text:'Per il budget usa '+legacy.name+' = '+legacy.value+legacy.unit+'.'});
    return;
   }
   const manual=daySessions(this.controller.plugin.state,context.date,this.controller.bindingId(this.ctx.sourcePath)).filter(s=>s.noteBlockId===this.controller.bindingId(this.ctx.sourcePath));
   const actual=manual.reduce((n,s)=>n+(sessionBounds(s).end-sessionBounds(s).start),0)/60000;
   el.createEl('small',{text:error|| (binding?.source===this.source?'Intervalli sincronizzati'+(manual.length?' · '+new Intl.NumberFormat('it-IT',{maximumFractionDigits:2}).format(actual)+' min registrati, pause comprese':'')+(binding.unusedMinutes?' · '+binding.unusedMinutes+' minuti finali liberi':''):'Aggiornamento automatico…'),cls:error?'tempvs-daily-error':'tempvs-muted',attr:{role:error?'alert':'status'}});
  }catch(error){if(this.disposed||version!==this.version)return;this.containerEl.empty();this.containerEl.createEl('p',{text:error.message,cls:'tempvs-daily-error',attr:{role:'alert'}});}
 }
}

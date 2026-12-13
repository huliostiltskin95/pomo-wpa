import {Modal,Notice} from 'obsidian';
import {parseHierarchy,proportionalShares,proposeTaskPlan,effectiveLeafEstimates} from './hierarchical-planning.js';
import {prepareDailyPlan} from './daily-plan.js';
import {canonicalSessionLine} from './canonical-session.js';
import {withMembers,membersOf,splitCredit} from './shared-sessions.js';
import {readableDuration} from './area-register.js';
import {localDateString,sessionBounds} from '../core/tempo-core.js';

const key=(path,id)=>path+'#^'+id;
const normalize=s=>String(s||'').trim().toLowerCase();
const newId=()=>'tv-'+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
const fileIsNote=(p,f)=>f?.extension==='md'&&!p.daily.panelDay(f);
function availableRows(p,day){
 return p.state.history.filter(r=>r.registerBlock&&p.daily.bindings[r.registerBlock]&&(!day||r.registerDay===day)&&!r.conflict)
 .sort((a,b)=>(a.registerDay||'').localeCompare(b.registerDay||'')||(a.start||'99').localeCompare(b.start||'99'));
}
function credits(p){
 const map=new Map();
 for(const r of availableRows(p))if(r.completed&&r.members?.length){
  const gross=Math.round(r.minutes*60),actual=r.completedSeconds??gross;
  const planned=splitCredit(gross,r.members).shares;
  const total=planned.reduce((a,m)=>a+m.share,0);
  for(const m of proportionalShares(Math.round(actual*total/Math.max(1,gross)),planned.map(m=>({key:m.path,remaining:m.share}))).shares)map.set(m.key,(map.get(m.key)||0)+m.share);
 }
 return map;
}
async function loadNote(p,file){
 const text=await p.daily.readMarkdown(file),nodes=parseHierarchy(text,{areas:p.config.areas,defaultArea:p.config.areas.find(a=>normalize(a.name)===normalize(p.app.metadataCache.getFileCache(file)?.frontmatter?.area))?.name});
 const counts=new Map();
 for(const n of nodes)if(n.id)counts.set(n.id,(counts.get(n.id)||0)+1);
 const byLine=new Map(nodes.map(n=>[n.line,n]));
 const time=credits(p),effective=effectiveLeafEstimates(nodes);
 for(const row of availableRows(p))if(row.planned&&!row.completed&&row.members?.length)for(const m of splitCredit(Math.round(row.minutes*60),row.members).shares)time.set(m.path,(time.get(m.path)||0)+m.share);
 return {file,text,nodes:nodes.map(n=>({...n,path:file.path,key:n.id?key(file.path,n.id):file.path+':'+n.line,duplicate:n.id&&counts.get(n.id)>1,remaining:Math.max(0,(effective.get(n.line)??n.estimateSeconds)-(time.get(key(file.path,n.id))||0)),parentTitle:byLine.get(n.parent)?.title}))};
}
// Assign persistent block IDs only to selected tasks; optimistic comparison
// prevents replacing a note that has changed in another editor or device.
async function identify(p,loaded,selected){
 const lines=loaded.text.split(/\r?\n/),result=[];
 let changed=false;
 for(const n of selected){
  if(n.duplicate)throw Error('Identificatore di blocco duplicato: '+n.title);
  if(!n.id){const id=newId();lines[n.line]=lines[n.line].trimEnd()+' ^'+id;result.push({...n,id,key:key(n.path,id)});changed=true;}
  else result.push(n);
 }
 if(!changed&&await p.daily.readMarkdown(loaded.file)!==loaded.text)throw Error('Nota modificata: riapri la programmazione.');
 if(changed){
  const next=lines.join(loaded.text.includes('\r\n')?'\r\n':'\n');
  await p.app.vault.process(loaded.file,current=>{
   if(current!==loaded.text)throw Error('Nota modificata: riapri la programmazione.');
   for(const leaf of p.app.workspace.getLeavesOfType?.('markdown')||[])if(leaf.view?.file?.path===loaded.file.path&&leaf.view.editor?.getValue()!==current)throw Error('Salva prima la nota aperta.');
   return next;
  });
 }
 return result;
}
// Update only metadata in individual rows; grouped canonical rows can be
// materialized without changing any cycle bounds. Existing timer state is
// preserved by the normal DailyBlocks transaction.
export async function saveTaskMembers(p,expected,rowId,members){
 return p.daily.queue(async()=>{
  const b=p.daily.bindings[expected.block];
  if(!b||b.source!==expected.source)throw Error('La daily è cambiata. Riapri la programmazione.');
  const context=await p.daily.context(b.path);
  if(context?.block.source!==b.source)throw Error('La daily è cambiata.');
  const records=availableRows(p).filter(r=>r.registerBlock===expected.block),row=records.find(r=>r.sessionId===rowId);
  if(!row||row.locked)throw Error('Sessione non disponibile o bloccata.');
  splitCredit(Math.round(row.minutes*60),members);
  const siblings=records.filter(r=>r.sourceRow===row.sourceRow),lines=b.source.split(/\r?\n/);
  if(!Number.isInteger(row.sourceRow)||!lines[row.sourceRow]||row.sessionNumber)throw Error('Riga non supportata.');
  if(siblings.length===1){
   lines[row.sourceRow]=withMembers(lines[row.sourceRow],rowId,members,row.locked);
  }else{
   if(siblings.some(r=>!r.canonical||!r.planned||r.completed||r.sessionNumber))throw Error('Dividi prima la riga in singole sessioni.');
   siblings.sort((a,b)=>a.slotIndex-b.slotIndex);
   lines.splice(row.sourceRow,1,...siblings.map(r=>canonicalSessionLine(r.sessionId===rowId?{...r,members}:r,p.state.sessions.find(s=>s.id===r.sessionId),b.date)));
  }
  const source=lines.join('\n');
  const plan=prepareDailyPlan({source,date:b.date,blockId:expected.block,state:p.state,previousSource:b.source,protectedBlockIds:p.daily.protectedBlocks(expected.block)});
  if(plan.records.length!==records.length)throw Error('La proposta modifica il numero di sessioni.');
  for(const old of records){
   const next=plan.records.find(r=>r.sessionId===old.sessionId);
   if(!next||next.start!==old.start||next.minutes!==old.minutes||next.area!==old.area||Boolean(next.completed)!==Boolean(old.completed)||next.completedSeconds!==old.completedSeconds)throw Error('La proposta modifica lo storico o il timer.');
  }
  const oldSessions=p.state.sessions.filter(s=>s.noteBlockId===expected.block);
  for(const old of oldSessions){
   const next=plan.sessions.find(s=>s.id===old.id);
   if(!next||+sessionBounds(next).start!==+sessionBounds(old).start||+sessionBounds(next).end!==+sessionBounds(old).end||next.workMinutes!==old.workMinutes||next.customBreakMinutes!==old.customBreakMinutes)throw Error('La proposta modifica il ciclo del timer.');
  }
  await p.daily.commit({...context,...plan,originalSource:b.source,preserveSource:true});
 });
}

class TaskPlanningModal extends Modal{
 constructor(plugin,{file=null,sessionId=null,day=null}={}){super(plugin.app);this.plugin=plugin;this.file=file;this.sessionId=sessionId;this.day=day||localDateString();}
 async onOpen(){
  const p=this.plugin;this.contentEl.empty();this.contentEl.createEl('h2',{text:'TEMPVS · Programmazione task'});
  try{await p.daily.ready;if(!this.contentEl.isConnected)return;this.draw();}catch(e){this.contentEl.createEl('p',{text:e.message});}
 }
 draw(){
  const p=this.plugin,root=this.contentEl;root.empty();root.createEl('h2',{text:'TEMPVS · Programmazione task'});
  const dates=root.createEl('input',{attr:{type:'date',value:this.day,'aria-label':'Giorno'}});
  dates.onchange=()=>{this.day=dates.value;this.sessionId=null;this.draw();};
  const rows=availableRows(p,this.day);
  const select=root.createEl('select',{attr:{'aria-label':'Sessione'}});
  select.createEl('option',{text:'Seleziona sessione',value:''});
  for(const r of rows)select.createEl('option',{text:r.area+' · '+(r.start||'Senza orario')+' · '+readableDuration(Math.round(r.minutes*60))+(r.completed?' · conclusa':''),value:r.sessionId});
  select.value=this.sessionId||'';select.onchange=()=>{this.sessionId=select.value;this.draw();};
  const row=rows.find(r=>r.sessionId===this.sessionId);
  if(row?.locked){root.createEl('p',{text:'Sessione bloccata.'});return;}
  if(row?.members?.length){const list=root.createEl('ul');for(const m of splitCredit(Math.round(row.minutes*60),row.members).shares)list.createEl('li',{text:m.label+' · '+readableDuration(m.share)});}
  const search=root.createEl('input',{attr:{placeholder:'Cerca una nota',type:'search','aria-label':'Cerca nota'}});
  const picker=root.createEl('select',{attr:{'aria-label':'Nota'}});
  const fill=()=>{picker.empty();picker.createEl('option',{text:'Seleziona nota',value:''});const q=normalize(search.value);const files=p.app.vault.getMarkdownFiles().filter(f=>fileIsNote(p,f)&&(!q||normalize(f.path).includes(q))).slice(0,100);if(this.file&&!files.includes(this.file))files.unshift(this.file);for(const f of files)picker.createEl('option',{value:f.path,text:f.path});picker.value=this.file?.path||'';};
  search.oninput=fill;fill();picker.onchange=()=>{this.file=p.app.vault.getAbstractFileByPath(picker.value);this.draw();};
  const panel=root.createDiv();
  const global=root.createEl('button',{text:'Programmazione automatica di tutte le note'});
  global.onclick=async()=>{global.disabled=true;panel.empty();try{
   const loaded=[];for(const f of p.app.vault.getMarkdownFiles().filter(f=>fileIsNote(p,f)))loaded.push(await loadNote(p,f));
   const nodes=loaded.flatMap(l=>l.nodes);
   const candidates=rows.filter(r=>r.planned&&!r.locked&&!r.members?.length&&(!r.start||p.state.sessions.some(s=>s.id===r.sessionId&&+sessionBounds(s).start>Date.now())));
   const plan=proposeTaskPlan(nodes.filter(n=>!n.duplicate),candidates.map(r=>({key:r.sessionId,area:r.area,seconds:Math.round(r.minutes*60),start:r.start})),{day:this.day});
   const byKey=new Map(nodes.map(n=>[n.key,n])), chosen=new Map();
   for(const slot of plan){panel.createEl('strong',{text:slot.area+' · '+(slot.start||'Senza orario')});for(const a of slot.assignments){const n=byKey.get(a.key);const label=panel.createEl('label');const check=label.createEl('input',{attr:{type:'checkbox'}});check.checked=true;label.createSpan({text:n.path+' · '+n.title+' · '+readableDuration(a.seconds)});const k=slot.key+'|'+a.key;chosen.set(k,true);check.onchange=()=>chosen.set(k,check.checked);panel.createEl('div');}}
   const apply=panel.createEl('button',{text:'Conferma distribuzione'});
   apply.onclick=async()=>{apply.disabled=true;let saved=0;try{
    const selected=plan.flatMap(slot=>slot.assignments.filter(a=>chosen.get(slot.key+'|'+a.key)));
    const ids=new Map();
    for(const l of loaded){const ns=l.nodes.filter(n=>selected.some(a=>a.key===n.key));if(ns.length){const identified=await identify(p,l,ns);ns.forEach((n,i)=>ids.set(n.key,identified[i]));}}
    for(const slot of plan){const members=slot.assignments.filter(a=>chosen.get(slot.key+'|'+a.key)).map(a=>({path:ids.get(a.key).key,label:'⌚ '+ids.get(a.key).title,seconds:a.seconds}));if(!members.length)continue;
     const r=availableRows(p,this.day).find(r=>r.sessionId===slot.key);if(!r||!r.planned||r.locked||r.members?.length)throw Error('Sessione non più libera.');
     await saveTaskMembers(p,{block:r.registerBlock,source:p.daily.bindings[r.registerBlock]?.source},r.sessionId,members);saved++;
    }new Notice('Sessioni aggiornate: '+saved);this.close();p.refresh(true);
   }catch(e){new Notice('Sessioni salvate: '+saved+'. '+e.message);apply.disabled=false;}};
  }catch(e){new Notice(e.message);}finally{global.disabled=false;}};
  if(!this.file)return;
  this.showTasks(panel,row,rows).catch(e=>panel.createEl('p',{text:e.message}));
 }
 async showTasks(panel,row,rows){
  const p=this.plugin,loaded=await loadNote(p,this.file);
  if(!panel.isConnected)return;
  const nodes=loaded.nodes,selected=new Set();
  const total=nodes.filter(n=>n.parent===null).reduce((a,n)=>a+n.estimateSeconds,0);
  panel.createEl('p',{text:'Stima complessiva: '+readableDuration(total)+' · '+nodes.length+' task'});
  const section=panel.createEl('select',{attr:{'aria-label':'Heading'}});
  section.createEl('option',{text:'Tutte le sezioni',value:''});
  for(const h of new Set(nodes.map(n=>n.headingPath.join(' / '))))if(h)section.createEl('option',{value:h,text:h});
  const list=panel.createDiv(),quota=new Map(),output=panel.createDiv();
  const render=()=>{
   list.empty();const visible=nodes.filter(n=>!section.value||n.headingPath.join(' / ')===section.value||n.headingPath.join(' / ').startsWith(section.value+' / '));
   for(const n of visible){
    const l=list.createDiv();l.style.paddingInlineStart=Math.min(n.indent,16)+'px';
    const label=l.createEl('label'),check=label.createEl('input',{attr:{type:'checkbox'}});
    check.checked=selected.has(n.key);check.disabled=Boolean(n.duplicate||n.children.length||n.done&&!row?.completed||row&&normalize(n.area)!==normalize(row.area));
    label.createSpan({text:n.title+' · '+readableDuration(n.estimateSeconds)+' · '+(n.area||'area non definita')});
    check.onchange=()=>{if(check.checked)selected.add(n.key);else selected.delete(n.key);updatePreview();};
    if(!check.disabled&&row){const field=l.createEl('input',{attr:{type:'number',min:'0',step:'1',placeholder:'min auto','aria-label':'Quota in minuti'}});field.value=quota.get(n.key)??'';field.oninput=()=>{quota.set(n.key,field.value);updatePreview();};}
   }
  };
  const proposal=()=>{const chosen=nodes.filter(n=>selected.has(n.key));return proportionalShares(Math.round(row.minutes*60),chosen.map(n=>({key:n.key,remaining:n.remaining,seconds:quota.get(n.key)?Math.round(Number(quota.get(n.key))*60):null})));};
  const updatePreview=()=>{output.empty();if(!row)return;try{for(const m of proposal().shares)output.createEl('div',{text:nodes.find(n=>n.key===m.key).title+' · '+readableDuration(m.share)});}catch(e){output.createEl('p',{text:e.message});}};
  section.onchange=()=>{render();};
  render();
  if(row){
   const headingButton=panel.createEl('button',{text:'Associa heading come unità autonoma'});
   headingButton.onclick=async()=>{headingButton.disabled=true;try{
    if(!section.value)throw Error('Seleziona una sezione.');
    const matches=nodes.filter(n=>n.headingPath.join(' / ')===section.value);
    const lines=loaded.text.split(/\r?\n/);
    const title=section.value.split(' / ').at(-1);
    const candidates=lines.map((line,i)=>({line,i})).filter(x=>/^#{1,6}\s+/.test(x.line)&&x.line.replace(/^#{1,6}\s+/,'').replace(/\s+\^[\w-]+\s*$/,'').trim()===title);
    if(candidates.length!==1)throw Error('Heading ambiguo o non trovato.');
    const h=candidates[0];
    const existing=/\s+\^([\w-]+)\s*$/.exec(h.line)?.[1];
    const id=existing||newId();
    if(!existing){lines[h.i]=h.line.trimEnd()+' ^'+id;await p.app.vault.process(loaded.file,current=>{if(current!==loaded.text)throw Error('Nota modificata.');return lines.join(loaded.text.includes('\r\n')?'\r\n':'\n');});}
    if(row.members?.length&&!window.confirm('Sostituire le associazioni della sessione con questo heading?'))return;
    await saveTaskMembers(p,{block:row.registerBlock,source:p.daily.bindings[row.registerBlock]?.source},row.sessionId,[{path:key(loaded.file.path,id),label:title,seconds:Math.round(row.minutes*60)}]);
    new Notice('Heading associato.');this.close();p.refresh(true);
   }catch(e){new Notice(e.message);}finally{headingButton.disabled=false;}};
  }
  const selectAll=panel.createEl('button',{text:'Seleziona task della sezione'});
  selectAll.onclick=()=>{for(const n of nodes)if(!n.children.length&&!n.duplicate&&(!n.done||row?.completed)&&(!row||normalize(n.area)===normalize(row.area))&&(!section.value||n.headingPath.join(' / ')===section.value||n.headingPath.join(' / ').startsWith(section.value+' / ')))selected.add(n.key);render();updatePreview();};
  if(row){
   const apply=panel.createEl('button',{text:'Salva associazioni nella daily'});
   if(row.members?.length)panel.createEl('p',{text:'Il salvataggio sostituisce le associazioni esistenti della sessione selezionata; le vecchie note restano nello storico Markdown.'});
   apply.onclick=async()=>{apply.disabled=true;try{
    if(!selected.size&&row.members?.length&&!window.confirm('Rimuovere tutte le associazioni?'))return;
    if(!selected.size&&!row.members?.length)throw Error('Seleziona almeno una task.');
    const {shares}=proposal(),chosen=nodes.filter(n=>selected.has(n.key));
    const expected={block:row.registerBlock,source:p.daily.bindings[row.registerBlock]?.source};
    const identified=await identify(p,loaded,chosen);
    const members=identified.map((n,i)=>({path:n.key,label:'⌚ '+n.title,seconds:shares.find(s=>s.key===chosen[i].key).share}));
    await saveTaskMembers(p,expected,row.sessionId,members);new Notice('Associazioni salvate nella daily.');this.close();p.refresh(true);
   }catch(e){new Notice(e.message);apply.disabled=false;}};
  }
  const auto=panel.createEl('button',{text:'Anteprima distribuzione automatica del giorno'});
  auto.onclick=()=>{output.empty();const candidates=rows.filter(r=>r.planned&&!r.locked&&!r.members?.length&&(!r.start||p.state.sessions.some(s=>s.id===r.sessionId&&+sessionBounds(s).start>Date.now())));const plan=proposeTaskPlan(nodes,candidates.map(r=>({key:r.sessionId,area:r.area,seconds:Math.round(r.minutes*60),start:r.start})),{day:this.day});for(const slot of plan){output.createEl('strong',{text:slot.area+' · '+(slot.start||'Senza orario')});for(const a of slot.assignments)output.createEl('div',{text:nodes.find(n=>n.key===a.key)?.title+' · '+readableDuration(a.seconds)});if(slot.residual)output.createEl('small',{text:'Residuo: '+readableDuration(slot.residual)});}if(!plan.length)output.createEl('p',{text:'Nessuna sessione futura libera.'});
   const used=plan.flatMap(slot=>slot.assignments.map(a=>a.key));
   if(used.length){
    const confirm=output.createEl('button',{text:'Applica distribuzione proposta'});
    confirm.onclick=async()=>{confirm.disabled=true;let saved=0;try{
     const chosen=nodes.filter(n=>used.includes(n.key));
     const identified=await identify(p,loaded,chosen);
     const byKey=new Map(chosen.map((n,i)=>[n.key,identified[i]]));
     // Each individual daily transaction is validated; a concurrent edit stops
     // subsequent writes and reports the number already committed.
     for(const slot of plan.filter(s=>s.assignments.length)){
      const r=availableRows(p,this.day).find(r=>r.sessionId===slot.key);
      if(!r||!r.planned||r.members?.length||r.locked||r.start&&!p.state.sessions.some(s=>s.id===r.sessionId&&+sessionBounds(s).start>Date.now()))throw Error('Sessione non più libera.');
      const members=slot.assignments.map(a=>({path:byKey.get(a.key).key,label:'⌚ '+byKey.get(a.key).title,seconds:a.seconds}));
      await saveTaskMembers(p,{block:r.registerBlock,source:p.daily.bindings[r.registerBlock]?.source},r.sessionId,members);saved++;
     }
     new Notice('Distribuzione salvata: '+saved+' sessioni.');this.close();p.refresh(true);
    }catch(e){new Notice('Sessioni salvate: '+saved+'. '+e.message);confirm.disabled=false;p.refresh(true);}};
   }};
 }
}
export function openTaskPlanning(plugin,options={}){const file=options.file||plugin.app.workspace.getActiveFile();new TaskPlanningModal(plugin,{...options,file:fileIsNote(plugin,file)?file:null}).open();}
export function installTaskPlanning(plugin){
 plugin.addCommand({id:'hierarchical-tasks',name:'Programmazione gerarchica delle task',callback:()=>openTaskPlanning(plugin)});
 plugin.registerEvent(plugin.app.workspace.on('file-menu',(menu,file)=>{if(fileIsNote(plugin,file))menu.addItem(item=>item.setTitle('TEMPVS: programma task').setIcon('timer').onClick(()=>openTaskPlanning(plugin,{file})));}));
}

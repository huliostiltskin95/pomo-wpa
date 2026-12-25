import {nextBreakTarget,breakTaskCandidates,dependencyIndex,tasksSnapshot,semanticTasks} from './break-task-policy.js';
import {taskNote,taskTarget} from './task-syntax.js';
import {dayRecords,editable,assertCompatible,memberEdit,prospectiveParts,editProspectiveMembers,replanSession} from './session-edit.js';
import {membersOf,splitCredit,taskUnitSeconds,taskWorkSeconds} from './shared-sessions.js';
import {sessionBounds,formatTime,localDateString,getPhase} from '../core/tempo-core.js';

const key=t=>t.path+'#'+(t.id?'^'+t.id:'line-'+t.index);
export function breakSessionOptions(plugin,active,phase){
 if(phase.kind!=='break')return [];
 const boundary=+phase.end,day=localDateString(new Date(boundary)),prior=active?.noteBlockId;
 const list=[];
 for(const [id,b] of Object.entries(plugin.daily.bindings)){
  if(b.date!==day&&id!==prior)continue;
  for(const row of dayRecords(plugin,id)){
   const s=plugin.state.sessions.find(x=>x.id===row.sessionId);
   if(row.locked||!editable(row,s)||s&&+sessionBounds(s).start<boundary)continue;
   if(!s&&!row.canonical)continue;
   list.push({key:row.sessionId,row,id,source:b.source,session:s,free:!s});
  }
 }
 return list.sort((a,b)=>Number(a.free)-Number(b.free)||(a.session?+sessionBounds(a.session).start:0)-(b.session?+sessionBounds(b.session).start:0)||a.row.slotIndex-b.row.slotIndex);
}
function target(plugin,active,phase,selection){
 const live=active?plugin.state.sessions.find(s=>s.id===active.id):null;
 if(active&&!live)return null;
 const session=phase.kind==='work'&&phase.editBoundary?{...live,timerStartedAt:new Date(phase.editBoundary).toISOString(),timerEndsAt:sessionBounds(live).end.toISOString(),internalBoundary:phase.editBoundary}:
  nextBreakTarget(plugin.state.sessions,phase,live);
 if(selection||!session){
  const options=breakSessionOptions(plugin,active,phase),chosen=selection?options.find(o=>o.key===selection):options[0];
  if(chosen){
   const {row,id,source}=chosen;
   const start=new Date(+phase.end);
   const preview=chosen.session||{id:row.sessionId,date:localDateString(start),area:row.area,noteBlockId:id,timerStartedAt:start.toISOString(),timerEndsAt:new Date(+start+row.minutes*60000).toISOString()};
   return {session:preview,id,row,source,free:chosen.free,selection:chosen.key};
  }
  if(selection)return null;
 }
 if(!session)return null;
 const id=session.noteBlockId,b=plugin.daily.bindings[id],row=dayRecords(plugin,id).find(r=>r.sessionId===session.id);
 if(!b||!row||row.locked||row.conflict||!row.planned)return null;
 if(session.internalBoundary){
  if(session.internalBoundary<=Date.now()||!live||live.finished||live.paused)return null;
  const parts=prospectiveParts(row,live,session.internalBoundary,+sessionBounds(session).end);
  return {session,id,row:{...row,...parts[1]},source:b.source,internal:true};
 }
 return editable(row,session)?{session,id,row,source:b.source}:null;
}
export async function snapshot(plugin,active,phase,settings,selection){
 await plugin.daily.ready;
 const dest=target(plugin,active,phase,selection);
 if(!dest)throw Error('Nessuna sessione futura modificabile nella daily.');
 const sync=plugin.taskSync;
 if(!sync)throw Error('Seleziona una nota oppure una routine nativa.');
 const texts=new Map();let tasks=[];
 // Use a fresh snapshot at opening and confirmation, not on every timer tick.
 const native=tasksSnapshot(plugin);
 const relevant=native?new Set(native.map(t=>t.path)):null;
 for(const file of plugin.app.vault.getMarkdownFiles()){
  if(relevant&&!relevant.has(file.path))continue;
  const markdown=await plugin.daily.readMarkdown(file);
  texts.set(file.path,markdown.split(/\r?\n/));tasks.push(...sync.index(file.path,markdown));
 }
 const members=membersOf(dest.row),gross=Math.round(dest.row.minutes*60);
 let deps;
 if(native){const parsed=semanticTasks(native,texts,tasks);tasks=parsed.tasks;deps=parsed.deps;}
 else deps=dependencyIndex([...texts.values()].map(lines=>lines.join('\n')));
 const candidates=breakTaskCandidates(tasks,dest.session,deps,{
  includeUndated:settings.includeUndated===true,
  capacity:splitCredit(gross,members).capacity,
  remaining:t=>(taskWorkSeconds(t)??0)-sync.stats(t).seconds,
  compatible:t=>{try{assertCompatible(plugin,dest.row,members,t);return true;}catch{return false;}}
 });
 return {...dest,candidates,members,sync};
}
const el=(parent,tag,text)=>{const node=parent.ownerDocument.createElement(tag);if(text!==undefined)node.textContent=text;parent.appendChild(node);return node;};
const minutes=seconds=>Math.ceil(seconds/60)+' min';
const priorities=['Minima','Bassa','Normale','Media','Alta','Massima'];
const title=(plugin,t)=>{
 const file=plugin.app.vault.getAbstractFileByPath(t.path);
 const value=file&&plugin.app.metadataCache?.getFileCache(file)?.frontmatter?.title;
 return typeof value==='string'&&value.trim()?value:t.path;
};
export function mountBreakTaskPicker(plugin,container,active,phase,settings,stillOpen){
 const status=el(container,'p','');
 const choices=el(container,'select');choices.setAttribute('aria-label','Sessione da preparare');
 const planning=el(container,'div'),time=el(planning,'input'),duration=el(planning,'input');
 time.type='datetime-local';time.setAttribute('aria-label','Nuovo orario');time.step='1';
 duration.type='number';duration.min='1';duration.max='1440';duration.step='1';duration.setAttribute('aria-label','Durata in minuti');
 const schedule=el(planning,'button','Salva programmazione'),unschedule=el(planning,'button','Lascia senza orario');
 schedule.type=unschedule.type='button';
 const items=el(container,'div'),suggest=el(container,'button','Suggerisci una task'),save=el(container,'button','Conferma associazioni');
 suggest.type='button';suggest.disabled=true;
 save.type='button';save.disabled=true;
 let initial=null,selected=new Set(),selection;
 const localInput=d=>localDateString(d)+'T'+formatTime(d)+':'+String(d.getSeconds()).padStart(2,'0');
 const alive=()=>stillOpen()&&container.isConnected;
 let generation=0;
 const load=async()=>{
  const request=++generation;
  status.textContent='Verifica delle task…';items.replaceChildren();save.disabled=true;suggest.disabled=true;planning.hidden=true;
  try{
   const result=await snapshot(plugin,active,phase,settings,selection);
   if(!alive()||request!==generation)return;
   initial=result;
   const {session,candidates,members}=initial;
   status.textContent=localDateString(sessionBounds(session).start)+' · '+(initial.free?'Senza orario':formatTime(sessionBounds(session).start))+' · '+session.area;
   choices.replaceChildren();
   const automatic=el(choices,'option','Prossima sessione automatica');automatic.value='';
   for(const option of breakSessionOptions(plugin,active,phase)){
    const label=(option.free?'Senza orario':formatTime(sessionBounds(option.session).start))+' · '+option.row.area+' · '+option.row.minutes+'m';
    el(choices,'option',label).value=option.key;
   }
   choices.value=selection||'';choices.hidden=phase.kind!=='break'||choices.options.length<2;
   planning.hidden=phase.kind!=='break'||initial.internal||!initial.row.canonical;
   time.value=localInput(sessionBounds(session).start);duration.value=String(initial.row.minutes);
   unschedule.disabled=Boolean(initial.free);schedule.disabled=false;
   selected=new Set(members.map(m=>m.path));
   const candidatesByKey=new Map(candidates.map(t=>[key(t),t]));
   function checkbox(k,label,detail){
    const row=el(items,'label');row.className='tempvs-break-task-row';
    const input=el(row,'input');input.type='checkbox';input.checked=selected.has(k);input.dataset.taskKey=k;
    input.addEventListener('change',()=>input.checked?selected.add(k):selected.delete(k));
    const text=el(row,'span',label);if(detail)el(text,'small',detail);
   }
   for(const m of members)if(!candidatesByKey.has(m.path))checkbox(m.path,m.label,'Già associata · non più idonea oppure non indicizzata');
   for(const t of candidates)checkbox(key(t),t.title,
    title(plugin,t)+' · '+(t.area||session.area)+' · '+(t.residual===null?'stima non definita':minutes(t.residual)+' residui')+' · priorità '+(priorities[t.priority??2]||'Normale')+
    (t.noBreak?' · senza pausa':'')+(t.fits?' · entro la sessione':'')+(t.dates.due?' · scadenza '+t.dates.due:'')+
    (t.depends?.length?' · dipendenze '+t.depends.join(', '):''));
   if(!candidates.length&&!members.length)el(items,'p','Nessuna task idonea.');
   save.disabled=false;suggest.disabled=!candidates.length;
  }catch(e){if(alive()&&request===generation){status.textContent=e.message;planning.hidden=true;}}
 };
 choices.addEventListener('change',()=>{selection=choices.value||undefined;void load();});
 const reschedule=async free=>{
  if(!initial||!alive()||planning.hidden)return;
  const guard=()=>{if(!alive()||Date.now()>=+phase.end)throw Error('La pausa è terminata.');};
  schedule.disabled=unschedule.disabled=true;
  try{
   const at=free?null:new Date(time.value);
   guard();
   if(at&&+at<+phase.end)throw Error('La sessione non può iniziare prima della fine della pausa.');
   const key=initial.row.sessionId;
   await replanSession(plugin.daily,initial.id,initial.source,key,{start:at,minutes:Number(duration.value)},guard);
   selection=key;
   if(alive()){await load();status.textContent+=' · Programmazione salvata';}
  }catch(e){if(alive()){status.textContent=e.message;schedule.disabled=false;unschedule.disabled=Boolean(initial.free);}}
 };
 schedule.addEventListener('click',()=>void reschedule(false));
 unschedule.addEventListener('click',()=>void reschedule(true));
 suggest.addEventListener('click',()=>{
  if(!initial||!alive())return;
  const t=initial.candidates.find(t=>!selected.has(key(t))&&t.fits)||initial.candidates.find(t=>!selected.has(key(t)));
  if(!t)return;
  selected.add(key(t));
  for(const input of items.querySelectorAll('input'))if(input.dataset.taskKey===key(t))input.checked=true;
 });
 save.addEventListener('click',async()=>{
  if(!initial||!alive()||save.disabled)return;
  save.disabled=true;
  try{
   await confirmBreakSelection(plugin,active,phase,settings,initial,selected,alive);
   if(alive()){await load();if(alive())status.textContent+=' · Associazioni salvate';}
  }catch(e){if(alive()){status.textContent=e.message;save.disabled=false;}}
 });
 void load();
}

export async function confirmBreakSelection(plugin,active,phase,settings,initial,selected,alive=()=>true){
 const deadline=phase.editBoundary??+phase.end;
 const guard=()=>{if(!alive()||Date.now()>=deadline)throw Error('La finestra di preparazione è terminata.');};
 guard();
 const fresh=await snapshot(plugin,active,phase,settings,initial.selection);guard();
 if(fresh.session.id!==initial.session.id||fresh.source!==initial.source||
    +sessionBounds(fresh.session).start!==+sessionBounds(initial.session).start||
    +sessionBounds(fresh.session).end!==+sessionBounds(initial.session).end)
  throw Error('La pianificazione è cambiata. Chiudi e riapri il pannello.');
 const old=new Map(initial.members.map(m=>[m.path,m]));
 const keep=fresh.members.filter(m=>selected.has(m.path));
 const candidates=new Map(fresh.candidates.map(t=>[key(t),t]));
 const additions=[];
 for(const k of selected){
  if(old.has(k))continue;
  const t=candidates.get(k);if(!t)throw Error('Una task è cambiata o non è più idonea.');
  const previous=initial.candidates.find(c=>key(c)===k);
  if(!previous||previous.line!==t.line)throw Error('Una task è stata modificata. Riapri il pannello.');
  assertCompatible(plugin,fresh.row,keep,t);
  additions.push(t);
 }
 if(!additions.length&&keep.length===fresh.members.length)return;
 const gross=Math.round(fresh.row.minutes*60);
 // A planned task keeps its residual work duration. Capacity errors are explicit.
 const remaining=splitCredit(gross,keep).capacity;
 if(additions.length&&remaining<=0)throw Error('Nessuna capacità residua: rimuovi una quota esistente oppure scegli un’altra sessione.');
 const multiple=keep.length+additions.length>1;
 const composite=fresh.row.continuous||multiple||additions.some(t=>t.noBreak);
 const pending=additions.map(t=>({...t,seconds:t.noBreak&&!multiple?Math.min(t.residual,taskUnitSeconds(t)):composite?t.residual:t.seconds==null?null:Math.min(t.seconds,remaining)}));
 // Never shrink individual estimates silently: reject over-capacity selections.

 splitCredit(gross,[...keep,...pending.map(t=>({...taskNote({...t,id:t.id||'pending-'+t.index}),seconds:t.seconds}))]);
 const identified=[];
 for(const t of pending){guard();const result=await fresh.sync.identify(t);identified.push({...result,seconds:t.seconds,...(t.noBreak&&!multiple&&t.count>1?{portion:true}:{})});}
 guard();
 const mutate=draft=>{
  guard();
  draft.members=draft.members.filter(m=>selected.has(m.path));
  for(const t of identified){
   assertCompatible(plugin,draft,draft.members,t);
   draft.members.push({...taskNote(t),seconds:t.seconds,...(t.portion?{portion:true}:{})});
  }
 };
 if(fresh.internal)await editProspectiveMembers(plugin.daily,fresh.id,fresh.source,fresh.session.id,
  fresh.session.internalBoundary,+sessionBounds(fresh.session).end,mutate,guard);
 else await memberEdit(plugin.daily,fresh.id,fresh.source,update=>update(fresh.session.id,mutate),guard);
}


// The production break picker never opens a note, assigns a task or rewrites
// the interval that has just elapsed. All changes target one future daily row.
const resourceEligible=row=>row?.canonical&&row.planned&&!row.locked&&!row.conflict&&!row.continuous&&
 !membersOf(row).length&&row.actualWorkSeconds===undefined&&row.cycleAttributions===undefined&&
 !(row.linkedNotes||[]).some(taskTarget);
export function resourceReference(plugin,path,heading=''){
 const f=plugin.app.vault.getAbstractFileByPath(path);
 if(!f||f.extension!=='md'||/[\[\]|\r\n#]/.test(path)||/[\[\]|\r\n]/.test(heading)||heading.startsWith('^'))throw Error('Risorsa non disponibile.');
 const cache=plugin.app.metadataCache?.getFileCache?.(f);
 if(heading&&(cache?.headings||[]).filter(h=>h.heading===heading).length!==1)throw Error('La sezione è cambiata o è ambigua.');
 return {path:path+(heading?'#'+heading:''),label:String(cache?.frontmatter?.title||f.basename||f.path).replace(/[\[\]|\r\n]/g,' ')+(heading?' · '+heading.replace(/[\[\]|\r\n]/g,' '):'')};
}
export async function confirmBreakResource(plugin,active,phase,initial,reference,alive=()=>true){
 const guard=()=>{
  const now=Date.now(),live=plugin.active?.(),current=live&&getPhase(live,new Date(now));
  if(!alive()||phase.kind!=='break'||now>=+phase.end||live?.id!==active?.id||current?.kind!=='break'||+current.end!==+phase.end)
   throw Error('La pausa è terminata o è cambiata.');
 };
 guard();
 const current=breakSessionOptions(plugin,active,phase).find(o=>o.key===initial.key);
 if(!current||current.id!==initial.id||current.source!==initial.source||!resourceEligible(current.row))
  throw Error('La pianificazione è cambiata.');
 const note=reference?resourceReference(plugin,reference.path,reference.heading):null;
 await memberEdit(plugin.daily,current.id,current.source,update=>update(current.key,draft=>{
  guard();
  if(!resourceEligible(draft))throw Error('La sessione non è più disponibile.');
  draft.linkedNotes=note?[note]:[];delete draft.resourceOrder;
 }),guard);
}
export function mountBreakResourcePicker(plugin,container,active,phase,stillOpen){
 const status=el(container,'p','Scegli una risorsa per una sessione futura.');
 const choice=el(container,'select');choice.setAttribute('aria-label','Sessione da preparare');
 const search=el(container,'input');search.type='search';search.placeholder='Cerca una nota';search.setAttribute('aria-label','Cerca risorsa');
 const files=el(container,'select');files.setAttribute('aria-label','Risorsa');
 const scope=el(container,'select');scope.setAttribute('aria-label','Sezione della risorsa');
 const save=el(container,'button','Conferma risorsa'),remove=el(container,'button','Rimuovi associazione');
 save.type=remove.type='button';
 const alive=()=>stillOpen()&&container.isConnected;
 let options=[];
 const title=f=>String(plugin.app.metadataCache?.getFileCache?.(f)?.frontmatter?.title||f.basename||f.path);
 const headings=()=>{
  scope.replaceChildren();el(scope,'option','Intero file').value='';
  const f=plugin.app.vault.getAbstractFileByPath(files.value),hs=f?plugin.app.metadataCache?.getFileCache?.(f)?.headings||[]:[];
  for(const h of hs)if(hs.filter(x=>x.heading===h.heading).length===1)el(scope,'option',h.heading).value=h.heading;
  save.disabled=!files.value||!choice.value;remove.disabled=!choice.value;
 };
 const filter=()=>{
  files.replaceChildren();el(files,'option','Scegli una nota').value='';
  const query=search.value.toLowerCase();
  const matches=(plugin.app.vault.getMarkdownFiles?.()||[]).filter(f=>(title(f)+' '+f.path).toLowerCase().includes(query));
  for(const f of matches.slice(0,100))el(files,'option',title(f)+' · '+f.path).value=f.path;
  headings();
 };
 const load=(selected)=>{
  if(!alive())return;
  options=breakSessionOptions(plugin,active,phase).filter(o=>resourceEligible(o.row));
  choice.replaceChildren();
  for(const o of options)el(choice,'option',(o.free?'Senza orario':formatTime(sessionBounds(o.session).start))+' · '+o.row.area+' · '+o.row.minutes+'m').value=o.key;
  if(selected&&options.some(o=>o.key===selected))choice.value=selected;
  status.textContent=options.length?'Risorsa attuale: '+(options.find(o=>o.key===choice.value)?.row.linkedNotes?.map(n=>n.label||n.path).join(', ')||'nessuna'):'Nessuna sessione futura disponibile.';
  filter();
 };
 choice.addEventListener('change',()=>load(choice.value));search.addEventListener('input',filter);files.addEventListener('change',headings);
 const commit=async(clear)=>{
  const initial=options.find(o=>o.key===choice.value);if(!initial||!alive())return;
  save.disabled=remove.disabled=true;
  try{
   await confirmBreakResource(plugin,active,phase,initial,clear?null:{path:files.value,heading:scope.value},alive);
   if(alive()){load(initial.key);status.textContent+=' · salvata';}
  }catch(e){if(alive()){status.textContent=e.message;headings();}}
 };
 save.addEventListener('click',()=>void commit(false));remove.addEventListener('click',()=>void commit(true));
 void plugin.daily.ready.then(()=>load()).catch(e=>{if(alive())status.textContent=e.message;});
}

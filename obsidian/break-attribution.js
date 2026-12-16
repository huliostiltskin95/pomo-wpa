import {observedCycle,validateCycles} from './cycle-attribution.js';
import {withMembers,membersOf} from './shared-sessions.js';
import {sessionBounds,getPhase,mmss} from '../core/tempo-core.js';
import {prepareDailyPlan,replayKey} from './daily-plan.js';
import {canonicalSessionLine} from './canonical-session.js';
import {replaceSessionRows} from './session-edit.js';
import {taskNote} from './task-syntax.js';
import {headingRange} from './heading-associations.js';
import {recordedShares} from './shared-sessions.js';
import {sequenceSnapshot} from './task-sequence.js';

// The exact active break is editable; a cycle never inherits work from an earlier one.
function target(p,active,phase){
 const s=p.state.sessions.find(x=>x.id===active?.id);
 if(!s||s.finished||s.paused||phase?.kind!=='break'||Date.now()>=+phase.end)throw Error('La pausa è terminata.');
 const live=getPhase(s,new Date());
 const bounds=sessionBounds(s);
 if(live.kind!=='break'||+live.start!==+phase.start||+live.end!==+phase.end)throw Error('La pausa è cambiata.');
 const internal=+phase.end!==+bounds.end;
 const id=s.noteBlockId,b=p.daily.bindings[id],row=p.state.history.find(r=>r.registerBlock===id&&r.sessionId===s.id);
 if(!b||!row?.planned||row.locked||row.conflict)throw Error('Attribuzione disponibile per una sessione della daily non bloccata.');
 const raw=b.source.split(/\r?\n/)[row.sourceRow]||'';
 if(!row.canonical&&!/^\s*-\s*@\d/.test(raw))throw Error('Questa sintassi storica non consente l’attribuzione per ciclo.');
 const cycleMode=internal||!row.canonical||row.cycleAttributions!==undefined||+getPhase(s,bounds.start).end<+phase.start;
 const cycleEnd=+phase.start,saved=row.cycleAttributions?.find(c=>c.end===cycleEnd);
 const observed=observedCycle(s,cycleEnd);
 const work=cycleMode?(saved?.work??observed.work):Math.min(Math.round(row.minutes*60),Math.max(0,Math.floor(s.actualSeconds||0)));
 if(!work)throw Error('Nessun tempo di lavoro effettivo registrato.');
 return {session:s,row,id,source:b.source,work,cycleMode,cycleEnd,saved,observed};
}
export function attributionSnapshot(p,active,phase){
 p.record?.();
 const result=target(p,active,phase),{row,session,work}=result;
 const members=result.cycleMode?(result.saved?.tasks??result.observed.tasks).map(t=>({...t,actualSeconds:t.seconds})):row.actualWorkSeconds!==undefined?row.members||[]:row.continuous?sequenceSnapshot(session,row.members||[],work):[];
 const links=result.cycleMode&&result.saved?(result.saved.note?[result.saved.note]:[]):row.linkedNotes||[];
 return {...result,members,links};
}
const key=t=>t.path+'#'+(t.id?'^'+t.id:'line-'+t.index);
function guardFor(phase,alive){return ()=>{if(!alive()||Date.now()>=+phase.end)throw Error('La pausa è terminata.');};}
async function resolveNote(p,source,input){
 const value=input.trim().replace(/^\[\[|\]\]$/g,'');
 if(!value)return [];
 const [ref,alias]=value.split('|');
 if(/[\[\]\r\n]/.test(value)||value.split('|').length>2)throw Error('Riferimento non valido.');
 const at=ref.indexOf('#'),path=at<0?ref:ref.slice(0,at),heading=at<0?'':ref.slice(at+1);
 const file=p.app.metadataCache?.getFirstLinkpathDest?.(path,source)||p.app.vault.getAbstractFileByPath(path)||p.app.vault.getAbstractFileByPath(path+'.md');
 if(file?.extension!=='md')throw Error('Nota non trovata: '+path);
 if(at>=0){if(!heading||heading.startsWith('^'))throw Error('Indica un heading della nota.');headingRange(await p.daily.readMarkdown(file),heading);}
 const title=p.app.metadataCache?.getFileCache(file)?.frontmatter?.title;
 return [{path:file.path+(heading?'#'+heading:''),label:alias||[typeof title==='string'&&title.trim()?title:file.basename,heading].filter(Boolean).join(' · ')}];
}
export async function saveBreakAttribution(p,active,phase,initial,selection,alive=()=>true){
 const guard=guardFor(phase,alive);guard();
 p.record?.();
 const fresh=target(p,active,phase);
 if(fresh.id!==initial.id||fresh.row.sessionId!==initial.row.sessionId||fresh.source!==initial.source||fresh.work!==initial.work)throw Error('Il consuntivo è cambiato. Riapri il pannello.');
 const b=p.daily.bindings[fresh.id],work=fresh.work;
 const links=selection.note===undefined?(fresh.cycleMode&&fresh.saved?(fresh.saved.note?[fresh.saved.note]:[]):fresh.row.linkedNotes||[]):await resolveNote(p,b.path,selection.note);
 if(links.length>1)throw Error('Scegli un solo riferimento di nota per il tempo residuo.');
 const entries=selection.tasks||[],seen=new Set();let sum=0;
 for(const entry of entries){
  if(!Number.isSafeInteger(entry.seconds)||entry.seconds<=0)throw Error('Indica una durata effettiva positiva in secondi.');
  const id=entry.member?.path||key(entry.task);
  if(seen.has(id))throw Error('Task duplicata.');
  seen.add(id);sum+=entry.seconds;
 }
 if(sum>work)throw Error('Il tempo attribuito supera il lavoro effettivo registrato.');
 const members=[];
 for(const entry of entries){
  guard();let note;
  if(entry.member){
   const old=[...(fresh.row.members||[]),...(fresh.saved?.tasks||[]),...fresh.observed.tasks].find(m=>m.path===entry.member.path);
   if(!old)throw Error('Associazione modificata. Riapri il pannello.');
   note={path:old.path,label:old.label};
  }else{
   const t=(await p.taskSync.refreshTask(entry.task)).task;
   if(t.line!==entry.task.line)throw Error('La task è cambiata. Riapri il pannello.');
   if(t.area&&t.area.toLowerCase()!==fresh.row.area.toLowerCase())throw Error('La task appartiene a un’altra area.');
   // A task already checked off may legitimately be attributed afterwards.
   const identified=await p.taskSync.identify({...t,actionable:true});
   const n=taskNote(identified);note={path:n.path,label:n.label};
  }
  members.push({...note,seconds:entry.seconds,actualSeconds:entry.seconds});
 }
 guard();
 return p.daily.queue(async()=>{
  guard();
  const current=target(p,active,phase),binding=p.daily.bindings[current.id];
  if(current.source!==initial.source||current.work!==work)throw Error('Il consuntivo è cambiato. Riapri il pannello.');
  const ctx=await p.daily.context(binding.path);
  if(ctx?.block.source!==binding.source)throw Error('La daily è cambiata.');
  const rows=p.state.history.filter(r=>r.registerBlock===current.id),sessions=p.state.sessions;
  let draft={...current.row,members,linkedNotes:links,actualWorkSeconds:work};
  // Do not change pause policy, even for newly attributed ! tasks.
  let line;
  if(current.cycleMode){
   const cycle={end:current.cycleEnd,work,tasks:members.map(m=>({path:m.path,label:m.label,seconds:m.actualSeconds})),note:links[0]||null};
   const cycles=[...(current.row.cycleAttributions||[]).filter(c=>c.end!==cycle.end),cycle].sort((a,b)=>a.end-b.end);
   validateCycles(cycles,Math.floor(current.session.actualSeconds||0));
   draft={...current.row,members:membersOf(current.row),cycleAttributions:cycles};
   // Preserve the exact timer syntax for an explicit multi-cycle row.
   const raw=binding.source.split(/\r?\n/)[draft.sourceRow];
   const alone=rows.filter(r=>r.sourceRow===draft.sourceRow).length===1;
   if(!alone&&!draft.canonical)throw Error('Riga storica condivisa non modificabile.');
   line=alone?withMembers(raw,draft.sessionId,draft.members,draft.locked,draft.continuous,draft.pauseMode,draft.actualWorkSeconds,cycles):canonicalSessionLine(draft,current.session,binding.date);
  }else{recordedShares(draft,Math.round(draft.minutes*60));line=canonicalSessionLine(draft,current.session,binding.date);}
  const source=replaceSessionRows(binding,rows,sessions,new Map([[draft.sessionId,[line]]]));
  const plan=prepareDailyPlan({source,date:binding.date,blockId:current.id,state:p.state,previousSource:binding.source,protectedBlockIds:p.daily.protectedBlocks(current.id),deferRegisterProtection:true});
  const replacement=plan.sessions.find(s=>s.id===current.session.id);
  if(plan.records.length!==rows.length||!replacement||+sessionBounds(replacement).start!==+sessionBounds(current.session).start||+sessionBounds(replacement).end!==+sessionBounds(current.session).end||replacement.breakEnabled!==current.session.breakEnabled||replacement.workMinutes!==current.session.workMinutes||replacement.customBreakMinutes!==current.session.customBreakMinutes)throw Error('La modifica altererebbe la sessione o il timer.');
  guard();await p.daily.commit({...ctx,...plan,protectRegisterReplay:true,preserveRegisterHistory:true,registerEdit:{kind:'attribution',id:current.session.id,parts:[current.session.id],before:replayKey(current.row),work,until:+phase.end},originalSource:binding.source,preserveSource:true});
 });
}
const el=(parent,tag,text)=>{const n=parent.ownerDocument.createElement(tag);if(text!==undefined)n.textContent=text;parent.appendChild(n);return n;};
export async function mountBreakAttribution(p,container,active,phase,alive){
 const status=el(container,'p','Verifica del consuntivo…');
 try{
  let initial=attributionSnapshot(p,active,phase);
  const choices=new Map(),selected=new Map();
  for(const m of [...new Map([...(initial.row.members||[]),...initial.members].map(m=>[m.path,m])).values()]){
   const actual=initial.members.find(x=>x.path===m.path)?.actualSeconds??0;
   choices.set(m.path,{member:m,label:m.label,seconds:actual});
   // Keep existing associations selected; unknown work must be confirmed or explicitly removed.
   if(!initial.cycleMode||actual>0)selected.set(m.path,{member:m,seconds:actual});
  }
  const tasks=[];
  for(const file of p.app.vault.getMarkdownFiles()){
   if(!alive())return;
   const md=await p.daily.readMarkdown(file);
   const title=p.app.metadataCache?.getFileCache(file)?.frontmatter?.title||file.basename;
   for(const t of p.taskSync.index(file.path,md))if(!t.error&&(!t.area||t.area.toLowerCase()===initial.row.area.toLowerCase()))tasks.push({task:t,label:t.title+' · '+title});
  }
  if(!alive())return;
  for(const t of tasks){const k=key(t.task);if(!choices.has(k))choices.set(k,t);}
  status.textContent=(initial.cycleMode?'Lavoro dall’ultima pausa: ':'Lavoro registrato: ')+mmss(initial.work)+' · '+initial.row.area;
  const note=el(container,'input');note.type='text';note.setAttribute('aria-label','Nota o heading di riferimento');
  note.placeholder='Nota#Heading (facoltativo)';note.value=initial.links[0]?.path||'';
  const originalNote=note.value;
  el(container,'small','Il riferimento riceve solo il tempo residuo; senza riferimento il residuo resta non attribuito. Le quote non rilevate richiedono una conferma esplicita.');
  const search=el(container,'input');search.type='search';search.placeholder='Cerca task, anche completate';search.setAttribute('aria-label','Cerca task svolte');
  const list=el(container,'div'),summary=el(container,'p'),save=el(container,'button','Salva attribuzione');save.type='button';
  const redraw=()=>{
   list.replaceChildren();
   const q=search.value.toLowerCase();
   const keys=[...new Set([...selected.keys(),...[...choices].filter(([,t])=>t.label.toLowerCase().includes(q)).slice(0,30).map(([k])=>k)])];
   for(const k of keys){
    const t=choices.get(k),row=el(list,'label'),check=el(row,'input');check.type='checkbox';check.checked=selected.has(k);
    el(row,'span',t.label);
    const input=el(row,'input');input.type='number';input.min='1';input.max=String(initial.work);input.step='1';input.placeholder='secondi';input.setAttribute('aria-label','Secondi effettivi: '+t.label);input.value=String(selected.get(k)?.seconds??t.seconds??'');input.disabled=!check.checked;
    check.addEventListener('change',()=>{if(check.checked){selected.set(k,{...t,seconds:Number(input.value)||0});input.disabled=false;}else{selected.delete(k);input.disabled=true;}total();});
    input.addEventListener('input',()=>{if(selected.has(k))selected.get(k).seconds=Number(input.value);total();});
   }
   total();
  };
  const total=()=>{
   const sum=[...selected.values()].reduce((n,t)=>n+t.seconds,0);
   summary.textContent='Attribuiti '+mmss(sum)+' / '+mmss(initial.work)+' · residuo '+mmss(Math.max(0,initial.work-sum))+' · quote in secondi (60 s = 1 min)';
   save.disabled=sum>initial.work||[...selected.values()].some(t=>!Number.isSafeInteger(t.seconds)||t.seconds<=0);
  };
  search.addEventListener('input',redraw);
  save.addEventListener('click',async()=>{
   if(!alive()||save.disabled)return;
   save.disabled=true;
   try{
    await saveBreakAttribution(p,active,phase,initial,{note:note.value===originalNote?undefined:note.value,tasks:[...selected.values()]},alive);
    if(alive()){container.replaceChildren();await mountBreakAttribution(p,container,active,phase,alive);}
   }catch(e){if(alive()){status.textContent=e.message;total();}}
  });
  redraw();
 }catch(e){if(alive())status.textContent=e.message;}
}

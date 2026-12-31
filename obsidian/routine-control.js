import {Notice} from 'obsidian';
import {localDateString,sessionBounds} from '../core/tempo-core.js';
import {resolveRoutine,routineSource,advanceRoutine,measuredMs} from './native-routine.js';

const keyOf=s=>JSON.stringify([s.noteBlockId,s.id,s.timerStartedAt,s.nativeRoutine.path]);
const sameRun=(a,b)=>a?.path===b?.path&&a?.at===b?.at&&a?.results.length===b?.results.length&&
 a?.elapsed===b?.elapsed&&a?.pause===b?.pause&&a?.end===b?.end;
const focused=(run,steps)=>steps[run.results.length];

export class RoutineControl {
 constructor(plugin){
  this.plugin=plugin;
  this.running=null;
  this.pending=null;
  this.alerts=new Map();
 }
 current(session){
  return session?.nativeRoutine&&this.running?.key===keyOf(session)&&
   this.running?.checkpoint===JSON.stringify(session.nativeRoutine)?this.running:null;
 }
 async review(path){
  const daily=this.plugin.daily;
  // A note can supply the same sequence to many scheduled slots.
  const resolved=new Map();
  for(const [id,b] of Object.entries(daily.bindings)){
   const records=this.plugin.state.history.filter(r=>r.registerBlock===id&&r.nativeRoutine&&r.planned);
   for(const row of records){
    const target=row.nativeRoutine.path;
    const link=JSON.stringify([b.path,target]);
    if(!resolved.has(link))resolved.set(link,resolveRoutine(daily,target,b.path));
    const model=await resolved.get(link);
    if(path&&model&&model.file!==path)continue;
    const key=b.path+'#'+row.sourceRow;
    const slot=this.plugin.state.sessions.find(s=>s.id===row.sessionId);
    if(!model){this.warn(key,target+': routine non trovata. Verifica la daily.');continue;}
    const old=row.nativeRoutine.seconds;
    const planned=slot?Math.round((+sessionBounds(slot).end-+sessionBounds(slot).start)/1000):old;
    const revised=model.seconds+(row.nativeRoutine.extended||0);
    if(row.nativeRoutine.at||old===model.seconds||planned===revised){this.alerts.delete(key);continue;}
    const seconds=revised-planned;
    const delta=Math.abs(seconds),unit=delta%60===0?delta/60+' min':delta+' s';
    const label=b.path+' · '+target+' · '+(seconds>0?'+':'−')+unit;
    if(!slot){this.warn(key,label+' · Verifica la durata della voce da programmare.');continue;}
    const end=+sessionBounds(slot).end+seconds*1000;
    let cursor=end;
    const conflicts=[];
    for(const s of this.plugin.state.sessions.filter(s=>s.id!==slot.id&&!s.finished&&!s.dailyRetired&&!s.manualSuperseded&&
        +sessionBounds(s).start>=+sessionBounds(slot).end).sort((a,b)=>+sessionBounds(a).start-+sessionBounds(b).start)){
     const bounds=sessionBounds(s);
     if(+bounds.start>=cursor)break;
     conflicts.push(s.area+' '+s.start+' → '+new Date(cursor).toLocaleTimeString('it-IT')+
       ' (sovrapposizione '+Math.ceil((cursor-+bounds.start)/1000)+' s)');
     cursor+=+bounds.end-+bounds.start;
    }
    this.warn(key,label+' · Fine prevista '+new Date(end).toLocaleTimeString('it-IT')+
     (conflicts.length?'. Riprogramma nella daily: '+conflicts.join(', '):'. Nessun posticipo necessario.'));
   }
  }
 }
 warn(key,message){
  if(this.alerts.get(key)===message)return;
  this.alerts.set(key,message);
  new Notice('TEMPVS: '+message,12000);
 }
 view(s){
  const live=this.current(s);
  if(!live)return null;
  const {run,steps}=live,task=focused(run,steps);
  if(!task)return null;
  const remaining=Math.ceil((task.seconds*1000-run.elapsed)/1000);
  return {task,remaining,index:run.results.length,total:steps.length,paused:run.paused,
   next:steps[run.results.length+1]?.label,token:live.key+':'+run.results.length};
 }
 tick(s,now){
  if(this.pending||this.plugin.daily?.applying||this.plugin.daily?.indexing||this.plugin.clockStopped)return;
  const live=this.current(s);
  if(!live){
   if(!s?.nativeRoutine||this.blocked===keyOf(s))return;
   // Capture the lower bound before the plugin advances its shared tick.
   const observed=this.plugin.lastTick;
   const from=now-observed<=15000?Math.max(+sessionBounds(s).start,observed):now;
   this.perform(s,'start',now,undefined,from);
   return;
  }
  if(now<=live.run.at||this.blocked===keyOf(s))return;
  // An intentional pause can be resumed on the same day. An abandoned
  // pause must not hold subsequent days hostage or extend every second.
  const end=sessionBounds(s).end;
  if(live.run.paused&&now>=+end&&localDateString(new Date(now))!==localDateString(end)){
   this.perform(s,'expire',now);return;
  }
  const next=advanceRoutine(live.run,live.steps,now);
  if(next.results.length!==live.run.results.length){
   this.perform(s,'tick',now);
  }else{
   live.run=next;
   s.actualSeconds=measuredMs(next)/1000;
   this.plugin.dirty=true;
  }
 }
 perform(s,action,now=Date.now(),expected,from=now){
  if(!s?.nativeRoutine||this.plugin.clockStopped)return;
  if(this.pending)return this.pending;
  this.pending=this.plugin.daily.queue(()=>this.update(s,action,now,expected,from))
   .catch(error=>{
    this.blocked=keyOf(s);
    this.warn(this.blocked,error.message);
    const current=this.current(s);
    if(current)current.run={...current.run,at:now,paused:true};
    s.paused=true;
   }).finally(()=>{this.pending=null;this.plugin.refresh(true);});
  return this.pending;
 }
 async update(s,action,now,expected,from){
  const p=this.plugin,daily=p.daily,id=s.noteBlockId,b=daily.bindings[id];
  const row=p.state.history.find(r=>r.sessionId===s.id&&r.registerBlock===id);
  if(!b||!row?.planned||!s.nativeRoutine||!sameRun(row.nativeRoutine,s.nativeRoutine)||p.state.sessions.find(t=>t.id===s.id)!==s)
   throw Error('Sessione cambiata: controlla la daily.');
  const key=keyOf(s);
  let live=this.current(s),recover=false;
  if(!live){
   if(!['start','resume','finish'].includes(action))throw Error('Attendi il caricamento della routine.');
   const model=await resolveRoutine(daily,s.nativeRoutine.path,b.path);
   if(!model)throw Error('Blocco routine non trovato.');
   const steps=model.steps;
   if(s.nativeRoutine.seconds!==model.seconds&&
     Math.round((+sessionBounds(s).end-+sessionBounds(s).start)/1000)!==model.seconds+(s.nativeRoutine.extended||0)){
    await this.review(model.file);
    throw Error('Verifica la durata della routine e aggiorna la fascia nella daily prima di avviarla.');
   }
   const stored=s.nativeRoutine;
   if(stored.results.some((r,i)=>steps[i]?.label!==r.label||steps[i]?.seconds!==r.seconds))
    throw Error('Le attività già registrate sono cambiate. Verifica la routine.');
   const run={...stored,at:stored.at??from,paused:!!stored.paused};
   const flags=p.timerFlags[p.timerKey(s)]?.native;
   if(flags?.source===JSON.stringify(stored)&&flags.path===b.path){
    Object.assign(run,flags.run);
   }
   // A previous run reopened after its reserved end must not capture the
   // clock indefinitely or try to extend a historical daily by days.
   // Close at the last observed checkpoint, not at the current wall time.
   // An explicit Finish is also available before the live timer loads.
   recover=!!stored.at&&(now>=+sessionBounds(s).end||action==='finish');
   if(!recover&&stored.at&&!run.paused){
    run.pause+=Math.max(0,now-run.at);
    run.at=now;
   }
   if(!stored.at)run.seconds=model.seconds;
   if(stored.at&&model.seconds!==stored.seconds)
    throw Error('La routine in corso è cambiata. Verifica le attività prima della ripresa.');
   live={steps,key,run};
  }
  if(expected&&expected!==live.key+':'+live.run.results.length)return;
  if(live.run.paused&&!['resume','tick','finish','start','expire'].includes(action))return;
  if(!recover&&!live.run.paused&&action==='resume')return;
  if(action==='start'&&s.nativeRoutine.at&&!live.run.paused&&now<live.run.at)
   throw Error('Orario di ripresa incoerente con la daily.');
  // Only checkpoint observed work. A timer suspended in the background
  // must not complete activities during an unobserved interval.
  const closingStale=recover||action==='expire';
  const next=closingStale
   ?advanceRoutine({...live.run,paused:true},live.steps,live.run.at,'finish')
   :advanceRoutine(live.run,live.steps,now,action);
  if(action==='tick'&&next.at===live.run.at&&!next.end)return;
  const source=routineSource(b,p.state.history.filter(r=>r.registerBlock===id),p.state.sessions,s,next);
  const context=await daily.context(b.path);
  if(context?.block.source!==b.source)throw Error('Daily modificata: rileggo la programmazione.');
  const plan=daily.preparePlan({source,date:b.date,blockId:id,previousSource:b.source,protectedBlockIds:daily.protectedBlocks(id),
   protectRegisterReplay:true,sourceAuthority:true,state:p.state});
  await daily.commit({...context,...plan,originalSource:b.source,preserveSource:true});
  // The protected daily writer can issue a fresh session id on a time edit.
  const saved=p.state.history.find(r=>r.registerBlock===id&&r.sourceRow===row.sourceRow&&r.nativeRoutine?.path===next.path);
  const current=p.state.sessions.find(x=>x.id===saved?.sessionId);
  if(!current?.nativeRoutine||!sameRun(current.nativeRoutine,next))throw Error('Identità della routine cambiata.');
  this.running=next.end?null:{...live,key:keyOf(current),
   checkpoint:JSON.stringify(current.nativeRoutine),run:{...current.nativeRoutine}};
  this.blocked=null;
  current.actualSeconds=measuredMs(next)/1000;
  current.paused=Boolean(next.paused&&!next.end);
  await p.persist();
 }
}

import {activeResource,recordResourceObservation,validateResourceSequence} from './resource-sequence.js';
const valid=n=>Number.isSafeInteger(n)&&n>=0;
const check=(ok,message)=>{if(!ok)throw Error(message);};
// Gross reservation includes productive time and scheduled ordinary breaks.
// Routine time consumes the reservation but does not advance ordinary cadence.
export function createResourceClock({budgetMs,focusMs,breakMs,at}){
 check([budgetMs,focusMs,breakMs,at].every(valid)&&budgetMs>0&&focusMs>0&&Number.isSafeInteger(focusMs+breakMs),'Clock sequenziale non valido.');
 return {version:1,budgetMs,focusMs,breakMs,lastAt:at,remainingMs:budgetMs,cadenceMs:0,waitingMs:0,suspendedMs:0,ordinaryBreakMs:0,unmeasuredMs:0,budgetExhaustedMs:0,cycle:0,serial:0};
}
export function advanceResourceClock(clock,sequence,{to,paused=false,mode='ordinary',task=null,measured=true}){
 validateResourceSequence(sequence);
 check(clock.version===1&&valid(to)&&to>=clock.lastAt&&['ordinary','routine'].includes(mode),'Avanzamento sequenziale non valido.');
 let c={...clock,task:clock.task?{...clock.task}:null},s=sequence,delta=to-c.lastAt;
 c.lastAt=to;
 if(paused){c.suspendedMs+=delta;return {clock:c,sequence:s};}
 const active=activeResource(s);
 if(!active){c.waitingMs+=delta;return {clock:c,sequence:s};}
 c.budgetExhaustedMs+=Math.max(0,delta-c.remainingMs);
 delta=Math.min(delta,c.remainingMs);
 const period=c.focusMs+c.breakMs;
 while(delta>0){
  const ordinary=mode==='ordinary';
  const breaking=ordinary&&c.cadenceMs>=c.focusMs;
  const taskLeft=c.task&&!c.task.hold?Math.max(0,c.task.estimateMs-c.task.elapsedMs):Infinity;
  if(taskLeft===0){c.waitingMs+=delta;break;}
  let span=ordinary?Math.min(delta,(breaking?period:c.focusMs)-c.cadenceMs):delta;
  if(!breaking)span=Math.min(span,taskLeft);
  check(span>0,'Fase sequenziale senza durata.');
  if(breaking)c.ordinaryBreakMs+=span;
  else if(measured){
   const serial=c.serial++;
   s=recordResourceObservation(s,{id:'clock-'+serial,resource:active.path,cycle:c.cycle,ms:span,mode,task:c.task?.path??task});
  }else c.unmeasuredMs+=span;
  if(!breaking&&c.task)c.task.elapsedMs+=span;
  if(ordinary){
   if(c.cadenceMs+span===period)c.cycle++;
   c.cadenceMs=(c.cadenceMs+span)%period;
  }
  c.remainingMs-=span;delta-=span;
 }
 // Budget exhausted is not completion of a resource; the caller must
 // ask for an explicit next action, not silently mark the current link done.
 return {clock:c,sequence:s};
}

export function resourceClockPhase(session,now=new Date()){
 const clock=session.resourceClock;
 const active=activeResource(session.resourceSequence);
 const breaking=active&&clock&&(!clock.task||clock.task.hold||clock.task.elapsedMs<clock.task.estimateMs)&&clock.remainingMs>0&&session.resourceMode!=='routine'&&clock.cadenceMs>=clock.focusMs;
 const period=clock&&clock.focusMs+clock.breakMs;
 const boundary=clock&&(breaking?period-clock.cadenceMs:session.resourceMode==='routine'?clock.remainingMs:clock.focusMs-clock.cadenceMs);
 const awaiting=clock?.task&&!clock.task.hold&&clock.task.elapsedMs>=clock.task.estimateMs;
 const remaining=clock&&!awaiting?Math.min(clock.remainingMs,Math.max(0,boundary)):0;
 const label=!active?'In attesa di una risorsa':clock?.remainingMs===0?'Budget esaurito':breaking?'Pausa':active.label;
 return {kind:breaking?'break':'work',label,remaining:Math.ceil(remaining/1000),progress:clock?100*(1-clock.remainingMs/clock.budgetMs):0,
  start:new Date(clock?.lastAt??+now),end:new Date(+now+remaining),sessionEnd:new Date(+now+(clock?.remainingMs??0))};
}

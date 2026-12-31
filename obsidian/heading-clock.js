import {getPhase,sessionBounds} from '../core/tempo-core.js';

export function remainingHeadingBudget(session,at){
 const bounds=sessionBounds(session);
 let cursor=Math.max(at,+bounds.start),seconds=0;
 while(cursor<+bounds.end){
  const phase=getPhase(session,new Date(cursor)),end=Math.min(+bounds.end,+phase.end);
  if(end<=cursor)break;
  if(phase.kind==='work')seconds+=(end-cursor)/1000;
  cursor=end;
 }
 return Math.round(seconds);
}
export function createHeadingClock(session,at,budget){
 const cursor=Math.max(+sessionBounds(session).start,at);
 return {cursor,lastAt:cursor,budget,allocated:0,history:[],breakMs:0,keys:[],next:[],current:null,
  elapsed:0,actual:0,hold:false,suspendedMs:0,waitingMs:0,doneAt:null};
}
export function selectHeadingSegment(clock,segment){
 if(clock.current){
  clock.allocated-=Math.max(0,clock.current.seconds-clock.elapsed);
  clock.history.push({...clock.current,elapsed:clock.elapsed,actual:clock.actual});
 }
 clock.current=segment?{key:segment.key,label:segment.label,path:segment.path,seconds:segment.seconds,mode:segment.mode}:null;
 clock.elapsed=0;clock.actual=0;clock.hold=false;
 if(segment){clock.keys.push(segment.key);clock.allocated+=segment.seconds;}
}
const expired=x=>Boolean(x.current&&x.elapsed>=x.current.seconds);
function clockPhase(session,x){
 const cursor=expired(x)?Math.max(+sessionBounds(session).start,x.cursor-1):x.cursor;
 return getPhase(session,new Date(cursor));
}
function observe(session,x,phase,seconds){
 session.actualSeconds=(session.actualSeconds||0)+seconds;
 const cycles=session.observedCycles??={};
 const cycle=cycles[+phase.end]??={work:0,tasks:{}};
 cycle.work+=seconds;
 if(!x.current)return;
 const {path,label}=x.current;
 const task=cycle.tasks[path]??={path,label:'⌚ '+label,seconds:0};
 task.seconds+=seconds;x.actual+=seconds;
}
// The cursor follows the original parser schedule. Manual suspension, the
// decision at zero and overtime shift its wall-clock position independently.
export function advanceHeadingClock(session,to,measured=true){
 const x=session.headingTimer,end=+sessionBounds(session).end;
 if(!x||x.doneAt||to<=x.lastAt)return;
 let left=to-x.lastAt;
 while(left>0){
  if(session.paused){x.suspendedMs+=left;x.lastAt+=left;return;}
  if(x.cursor>=end&&!expired(x)){x.doneAt=x.lastAt;return;}
  const phase=clockPhase(session,x);
  if(expired(x)){
   if(x.hold){x.elapsed+=left/1000;if(measured)observe(session,x,phase,left/1000);}
   else x.waitingMs+=left;
   x.lastAt+=left;return;
  }
  let span=Math.min(left,+phase.end-x.cursor);
  const working=phase.kind==='work';
  if(working&&x.current)span=Math.min(span,Math.max(1,Math.round((x.current.seconds-x.elapsed)*1000)));
  if(span<=0)throw Error('Intervallo TEMPVS privo di durata.');
  if(working){
   if(measured)observe(session,x,phase,span/1000);
   if(x.current)x.elapsed=Math.min(x.current.seconds,Math.round(x.elapsed*1000+span)/1000);
  }
  if(!working)x.breakMs+=span;
  x.cursor+=span;x.lastAt+=span;left-=span;
 }
 if(x.cursor>=end&&!expired(x))x.doneAt=x.lastAt;
}
export function headingClockView(session,now=Date.now()){
 if(!session?.headingTimer)return null;
 const x={...session.headingTimer};
 advanceHeadingClock({...session,headingTimer:x},now,false);
 const {start,end}=sessionBounds(session);
 const phase=clockPhase(session,x);
 const instant=x.doneAt||Math.max(x.lastAt,now);
 const offset=instant-x.cursor;
 const forecastEnd=+end+offset;
 const remaining=Math.max(0,(x.current?.seconds||0)-x.elapsed);
 return {current:x.current,next:x.next,elapsed:x.actual,remaining,overrun:Math.max(0,x.elapsed-(x.current?.seconds||0)),
  awaiting:expired(x)&&!x.hold,hold:x.hold,elapsedSeconds:(instant-start)/1000,productiveSeconds:session.actualSeconds||0,
  plannedSeconds:(end-start)/1000,plannedEnd:+end,forecastEnd,suspendedSeconds:x.suspendedMs/1000,
  phase:{...phase,start:new Date(+phase.start+offset),end:new Date(+phase.end+offset),sessionEnd:new Date(forecastEnd),
   totalRemaining:Math.max(0,Math.ceil((end-x.cursor)/1000))}};
}

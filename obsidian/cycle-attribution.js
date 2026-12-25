import {getPhase,sessionBounds} from '../core/tempo-core.js';
import {advanceSequence} from './task-sequence.js';

// Observation is scoped to the focus phase, not inferred from the planned
// duration. The key is its end (the following break's start).
export function observeCycleWork(s,from,to,maxGap=15000,isDone=()=>false){
 if(to<=from||s.paused||s.finished)return 0;
 const measured=to-from<=maxGap;
 if(!measured&&!s.continuous)return 0;
 const b=sessionBounds(s);let cursor=Math.max(from,+b.start),end=Math.min(to,+b.end),total=0;
 while(cursor<end){
  const phase=getPhase(s,new Date(cursor)),next=Math.min(end,+phase.end);
  if(next<=cursor)break;
  if(phase.kind==='work'){
   const seconds=(next-cursor)/1000,key=String(+phase.end);
   if(!measured){advanceSequence(s,seconds,isDone,false);cursor=next;continue;}
   const observed=s.observedCycles??={};
   const cycle=observed[key]??={work:0,tasks:{}};
   cycle.work+=seconds;total+=seconds;
   if(s.continuous){
    const before=s.sequenceState?.credited?.slice()||[];
    const beforePaths=s.sequenceState?.paths?.slice()||[];
    advanceSequence(s,seconds,isDone);
    for(const [i,m] of (s.members||[]).entries()){
     const raw=s.sequenceState?.credited?.[i]||0,previous=beforePaths[i]===m.path?before[i]||0:0;
     const delta=Math.max(0,raw-previous);
     if(delta>0){
      const t=cycle.tasks[m.path]??={path:m.path,label:m.label,seconds:0};t.seconds+=delta;
     }
    }
   }
  }
  cursor=next;
 }
 return total;
}
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const ref=n=>n&&typeof n.path==='string'&&n.path.length>0&&!/[\[\]|\r\n]/.test(n.path)&&typeof n.label==='string';
// A measured heading session keeps its original reservation in the daily row.
export function headingTiming(cycles){
 return cycles?.[0]?.headingTiming;
}
export function validateCycles(cycles,gross){
 if(!Array.isArray(cycles))throw Error('Consuntivi dei cicli non validi.');
 let total=0;const keys=new Set();
 for(const c of cycles){
  if(!c||!integer(c.end)||keys.has(c.end)||!integer(c.work)||!Array.isArray(c.tasks)||c.note!==null&&!ref(c.note))throw Error('Consuntivo di ciclo non valido.');
  if(c.headingTiming!==undefined){
   const t=c.headingTiming;
   if(c!==cycles[0]||!t||!['wallMs','suspendedMs','waitingMs','breakMs','budget'].every(k=>Number.isFinite(t[k])&&t[k]>=0)||
      !Array.isArray(t.segments)||!t.segments.every(segment=>segment&&typeof segment.label==='string'&&
        (segment.mode===undefined||segment.mode==='ordinary'||segment.mode==='routine')&&
       [segment.seconds,segment.elapsed,segment.actual].every(n=>Number.isFinite(n)&&n>=0)))
    throw Error('Tempi della sessione con heading non validi.');
  }
  keys.add(c.end);total+=c.work;
  const seen=new Set();let sum=0;
  for(const t of c.tasks){
   if(!ref(t)||!/#\^[\w-]+$/.test(t.path)||!integer(t.seconds)||t.seconds===0||seen.has(t.path))throw Error('Quota di task non valida nel ciclo.');
   seen.add(t.path);sum+=t.seconds;
  }
  if(sum>c.work)throw Error('Le quote superano il lavoro del ciclo.');
 }
 if(total>gross)throw Error('I consuntivi dei cicli superano la durata registrata.');
 return total;
}
export function encodeCycles(cycles){validateCycles(cycles,Number.MAX_SAFE_INTEGER);return encodeURIComponent(JSON.stringify(cycles));}
export function decodeCycles(value){let result;try{result=JSON.parse(decodeURIComponent(value));}catch{throw Error('Consuntivi dei cicli non leggibili.');}validateCycles(result,Number.MAX_SAFE_INTEGER);return result;}
// Correct floating-point noise at exact millisecond boundaries without rounding real fractions up.
const wholeSeconds=n=>Math.floor(Math.round((n||0)*1000)/1000);
export function observedCycle(s,end){
 const c=s.observedCycles?.[String(end)],work=Math.max(0,wholeSeconds(c?.work));
 let left=work;const tasks=[];
 for(const t of Object.values(c?.tasks||{})){
  const seconds=Math.min(left,Math.max(0,wholeSeconds(t.seconds)));left-=seconds;
  if(seconds)tasks.push({path:t.path,label:t.label,seconds});
 }
 return {end,work,tasks};
}
export function finalizeCycles(row,s,gross){
 const cycles=(row.cycleAttributions||[]).map(c=>({...c,tasks:c.tasks.map(t=>({...t}))}));
 const saved=validateCycles(cycles,gross),observed=Math.max(saved,Math.min(gross,Math.max(0,wholeSeconds(s?.actualSeconds))));
 let left=observed-saved;
 for(const end of Object.keys(s?.observedCycles||{}).map(Number).sort((a,b)=>a-b)){
  if(cycles.some(c=>c.end===end)||!left)continue;
  const c=observedCycle(s,end),work=Math.min(left,c.work);
  if(!work)continue;
  let capacity=work;
  const tasks=c.tasks.flatMap(t=>{const seconds=Math.min(capacity,t.seconds);capacity-=seconds;return seconds?[{...t,seconds}]:[];});
  cycles.push({end,work,tasks,note:row.linkedNotes?.length===1?row.linkedNotes[0]:null});
  left-=work;
 }
 cycles.sort((a,b)=>a.end-b.end);validateCycles(cycles,observed);
 return {cycles,work:observed};
}
export function cycleShares(row,gross){
 const work=row.actualWorkSeconds??gross;
 if(!integer(work)||work>gross)throw Error('Consuntivo di lavoro non valido.');
 validateCycles(row.cycleAttributions,work);
 const byTask=new Map();let residual=work;
 for(const c of row.cycleAttributions)for(const t of c.tasks){
  const m=byTask.get(t.path)||{path:t.path,label:t.label,share:0};
  m.share+=t.seconds;residual-=t.seconds;byTask.set(t.path,m);
 }
 return {shares:[...byTask.values()],residual};
}
export function cycleFileCredits(row,gross){
 const {shares}=cycleShares(row,gross);
 // Heading timers credit their enclosing resource.
 // Individual routine shares are accounted for separately.
 if(headingTiming(row.cycleAttributions)&&
    row.linkedNotes?.length===1&&
    row.linkedNotes[0].path.includes('#')&&
    !row.linkedNotes[0].path.includes('#^')){
  const seconds=row.actualWorkSeconds??gross;
  return seconds?[{path:row.linkedNotes[0].path,seconds}]:[];
 }
 const out=shares.map(t=>({path:t.path,seconds:t.share}));
 for(const c of row.cycleAttributions){
  const remainder=c.work-c.tasks.reduce((n,t)=>n+t.seconds,0);
  if(c.note&&remainder)out.push({path:c.note.path,seconds:remainder});
 }
 return out;
}

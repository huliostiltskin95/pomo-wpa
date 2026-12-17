// The session clock supplies work-phase time. The task countdown advances
// even across unobserved gaps, while credited work remains measured only.
function state(s){
 const m=s.members||[];
 const x=s.sequenceState;
 const paths=m.map(t=>t.path);
 if(x&&Array.isArray(x.credited)&&x.credited.length===m.length&&x.credited.every(n=>Number.isFinite(n)&&n>=0)&&
    JSON.stringify(x.paths)===JSON.stringify(paths)&&Number.isInteger(x.index)&&x.index>=0&&x.index<=m.length){
  if(x.elapsed!==undefined&&(!Array.isArray(x.elapsed)||x.elapsed.length!==m.length||x.elapsed.some((n,i)=>!Number.isFinite(n)||n<x.credited[i])))delete x.elapsed;
  return x;
 }
 return s.sequenceState={index:0,credited:m.map(()=>0),paths,hold:false};
}
function settle(s,x,isDone=()=>false){
 const m=s.members||[];
 while(x.index<m.length){
  if(isDone(m[x.index])){x.index++;x.hold=false;continue;}
  if(x.hold||(x.elapsed||x.credited)[x.index]<(m[x.index].seconds??0))break;
  x.index++;
 }
}
export function skipCompletedSequence(s,isDone){
 if(!s.continuous)return false;
 const x=state(s),before=x.index;settle(s,x,isDone);return before!==x.index;
}
export function remainingSequenceWork(s,isDone=()=>false){
 const x=state(s);
 return (s.members||[]).slice(x.index).reduce((sum,m,i)=>sum+(isDone(m)?0:Math.max(0,(m.seconds??0)-((x.elapsed||x.credited)[x.index+i]||0))),0);
}
export function advanceSequence(s,seconds,isDone=()=>false,credit=true){
 if(!s.continuous||!Number.isFinite(seconds)||seconds<=0)return;
 const x=state(s),m=s.members||[];
 settle(s,x,isDone);
 while(seconds>0&&x.index<m.length){
  const n=x.hold?seconds:Math.min(seconds,Math.max(0,(m[x.index].seconds??0)-(x.elapsed||x.credited)[x.index]));
  if(!credit&&!x.elapsed)x.elapsed=x.credited.slice();
  if(x.elapsed)x.elapsed[x.index]+=n;
  if(credit)x.credited[x.index]+=n;
  seconds-=n;
  if(x.hold)break;
  settle(s,x,isDone);
 }
}
export function sequenceView(s){
 const x=state(s),m=s.members||[];
 settle(s,x);
 return {current:m[x.index],next:m.slice(x.index+1),hold:x.hold,remaining:Math.max(0,(m[x.index]?.seconds??0)-((x.elapsed||x.credited)[x.index]??0)),overrun:Math.max(0,((x.elapsed||x.credited)[x.index]??0)-(m[x.index]?.seconds??0))};
}
export function sequenceNext(s){
 const x=state(s);x.index=Math.min((s.members||[]).length,x.index+1);x.hold=false;settle(s,x);
}
export function sequenceHold(s){
 const x=state(s);x.hold=!x.hold;settle(s,x);
}
export function sequenceSnapshot(s,members,gross){
 let left=gross;
 return members.map((m,i)=>{
  const raw=s?.sequenceState?.paths?.[i]===m.path?s.sequenceState.credited?.[i]:undefined;
  const n=Math.min(left,Number.isFinite(raw)?Math.max(0,Math.floor(raw)):0);left-=n;
  return {...m,actualSeconds:n};
 });
}

// The single session clock supplies observed work seconds. A sequence does
// not start, pause or own a second timer. Nothing changes task completion.
function state(s){
 const m=s.members||[];
 const x=s.sequenceState;
 const paths=m.map(t=>t.path);
 if(x&&Array.isArray(x.credited)&&x.credited.length===m.length&&x.credited.every(n=>Number.isFinite(n)&&n>=0)&&
    JSON.stringify(x.paths)===JSON.stringify(paths)&&Number.isInteger(x.index)&&x.index>=0&&x.index<=m.length)return x;
 return s.sequenceState={index:0,credited:m.map(()=>0),paths,hold:false};
}
function settle(s,x){
 const m=s.members||[];
 while(!x.hold&&x.index<m.length&&x.credited[x.index]>=(m[x.index].seconds??0))x.index++;
}
export function advanceSequence(s,seconds){
 if(!s.continuous||!Number.isFinite(seconds)||seconds<=0)return;
 const x=state(s),m=s.members||[];
 settle(s,x);
 while(seconds>0&&x.index<m.length){
  const n=x.hold?seconds:Math.min(seconds,Math.max(0,(m[x.index].seconds??0)-x.credited[x.index]));
  x.credited[x.index]+=n;seconds-=n;
  if(x.hold)break;
  settle(s,x);
 }
}
export function sequenceView(s){
 const x=state(s),m=s.members||[];
 settle(s,x);
 return {current:m[x.index],next:m.slice(x.index+1),hold:x.hold,remaining:Math.max(0,(m[x.index]?.seconds??0)-(x.credited[x.index]??0))};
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

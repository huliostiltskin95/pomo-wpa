// Scheduling uses whole reserved intervals, including breaks. The source order
// is the tie breaker for equally suitable activities.
import {formatTime,sessionBounds} from '../core/tempo-core.js';
import {membersOf,primaryNote,splitCredit,distributeParts} from './shared-sessions.js';
import {editable,dayRecords,liveTask,sessionLine,replaceSessionRows} from './session-edit.js';
import {prepareDailyPlan} from './daily-plan.js';
import {matchCalendarEntry} from './plain-syntax.js';

function activity(row,gross,resolve){
 const weights=new Map();
 const add=(path,seconds)=>{
  if(!path||!seconds)return;
  const file=resolve(path.split('#')[0]).toLowerCase().replace(/\.md$/,'');
  weights.set(file,(weights.get(file)||0)+seconds);
 };
 const {shares,residual}=splitCredit(gross,membersOf(row));
 for(const m of shares)add(m.path,m.share);
 add(primaryNote(row)?.path,residual);
 if(!weights.size)return ['@'+row.area];
 const max=Math.max(...weights.values());
 return [...weights].filter(([,v])=>v>=max/2).map(([k])=>k).sort();
}
function intersection(a,b){return a.some(x=>b.includes(x));}
function mustPrecede(a,b){return intersection(a.ids,b.deps);}
function advance(streak,item){
 return new Map(item.keys.map(key=>[key,(streak.get(key)||0)+item.ms]));
}
function over(streak,item,limit){
 return Math.max(0,...item.keys.map(key=>Math.min(item.ms,(streak.get(key)||0)+item.ms-limit)));
}
function rank(streak,item,limit){return over(streak,item,limit);}
export function alternate(items,limit=3600000){
 const sorted=[...items].sort((a,b)=>a.start-b.start);
 let best;
 // Try keeping a contiguous alternative block and returning to the earliest
 // pending activity. Pick the lower excess, then the smaller displacement.
 for(const batch of [true,false]){
  const placed=[];let streak=new Map(),lastEnd,excess=0,distance=0;
  let batchKeys=null,changes=0,previousKeys=[];
  for(let index=0;index<sorted.length;){
   const first=sorted[index],pool=[first];let end=first.start+first.ms;
   if(!first.fixed)while(index+pool.length<sorted.length){
    const next=sorted[index+pool.length];if(next.fixed||next.start!==end)break;
    pool.push(next);end+=next.ms;
   }
   const count=pool.length;
   let time=first.start;
   if(time!==lastEnd){streak=new Map();previousKeys=[];}
   batchKeys=null;
   while(pool.length){
    // A known predecessor in the same window must be scheduled first.
    const ready=pool.filter(x=>!pool.some(y=>y!==x&&mustPrecede(y,x))&&
     !pool.slice(0,pool.indexOf(x)).some(y=>intersection(y.ids,x.ids)));
    const choices=ready.length?ready:[pool[0]];
    const cost=Math.min(...choices.map(x=>rank(streak,x,limit)));
    const valid=choices.filter(x=>rank(streak,x,limit)===cost);
    let next=valid[0];
    if(next!==pool[0]||batchKeys){
     const similar=batch&&batchKeys&&valid.filter(x=>intersection(batchKeys,x.keys));
     const candidates=similar?.length?similar:valid;
     next=candidates.reduce((a,b)=>b.priority>a.priority?b:a);
     batchKeys=batch&&next!==pool[0]?next.keys:null;
    }
    const spill=over(streak,next,limit);
    if(previousKeys.length&&!intersection(previousKeys,next.keys))changes++;
    placed.push({...next,time,spill});excess+=spill;distance+=Math.abs(next.start-time);
    streak=advance(streak,next);previousKeys=next.keys;
    pool.splice(pool.indexOf(next),1);time+=next.ms;
   }
   lastEnd=time;
   index+=count;
  }
  if(!best||excess<best.excess||excess===best.excess&&(changes<best.changes||changes===best.changes&&distance<best.distance))best={placed,excess,distance,changes};
 }
 // A gap or a fixed appointment can separate the only available alternatives.
 // Exchange equal-length reservations across those boundaries without moving a gap.
 if(best.excess){
  const evaluate=list=>{
   let run=new Map(),end,excess=0;
   for(const item of list){
    if(item.time!==end)run=new Map();
    const spill=over(run,item,limit);excess+=spill;
    run=advance(run,item);end=item.time+item.ms;
   }
   return excess;
  };
  const ordered=list=>list.every((x,i)=>list.slice(i+1).every(y=>!mustPrecede(y,x)&&
   !(intersection(x.ids,y.ids)&&x.start>y.start)));
  const list=best.placed;
  let improved=true;
  while(improved&&best.excess){
   improved=false;
   for(let i=0;i<list.length&&!improved;i++){
    const a=list[i];if(a.fixed)continue;
    for(let j=i+1;j<list.length;j++){
     const b=list[j];if(b.fixed||a.ms!==b.ms||intersection(a.keys,b.keys))continue;
     list[i]={...b,time:a.time};list[j]={...a,time:b.time};
     const excess=evaluate(list);
     if(excess<best.excess&&ordered(list)){best.excess=excess;improved=true;break;}
     list[i]=a;list[j]=b;
    }
   }
  }
  let run=new Map(),end;
  for(const item of list){
   if(item.time!==end)run=new Map();
   item.spill=over(run,item,limit);run=advance(run,item);end=item.time+item.ms;
  }
 }
 return best;
}
function fixedWindows(source,date){
 return source.split(/\r?\n/).flatMap(line=>{
  const match=matchCalendarEntry(line);if(!match)return [];
  const [from,to]=match[1]==='Tutto il giorno'?['00:00','24:00']:match[1].split('–');
  return [[+new Date(date+'T'+from),+new Date(date+'T'+to)]];
 });
}
export function propose(plugin,day,split=true,now=Date.now()){
 const entry=Object.entries(plugin.daily.bindings).find(([,b])=>b.date===day);
 if(!entry)throw Error('Apri una daily con sessioni pianificate.');
 const [id,b]=entry,records=dayRecords(plugin,id),byId=new Map(records.map(r=>[r.sessionId,r]));
 const calendar=fixedWindows(b.source,b.date);
 const sessions=plugin.state.sessions.filter(s=>!s.dailyRetired&&!s.manualSuperseded);
 const items=[],skipped=records.filter(r=>r.planned&&!r.start).length;
 for(const s of sessions){
  const row=byId.get(s.id);
  if(!row&&s.date!==day)continue;
  const {start,end}=sessionBounds(s),ms=+end-+start;
  const fixed=!row||!editable(row,s,now)||row.locked||calendar.some(([a,z])=>+start<z&&+end>a);
  const base=row||s,tasks=membersOf(base).map(m=>liveTask(plugin,m)).filter(Boolean);
  const flexible=split&&!row?.canonical&&!fixed&&ms>3600000&&Number.isInteger(ms/60000)&&!s.customBreakMinutes;
  const step=Math.min(60,s.cycleMinutes&&s.cycleMinutes<=60?s.cycleMinutes:Math.max(1,Math.round((plugin.state.defaults.workMinutes||25)*6/5)))*60000;
  const lengths=flexible?Array.from({length:Math.ceil(ms/step)},(_,i)=>Math.min(step,ms-i*step)):[ms];
  const parts=lengths.length>1&&membersOf(base).length?distributeParts(base,lengths.map(x=>x/1000)):null;
  let pos=+start;
  for(const [i,length] of lengths.entries()){
   const piece=lengths.length===1?base:{...base,minutes:length/60000,sessionId:i?s.id+'-part-'+(i+1):s.id,...(parts?{members:parts[i]}:{})};
   const relevant=parts?membersOf(piece).map(m=>liveTask(plugin,m)).filter(Boolean):tasks;
   items.push({id:piece.sessionId||s.id,origin:s.id,row:piece,s,start:pos,ms:length,fixed,divided:lengths.length>1,
    keys:activity(piece,Math.round(length/1000),path=>plugin.daily.resolveCreditPath?.(path,b.path)||path),
    ids:relevant.flatMap(t=>t.taskId?[t.taskId]:[]),deps:relevant.flatMap(t=>t.depends||[]),
    priority:relevant.length?Math.max(...relevant.map(t=>t.priority)):2});
   pos+=length;
  }
 }
 const {placed}=alternate(items);
 const edits=new Map(),changes=[],exceptions=[];
 for(const item of placed){
  const {row,s,time,ms}=item;
  if(item.spill)exceptions.push(formatTime(new Date(time))+' · '+item.keys.join(', '));
  if(!item.divided&&time===item.start)continue;
  if(item.fixed)throw Error('Un impegno fisso è cambiato.');
  const next={...s,timerStartedAt:new Date(time).toISOString(),timerEndsAt:new Date(time+ms).toISOString(),
   ...(item.divided?{cycleMinutes:ms/60000,workMinutes:ms/72000}:{})};
  const rows=edits.get(item.origin)||[];
  rows.push(sessionLine(row,next,b.date));edits.set(item.origin,rows);
  changes.push({old:item.start,time,ms,label:item.keys.join(', '),split:item.divided});
 }
 if(skipped)exceptions.push(skipped+' sessioni senza orario da programmare.');
 for(const item of placed)if(placed.some(other=>other!==item&&mustPrecede(other,item)&&other.time+other.ms>item.time))
  throw Error('Una dipendenza Tasks è incompatibile con gli orari fissi. Correggi la dipendenza o la fascia nella daily.');
 const source=replaceSessionRows(b,records,sessions,edits);
 return {id,before:b.source,source:edits.size?source:b.source,changes,exceptions,
  until:Math.min(...changes.flatMap(x=>[x.old,x.time])),day};
}
export function applyOrder(daily,proposal,undo=false){
 return daily.queue(async()=>{
  const b=daily.bindings[proposal.id];
  if(!b||b.source!==proposal.before||Date.now()>=proposal.until)throw Error('La daily è cambiata o la sessione è iniziata. Riapri l’anteprima.');
  const ctx=await daily.context(b.path);
  if(ctx?.block.source!==b.source)throw Error('La daily è cambiata.');
  if(!undo){
   const fresh=propose(daily.plugin,b.date,proposal.allowSplit);
   if(fresh.source!==proposal.source)throw Error('Vincoli o priorità cambiati. Riapri l’anteprima.');
  }
  const plan=prepareDailyPlan({source:proposal.source,date:b.date,blockId:proposal.id,state:daily.plugin.state,
   previousSource:b.source,protectedBlockIds:daily.protectedBlocks(proposal.id)});
  await daily.commit({...ctx,...plan,originalSource:b.source,preserveSource:true});
  daily.lastAutoOrder=undo?null:{...proposal,before:proposal.source,source:proposal.before};
  daily.plugin.refresh?.(true);
 });
}

// Pure hierarchy and allocation model; no timer, filesystem or Obsidian dependencies.
const checkbox = /^(\s*)(?:[-*+]|\d+[.)])\s+\[([^\]\r\n])\]\s+(.*)$/u;
const watch = /⌚\uFE0F?\s*(?:(\d+)x)?(\d+)([hm])(?:=(\d+)([ms]))?(?=\s|$)/u;
const priorities = ['⏬','🔽','','🔼','⏫','🔺'];
const indent = s => [...s].reduce((n,c)=>c==='\t'?n+4-n%4:n+1,0);
const norm = s => String(s||'').trim().toLowerCase();
export function parseHierarchy(markdown,{areas=[],defaultArea=null}={}){
 const lines=markdown.split(/\r?\n/), nodes=[], stack=[], headings=[];
 let fence=null,frontmatter=false,noteArea=defaultArea,estimateBlock=false;
 const names=areas.map(a=>typeof a==='string'?a:a.name).sort((a,b)=>b.length-a.length);
 const areaOf=s=>names.find(a=>new RegExp('(?:^|\\s)@'+a.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?=\\s|$)','i').test(s));
 // Resolve a unique note-level area from existing TEMPVS estimate declarations.
 const declared=new Set();
 for(const [i,line] of lines.entries()){
  if(i===0&&line.trim()==='---'){frontmatter=true;continue;}
  if(frontmatter){if(/^(?:---|\.\.\.)\s*$/.test(line))frontmatter=false;continue;}
  const marker=/^\s*(`{3,}|~{3,})(.*)$/.exec(line);
  if(fence){if(marker&&marker[1][0]===fence[0]&&marker[1].length>=fence.length&&!marker[2].trim()){fence=null;estimateBlock=false;}else if(estimateBlock){const a=areaOf(line);if(a&&/^\s*(?:T:|@|- \[.\])/.test(line))declared.add(a);}continue;}
  if(marker){fence=marker[1];estimateBlock=/^temp(?:v|u)s$/i.test(marker[2].trim());continue;}
  const heading=/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
  if(heading){while(headings.length&&headings.at(-1).level>=heading[1].length)headings.pop();headings.push({level:heading[1].length,title:heading[2],line:i});stack.length=0;continue;}
  const m=checkbox.exec(line);
  if(!m){if(line.trim()&&indent(line.match(/^\s*/)[0])===0)stack.length=0;continue;}
  const depth=indent(m[1]);
  while(stack.length&&stack.at(-1).indent>=depth)stack.pop();
  const visible=m[3].replace(/<!--.*?-->|(`+).*?\1/g,' ');
  const token=watch.exec(visible), amount=token?Number(token[1]||1)*Number(token[2])*(token[3]==='h'?3600:60):null;
  const seconds=Number.isSafeInteger(amount)&&amount>0?amount:null;
  const block=/\s+\^([\w-]+)\s*$/.exec(line)?.[1]||null;
  const parent=stack.at(-1)||null;
  const n={line:i,indent:depth,parent:parent?.line??null,children:[],heading:headings.at(-1)?.line??null,headingPath:headings.map(h=>h.title),title:visible.replace(watch,'').replace(/\s+\^[\w-]+\s*$/,'').trim(),id:block,explicitArea:areaOf(visible)||null,area:null,ownSeconds:seconds,estimateSeconds:0,done:/[xX-]/.test(m[2]),status:m[2],priority:priorities.indexOf(visible.match(/🔺|⏫|🔼|🔽|⏬/u)?.[0]||''),taskId:/🆔\s*([\w-]+)/u.exec(visible)?.[1]||null,depends:(/⛔\s*([\w-]+(?:\s*,\s*[\w-]+)*)/u.exec(visible)?.[1]||'').split(',').map(s=>s.trim()).filter(Boolean),start:/🛫\s*(\d{4}-\d\d-\d\d)/u.exec(visible)?.[1]||null,scheduled:/⏳\s*(\d{4}-\d\d-\d\d)/u.exec(visible)?.[1]||null,due:/📅\s*(\d{4}-\d\d-\d\d)/u.exec(visible)?.[1]||null};
  if(parent)parent.children.push(n.line);nodes.push(n);stack.push(n);
 }
 if(declared.size===1&&!noteArea)noteArea=[...declared][0];
 const byLine=new Map(nodes.map(n=>[n.line,n]));
 for(const n of nodes)n.area=n.explicitArea||byLine.get(n.parent)?.area||noteArea||null;
 for(const n of [...nodes].reverse())n.estimateSeconds=n.ownSeconds??n.children.reduce((sum,id)=>sum+byLine.get(id).estimateSeconds,0);
 return nodes;
}
// Largest-remainder allocation. Explicit seconds are reserved first; unknown/zero
// weights do not consume a share when positive residual estimates exist.
export function proportionalShares(total,items){
 if(!Number.isSafeInteger(total)||total<0)throw Error('Durata non valida.');
 const keys=new Set();let explicit=0;
 for(const x of items){if(!x.key||keys.has(x.key))throw Error('Task duplicata.');keys.add(x.key);if(x.seconds!=null){if(!Number.isSafeInteger(x.seconds)||x.seconds<0)throw Error('Quota non valida.');explicit+=x.seconds;}}
 if(explicit>total)throw Error('Quote superiori alla durata.');
 const auto=items.filter(x=>x.seconds==null),free=total-explicit;
 const weights=auto.map(x=>Math.max(0,Number.isSafeInteger(x.remaining)?x.remaining:0));
 const sum=weights.reduce((a,b)=>a+b,0),den=sum||auto.length;
 const quotas=auto.map((x,i)=>({key:x.key,value:den?free*(sum?weights[i]:1)/den:0,i}));
 const amounts=new Map(quotas.map(x=>[x.key,Math.floor(x.value)]));
 let left=free-[...amounts.values()].reduce((a,b)=>a+b,0);
 for(const x of [...quotas].sort((a,b)=>(b.value%1)-(a.value%1)||a.i-b.i)){if(left<=0)break;amounts.set(x.key,amounts.get(x.key)+1);left--;}
 return {shares:items.map(x=>({...x,share:x.seconds??amounts.get(x.key)??0})),residual:auto.length?0:free};
}
// Plan only eligible leaf tasks; ancestors are aggregate estimates, never a second
// competing allocation. Unresolved/duplicate dependency IDs fail closed.
export function proposeTaskPlan(tasks,slots,{day=null}={}){
 const ids=new Map();
 for(const t of tasks)if(t.taskId){const a=ids.get(t.taskId)||[];a.push(t);ids.set(t.taskId,a);}
 const remaining=new Map(tasks.map(t=>[t.key,Math.max(0,t.remaining??t.estimateSeconds??0)]));
 const ordered=tasks.filter(t=>!t.done&&!t.children?.length&&t.area&&t.key&&(!day||(!t.start||t.start<=day)&&(!t.scheduled||t.scheduled<=day))&&(t.depends||[]).every(id=>ids.get(id)?.length===1&&ids.get(id)[0].done)).sort((a,b)=>b.priority-a.priority||(a.due||'9999').localeCompare(b.due||'9999')||a.line-b.line);
 return slots.map(slot=>{
  if(!Number.isSafeInteger(slot.seconds)||slot.seconds<0)throw Error('Capacità non valida.');
  let free=slot.seconds;const assignments=[];
  for(const t of ordered){if(!free||norm(t.area)!==norm(slot.area))continue;const seconds=Math.min(free,remaining.get(t.key));if(!seconds)continue;assignments.push({key:t.key,seconds});remaining.set(t.key,remaining.get(t.key)-seconds);free-=seconds;}
  return {...slot,assignments,residual:free};
 });
}

// Distribute parent overrides across descendants without double counting.
export function effectiveLeafEstimates(nodes){
 const byLine=new Map(nodes.map(n=>[n.line,n])), result=new Map();
 function visit(n,budget){
  if(!n.children.length){result.set(n.line,budget);return;}
  const children=n.children.map(id=>byLine.get(id));
  const {shares}=proportionalShares(budget,children.map(c=>({key:String(c.line),remaining:c.estimateSeconds})));
  children.forEach((c,i)=>visit(c,shares[i].share));
 }
 for(const n of nodes.filter(n=>n.parent===null))visit(n,n.estimateSeconds);
 return result;
}

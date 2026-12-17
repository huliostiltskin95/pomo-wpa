import {canonicalRowTokens} from './canonical-daily.js';
import {matchBudgetHeading} from './area-register.js';
import {taskTarget} from './task-syntax.js';
import {timeFirstArea} from './plain-syntax.js';
// Offsets refer to the original line so rendering never rewrites Markdown.
const tokens = /^\s*[TC]:|\bdone(?:=\d+s)?\b|(?<=\s)@[^\d\s][^\n]*$|<!--.*?(?:-->|$)|\[\[[^\]]*(?:\]\]|$)|^\s*date:(?=\s|$)|\b\d{4}-\d{2}-\d{2}\b|\+?\d{2}:\d{2}(?::\d{2})?(?:-\d{2}:\d{2}(?::\d{2})?)?|\b\d+[x×](?=\d)|[x×]\d+\b|=\s*\d+|(?:\b|(?<=[x×]))\d+(?:[.,]\d+)?[hms]\b|[@~-]\d+(?:[.,]\d+)?[hms]?|^\s*-(?=\s|$)/gi;
// Use the canonical lexer for recognizable planning rows only; historical
// compact forms and incomplete/metadata-bearing text retain the old renderer.
function canonicalSyntaxSpans(line){
 const {tokens,error}=canonicalRowTokens(line);
 if(error||tokens.length<2||tokens.slice(1).some(t=>
  t.kind==='duration'?!/^(?:\d+h(?:\d+m)?|\d+[ms])!?$/i.test(t.value):
  t.kind==='cycle'?!/^\((?:\d+h(?:\d+m)?|\d+[ms])\)$/i.test(t.value):
  t.kind==='time'?!/^\+\d\d:\d\d$/.test(t.value):
  t.kind==='wiki'?!/^\[\[[^\[\]\r\n]+\]\]$/.test(t.value):true))return null;
 const spans=[];
 const add=(from,to,kind)=>{if(to>from)spans.push({from,to,kind});};
 for(const {from,to,kind,value} of tokens){
  if(kind==='wiki'){
   const alias=value.indexOf('|'),anchor=value.indexOf('#'),targetEnd=to-2;
   const separator=alias<0?targetEnd:from+alias;
   const section=anchor>=0&&from+anchor<separator?from+anchor:separator;
   add(from,from+2,'punctuation');add(from+2,section,'link');add(section,separator,'section');
   if(alias>=0){add(separator,separator+1,'punctuation');add(separator+1,targetEnd,'alias');}
   add(targetEnd,to,'punctuation');
  }else if(kind==='cycle'){
   add(from,from+1,'punctuation');add(from+1,to-1,'duration');add(to-1,to,'punctuation');
  }else if(kind==='duration'&&value.endsWith('!')){add(from,to-1,'duration');add(to-1,to,'punctuation');}
  else add(from,to,kind);
 }
 return spans;
}
export function syntaxTokens(line,areas){
  const canonical=canonicalSyntaxSpans(line);
  if(canonical)return canonical;
  const numbered=/^([ \t]+)(-)(\s*)(\d+(?:\s*[-–]\s*\d+)?)(?:\s+(\+\d\d:\d\d))?\s*$/.exec(line);
  if(numbered){
    const from=numbered[1].length,countStart=from+1+numbered[3].length;
    const result=[{from,to:from+1,kind:'punctuation'},{from:countStart,to:countStart+numbered[4].length,kind:'count'}];
    if(numbered[5]){const start=line.lastIndexOf(numbered[5]);result.push({from:start,to:start+numbered[5].length,kind:'time'});}
    return result;
  }
  const budget=matchBudgetHeading(line,areas);
  if(budget&&!budget.legacy){
    const from=line.search(/\S/);
    const to=from+budget.name.length+Number(line[from]==='@');
    const spans=[{from,to,kind:'area'}];
    for(const match of line.slice(to).matchAll(/=|-?\d+(?:[.,]\d+)?[hms]?/gi)){
      const start=to+match.index;
      spans.push({from:start,to:start+match[0].length,kind:match[0]==='='?'punctuation':'duration'});
    }
    return spans;
  }
  const parts=[];
  const add=(from,to,kind)=>{if(to>from)parts.push({from,to,kind});};
  const area=timeFirstArea(line);
  const heading=line.match(/^(\s*)(@?[^@+\-=\s\d][^@+\[\]=]*?)(?=\s+(?:[@+]|\d))/);
  let offset=0;
  if(heading&&!/^\s*(?:date|T|C):/i.test(line)){
    offset=heading[0].length;
    add(heading[1].length,offset,'area');
  }
  for(const match of line.slice(offset).matchAll(tokens)){
    const value=match[0],from=offset+match.index,end=from+value.length;
    if(area && from >= area.from && from < area.to)continue;
    if(value.startsWith('[[')){
      const closed=value.endsWith(']]'),targetEnd=closed?end-2:end;
      const alias=value.indexOf('|'),anchor=value.indexOf('#');
      const separator=alias<0?targetEnd:from+alias;
      const section=anchor>=0&&from+anchor<separator?from+anchor:separator;
      add(from,from+2,'punctuation');
      add(from+2,section,'link');add(section,separator,'section');
      if(alias>=0){add(separator,separator+1,'punctuation');add(separator+1,targetEnd,'alias');}
      add(targetEnd,end,'punctuation');
    }else{
      let kind='duration';
      if(/^@[^\d]/.test(value))kind='area';
      else if(/^(?:[TC]:|done(?:=\d+s)?)$/i.test(value.trim()))kind='keyword';
      else if(value.startsWith('<!--'))kind='comment';
      else if(value.includes(':'))kind=/date:/i.test(value)?'keyword':'time';
      else if(/^\d{4}-/.test(value))kind='date';
      else if(/^(?:=|[x×]\d|\d+[x×])/i.test(value))kind='count';
      else if(value.trim()==='-')kind='punctuation';
      add(from,end,kind);
    }
  }
  if(area){parts.push({...area,kind:'area'});parts.sort((a,b)=>a.from-b.from);}
  return parts;
}
export function wikiTokens(line){
  return Array.from(line.matchAll(/\[\[([^\[\]\n|]+)(?:\|([^\[\]\n]*))?\]\]/g),match=>({
    from:match.index,to:match.index+match[0].length,target:match[1].trim(),
    label:match[2]?.trim()||match[1].trim(),kind:'wiki'
  })).filter(token=>token.target);
}
export function renderSyntaxLine(parent,line,areas,openLink){
  let cursor=0;
  const links=wikiTokens(line);
  const styles=syntaxTokens(line,areas).filter(token=>!links.some(link=>link.from<token.to&&link.to>token.from));
  for(const {from,to,kind,target,label} of [...styles,...links].sort((a,b)=>a.from-b.from)){
    parent.append(line.slice(cursor,from));
    const value=line.slice(from,to);
    if(kind==='wiki'){
      const task=taskTarget({path:target,label});
      const anchor=parent.createEl('a',{cls:'internal-link',text:task?task.path.split('/').pop().replace(/\.md$/i,''):label,attr:{href:'#','data-href':target}});
      anchor.addEventListener('click',event=>{
        event.preventDefault();event.stopPropagation();
        openLink(target,event.metaKey||event.ctrlKey);
      });
      cursor=to;continue;
    }
    const span=parent.createSpan({text:value,cls:'tempvs-syntax-'+kind});
    if(kind==='area'){
      const area=areas.find(a=>a.name.toLowerCase()===value.replace(/^@/,'').toLowerCase());
      if(area){span.addClass('tempvs-area-mark');span.style.setProperty('--tempvs-area-color',area.color);}
    }
    cursor=to;
  }
  parent.append(line.slice(cursor));
}

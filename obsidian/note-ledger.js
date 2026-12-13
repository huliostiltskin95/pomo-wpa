import {isActivitySource} from '../core/tempo-estimates.js';
import {findDailyBlocks,replaceDailyBlock} from './daily-plan.js';

export const isLedger=source=>/^\s*[TC]:/im.test(source);
const row=/^\s*T:\s*(\d+(?:[.,]\d+)?)([hms]?)(?:\s*\/\s*(\d+(?:[.,]\d+)?)([hms]))?\s+@(.+?)\s*$/i;
const scale={h:3600,m:60,s:1};

function duration(seconds){
 const total=Math.round(seconds);
 for(const [unit,factor] of Object.entries(scale)){
  if(total%factor===0)return {value:total/factor,unit};
 }
}

export function updateLedger(markdown,totals){
 const blocks=findDailyBlocks(markdown,true),ledgers=blocks.filter(b=>isLedger(b.source));
 if(ledgers.length>1)throw Error('Riunisci i totali T: in un solo blocco TEMPVS.');
 if(blocks.length!==findDailyBlocks(markdown).length)throw Error('Chiudi il blocco TEMPVS prima di aggiornare il totale.');
 const block=ledgers[0];
 if(!block&&blocks.some(b=>isActivitySource(b.source)))return markdown;
 const remaining=new Map([...totals].map(([area,seconds])=>[area.toLowerCase(),{area,seconds}]));
 const seen=new Set(),lines=[];
 function format(area,seconds,target,unit,explicitUnit){
  const done=duration(seconds);
  const left=done.value+(target&&!explicitUnit&&done.unit===unit?'':done.unit);
  return 'T: '+left+(target?'/'+target+unit:'')+' @'+area;
 }
 for(const line of block?.source.split(/\r?\n/)||[]){
  if(!line.trim()){lines.push(line);continue;}
  const match=line.match(row);
  if(!match||(!match[2]&&!match[4]))throw Error('Usa T: 1h @Studio oppure T: 1/7h @Studio.');
  const [, , ,target,unit,area]=match,key=area.toLowerCase();
  if(seen.has(key))throw Error('Indica un solo totale per area.');
  seen.add(key);
  lines.push(format(area,remaining.get(key)?.seconds||0,target,unit,match[2]===unit));
  remaining.delete(key);
 }
 for(const {area,seconds} of remaining.values())lines.push(format(area,seconds));
 const source=lines.join('\n');
 if(block)return source===block.source.replace(/\r\n/g,'\n')?markdown:replaceDailyBlock(markdown,block,source);
 if(!lines.length)return markdown;
 // Reuse an empty block. Leave legacy estimates and daily plans intact.
 const empty=blocks.find(b=>!b.source.trim());
 if(empty&&findDailyBlocks(markdown).some(b=>b.start===empty.start))return replaceDailyBlock(markdown,empty,source);
 const nl=markdown.includes('\r\n')?'\r\n':'\n';
 return markdown+(markdown.endsWith(nl)?nl:nl+nl)+'```TEMPVS'+nl+lines.join(nl)+nl+'```'+nl;
}


// Find real ATX headings, never examples inside fenced code or YAML.
export function ledgerHeadings(markdown){
 const lines=markdown.match(/[^\n]*\n|[^\n]+$/g)||[];
 const headings=[];let offset=0,fence=null,yaml=false;
 for(const [index,raw] of lines.entries()){
  const line=raw.replace(/\r?\n$/,'');
  if(index===0&&/^---\s*$/.test(line))yaml=true;
  else if(yaml){if(/^(?:---|\.\.\.)\s*$/.test(line))yaml=false;}
  else if(fence){if(new RegExp('^ {0,3}'+fence.char+'{'+fence.length+',}\\s*$').test(line))fence=null;}
  else{
   const marker=line.match(/^ {0,3}(\x60{3,}|~{3,})/);
   if(marker)fence={char:marker[1][0],length:marker[1].length};
   else{
    const h=line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)\s*$/);
    if(h)headings.push({level:h[1].length,name:h[2].replace(/[ \t]+#+[ \t]*$/,'').trim(),line:index,start:offset,end:offset+raw.length});
   }
  }
  offset+=raw.length;
 }
 return headings;
}
const sectionKey=name=>name.trim().normalize('NFC').toLowerCase();

// Whole-file credits remain available in the pre-heading ledger. Section
// ledgers use exact heading links only, independently of sibling ledgers.
export function updateSectionLedgers(markdown,totals,sections=new Map()){
 const blocks=findDailyBlocks(markdown,true);
 if(blocks.length!==findDailyBlocks(markdown).length)throw Error('Chiudi il blocco TEMPVS prima di aggiornare il totale.');
 const headings=ledgerHeadings(markdown);
 if(!headings.length)return updateLedger(markdown,totals);
 const ledgers=blocks.filter(b=>isLedger(b.source));
 const sectionTotals=new Map();
 for(const [name,areas] of sections){
  if(!name)continue;
  const key=sectionKey(name),values=sectionTotals.get(key)||new Map();
  for(const [area,seconds] of areas)values.set(area,(values.get(area)||0)+seconds);
  sectionTotals.set(key,values);
 }
 const unique=name=>headings.filter(h=>sectionKey(h.name)===name).length===1;
 const title=headings.filter(h=>h.level===1).length===1&&headings[0].level===1?headings[0]:null;
 const titleKey=title?sectionKey(title.name):null;
 const edits=[],seen=new Set();
 const nl=markdown.includes('\r\n')?'\r\n':'\n';
 const fenced=source=>'~~~TEMPVS\n'+source+'\n~~~\n';
 for(const block of ledgers){
  const heading=headings.filter(h=>h.line<block.lineStart).at(-1);
  const key=heading?sectionKey(heading.name):'';
  if(seen.has(key)||heading&&!unique(key))throw Error('Heading TEMPVS ambiguo o più registri T: sotto lo stesso heading: '+(heading?.name||'nota'));
  seen.add(key);
  const areas=heading&&heading!==title?(sectionTotals.get(key)||new Map()):totals;
  const updated=updateLedger(fenced(block.source),areas);
  const source=findDailyBlocks(updated)[0].source;
  if(source!==block.source.replace(/\r\n/g,'\n'))edits.push({at:block.start,block,source});
 }
 function insert(at,areas){
  if(!areas.size)return;
  const source=findDailyBlocks(updateLedger('',areas))[0]?.source;
  if(!source)return;
  const fence=String.fromCharCode(96).repeat(3);
  edits.push({at,text:(at>0&&!markdown.slice(0,at).endsWith('\n')?nl:'')+nl+fence+'TEMPVS'+nl+source.replace(/\r?\n/g,nl)+nl+fence+nl+(at<markdown.length?nl:'')});
 }
 for(const [key,areas] of sectionTotals){
  if(seen.has(key)||!unique(key)||key===titleKey)continue;
  const heading=headings.find(h=>sectionKey(h.name)===key);
  insert(heading.end,areas);
 }
 // Unqualified links (and unresolved headings) must not be assigned to an
 // arbitrary subsection. A single leading H1 is the whole-note title.
 const unmatched=[...sectionTotals.keys()].some(key=>!unique(key));
 if(!seen.has('')&&!(titleKey&&seen.has(titleKey))&&(sections.get('')?.size||unmatched||sectionTotals.has(titleKey)||(!sectionTotals.size&&totals.size))&&!blocks.some(b=>isActivitySource(b.source)))insert(title?title.end:headings[0].start,totals);
 let result=markdown;
 for(const edit of edits.sort((a,b)=>b.at-a.at)){
  result=edit.block?replaceDailyBlock(result,edit.block,edit.source):result.slice(0,edit.at)+edit.text+result.slice(edit.at);
 }
 return result;
}

export const isAutomaticLedger=source=>/^\s*C:/im.test(source);
// C: rows are derived; T: rows (including manual actuals) remain untouched.
export function updateAutomaticLedger(markdown,areas){
 const blocks=findDailyBlocks(markdown,true);
 if(blocks.length!==findDailyBlocks(markdown).length)throw Error('Chiudi il blocco TEMPVS prima di aggiornare il consuntivo.');
 const derived=blocks.filter(b=>isAutomaticLedger(b.source));
 if(derived.length>1)throw Error('Mantieni un solo consuntivo C: per nota.');
 const manual=blocks.filter(b=>isLedger(b.source)&&!isAutomaticLedger(b.source));
 const block=derived[0]||(manual.length===1?manual[0]:undefined);
 const lines=(block?.source.split(/\r?\n/)||[]).filter(line=>!/^\s*C:/i.test(line));
 const credits=[...areas].filter(([,seconds])=>seconds>0).sort(([a],[b])=>a.localeCompare(b)).map(([area,seconds])=>{const d=duration(seconds);return 'C: '+d.value+d.unit+' @'+area;});
 if(block){
  const source=[...lines,...credits].join('\n');
  if(source===block.source.replace(/\r\n/g,'\n'))return markdown;
  if(!source.trim()){
   // A generated-only block is identified by its C: rows. Remove the entire
   // physical fence, not just its contents, preserving surrounding prose.
   const opening=markdown.lastIndexOf('\n',Math.max(0,block.start-2))+1;
   const closing=markdown.indexOf('\n',block.end);
   return markdown.slice(0,opening)+markdown.slice(closing<0?markdown.length:closing+1);
  }
  return replaceDailyBlock(markdown,block,source);
 }
 if(!credits.length)return markdown;
 const nl=markdown.includes('\r\n')?'\r\n':'\n',fence=String.fromCharCode(96).repeat(3);
 return markdown+(markdown.endsWith(nl)?nl:nl+nl)+fence+'TEMPVS'+nl+credits.join(nl)+nl+fence+nl;
}

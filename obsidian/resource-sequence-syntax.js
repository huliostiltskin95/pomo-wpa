import {noteLinks} from './notes-integration.js';
import {validateResourceSequence,resourceSequenceTotals} from './resource-sequence.js';
// New syntax is explicitly versioned. Bare legacy links remain unchanged.
// The visible rdone marker is a derived checksum for each closed resource.
const marker=/\s+<!-- tempvs-resources:([^\s]+) -->/g;
export function resourceSequenceRow(line,sequence,{completed=false,completedSeconds=null}={}){
 validateResourceSequence(sequence);
 const totals=resourceSequenceTotals(sequence);
 if(completed&&totals.resources.some(r=>!r.completed))throw Error('Concludi le risorse prima della sessione.');
 if(completedSeconds!==null&&(!completed||!Number.isSafeInteger(completedSeconds)||completedSeconds<totals.work))throw Error('Consuntivo globale non valido.');
 const done=completed?' done'+(completedSeconds===null?'':'='+completedSeconds+'s'):'';
 const bound=line.indexOf(' <!--');
 const base=bound<0?line:line.slice(0,bound),suffix=bound<0?'':line.slice(bound);
 if(/<!-- tempvs-resources:/.test(suffix)||/\[\[|\brdone\b|\bdone\b/.test(base))throw Error('La base deve essere priva di risorse e consuntivo.');
 const links=totals.resources.map(r=>' [['+r.note.path+(r.note.label!==r.note.path?'|'+r.note.label:'')+']]'+(r.completed?' rdone='+r.seconds+'s':'')).join('');
 return base+links+done+' <!-- tempvs-resources:'+encodeURIComponent(JSON.stringify(sequence))+' -->'+suffix;
}
export function readResourceSequenceRow(line){
 const matches=[...line.matchAll(marker)];
 if(!matches.length){
  if(/\brdone(?:=|\s|$)/.test(line.replace(/\[\[[^\]]+\]\]/g,'')))throw Error('rdone richiede metadati sequenziali.');
  return null;
 }
 if(matches.length!==1)throw Error('Metadati risorse duplicati.');
 let sequence;
 try{sequence=JSON.parse(decodeURIComponent(matches[0][1]));}catch{throw Error('Metadati risorse non leggibili.');}
 validateResourceSequence(sequence);
 const totals=resourceSequenceTotals(sequence);
 const bare=line.replace(marker,''),head=bare.split(' <!--')[0];
 const tail=head.match(/\s+\[\[/);
 if(!tail)throw Error('Risorse mancanti.');
 const prefix=head.slice(0,tail.index),remaining=head.slice(tail.index);
 const links=[];let text=remaining.trim(),done='';
 const token=/^(\[\[[^\[\]\n]+\]\])(?:\s+rdone=(\d+)s)?(?=\s|$)/;
 while(text.startsWith('[[')){
  const m=token.exec(text);if(!m)throw Error('Risorsa non valida.');
  links.push({note:noteLinks(m[1])[0],seconds:m[2]===undefined?null:Number(m[2])});
  text=text.slice(m[0].length).trim();
 }
 if(text){if(!/^done(?:=\d+s)?$/.test(text))throw Error('Suffisso sequenziale non valido.');done=' '+text;}
 if(links.length!==totals.resources.length||links.some((r,i)=>{
  const e=totals.resources[i];return !r.note||r.note.path!==e.note.path||r.note.label!==e.note.label||r.seconds!==(e.completed?e.seconds:null);
 }))throw Error('Consuntivo testuale e sequenza discordanti.');
 if(done.startsWith(' done=')&&(!Number.isSafeInteger(Number(done.slice(6,-1)))||Number(done.slice(6,-1))<totals.work))throw Error('Consuntivo globale non valido.');
 if(done&&totals.resources.some(r=>!r.completed))throw Error('Concludi le risorse prima della sessione.');
 const metadata=head.length===bare.length?'':bare.slice(head.length);
 return {sequence,planning:prefix+' '+links.map(r=>'[['+r.note.path+(r.note.label!==r.note.path?'|'+r.note.label:'')+']]').join(' ')+done+metadata};
}

import {sessionBounds} from '../core/tempo-core.js';
import {createResourceSequence,validateResourceSequence} from './resource-sequence.js';
import {createResourceClock} from './resource-sequence-clock.js';
import {isResourceRoutine} from './shared-sessions.js';

const fileOf=path=>path?.split('#')[0].replace(/\.md$/i,'');
const ms=seconds=>Math.round(seconds*1000);
const requireEvidence=(condition,message)=>{
 if(!condition)throw Error('Adeguamento legacy: '+message);
};

// Import measured work with its existing destination. No estimate, elapsed
// reservation or equal-share fallback is used to infer missing attribution.
function buildLegacyResource(row,live,note,at,{explicit=false}={}){
 requireEvidence(row.planned&&!row.completed&&live&&!live.finished,'sessione non aperta.');
 const links=row.linkedNotes??[];
 const heading=live.headingTimer;
 const routine=isResourceRoutine(row);
 requireEvidence(!row.cycleAttributions?.length&&row.actualWorkSeconds===undefined,
  'la riga contiene già un consuntivo persistito con semantica legacy.');
 requireEvidence(!live.continuous||routine,'sequenza condivisa con quote per più task.');
 const observed=Object.entries(live.observedCycles??{}).sort(([a],[b])=>Number(a)-Number(b));
 const actual=ms(live.actualSeconds??0);
 requireEvidence(actual>0&&observed.length>0,'mancano osservazioni misurate.');
 requireEvidence(links.some(link=>link.path===note.path),'scegli un collegamento già presente.');
 const modeByTask=new Map();
 for(const segment of [...(heading?.history??[]),...(heading?.current?[heading.current]:[])]){
  if(!segment.path)continue;
  const mode=segment.mode??(routine?'routine':'ordinary');
  requireEvidence(!modeByTask.has(segment.path)||modeByTask.get(segment.path)===mode,'una task presenta modalità miste.');
  modeByTask.set(segment.path,mode);
 }
 const sequence=createResourceSequence(note);
 let total=0;
 for(const [end,cycle] of observed){
  let residual=ms(cycle.work);
  requireEvidence(Number.isSafeInteger(residual)&&residual>=0,'osservazione ciclo non valida.');
  total+=residual;
  const add=(duration,mode,task)=>{
   if(duration>0)sequence.observations.push({id:'legacy-'+sequence.observations.length,
    cycle:Number(end),resource:note.path,ms:duration,mode,task});
  };
  for(const task of Object.values(cycle.tasks??{})){
   const duration=ms(task.seconds);
   const sameFile=links.filter(link=>fileOf(link.path)===fileOf(task.path));
   requireEvidence(sameFile.some(link=>link.path===note.path)&&
    (explicit||sameFile.length===1),'destinazione della task non univoca.');
   requireEvidence(duration>=0&&duration<=residual,'quote delle task superiori al lavoro misurato.');
   add(duration,modeByTask.get(task.path)??(routine?'routine':'ordinary'),task.path);
   residual-=duration;
  }
  requireEvidence(!residual||explicit||links.length===1,'lavoro senza destinazione fra più risorse.');
  add(residual,routine?'routine':'ordinary',null);
 }
 requireEvidence(total===actual,'totale misurato diverso dalla somma dei cicli.');
 const bounds=sessionBounds(live);
 const budgetMs=+bounds.end-+bounds.start;
 const focusMs=Math.round(live.workMinutes*60000);
 const breakMs=live.breakEnabled===false?0:Math.round((live.customBreakMinutes??live.workMinutes/5)*60000);
 const clock=createResourceClock({budgetMs,focusMs,breakMs,at});
 const consumed=heading?heading.cursor-+bounds.start:Math.max(actual,Math.min(budgetMs,at-+bounds.start));
 const elapsedBreak=heading?.breakMs??0;
 requireEvidence(consumed>=actual+elapsedBreak&&consumed<=budgetMs,'il cursore legacy e il budget non sono compatibili.');
 Object.assign(clock,{remainingMs:budgetMs-consumed,ordinaryBreakMs:elapsedBreak,
  unmeasuredMs:consumed-actual-elapsedBreak,suspendedMs:heading?.suspendedMs??0,
  cadenceMs:routine?0:consumed%(focusMs+breakMs),cycle:routine?0:Math.floor(consumed/(focusMs+breakMs))});
 sequence.clock=clock;
 return validateResourceSequence(sequence);
}

const failureMessage=error=>String(error?.message||error).replace(/^Adeguamento legacy: /,'');
export function inspectLegacyResource(row,live,at){
 const candidates=[],inferable=[],failures=[];
 for(const note of row?.linkedNotes??[]){
  try{
   const sequence=buildLegacyResource(row,live,note,at,{explicit:true});
   candidates.push({note,sequence});
   try{inferable.push({note,sequence:buildLegacyResource(row,live,note,at)});}catch{}
  }
  catch(error){failures.push(failureMessage(error));}
 }
 if(inferable.length===1)return {status:'unique',note:inferable[0].note,sequence:inferable[0].sequence};
 if(candidates.length)return {status:'ambiguous',candidates:candidates.map(item=>item.note)};
 return {status:'blocked',reason:failures[0]||'mancano collegamenti candidati.'};
}

// A user resolution is scoped to this source row and records both the chosen
// destination and the reason. Repeating the same resolution returns the same
// serialized sequence and never recalculates its measured observations.
export function importLegacyResource(row,live,note,at,{reason}={}){
 const inspected=inspectLegacyResource(row,live,at);
 if(inspected.status==='blocked')requireEvidence(false,inspected.reason);
 if(inspected.status==='unique'){
  requireEvidence(inspected.note.path===note?.path,'la destinazione univoca non coincide con quella selezionata.');
  const sequence=buildLegacyResource(row,live,note,at);
  sequence.legacyResolution={version:1,method:'unique',resource:note.path,
   sourceLinks:(row.linkedNotes??[]).map(link=>link.path)};
  return validateResourceSequence(sequence);
 }
 const explanation=typeof reason==='string'?reason.trim():'';
 requireEvidence(explanation.length>=8,'attribuzione ambigua: seleziona la destinazione e registra una motivazione (almeno 8 caratteri).');
 requireEvidence(inspected.candidates.some(candidate=>candidate.path===note?.path),'destinazione esplicita non presente fra i candidati.');
 const sequence=buildLegacyResource(row,live,note,at,{explicit:true});
 sequence.legacyResolution={version:1,method:'user',resource:note.path,
  sourceLinks:(row.linkedNotes??[]).map(link=>link.path),reason:explanation};
 return validateResourceSequence(sequence);
}

import {createResourceTransition,reconcileResourceTransition} from './resource-sequence.js';
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const ensure=(condition,message)=>{if(!condition)throw Error(message);};
// Adapter must provide guarded source compare-and-write and guarded state
// compare-and-write. Journal persistence precedes source mutation. The guard
// belongs to the adapter (e.g. vault.process), not an optimistic pre-read.
export async function beginResourceTransition(adapter,input){
 const journal=createResourceTransition(input);
 const pending=await adapter.readJournal();
 ensure(!pending,'Transizione precedente non riconciliata.');
 ensure(await adapter.readSource()===journal.beforeSource&&equal(await adapter.readState(),journal.beforeState),'Precondizioni della transizione cambiate.');
 await adapter.writeJournal(journal);
 ensure(equal(await adapter.readJournal(),journal),'Journal non verificato.');
 return recoverResourceTransition(adapter);
}
export async function recoverResourceTransition(adapter){
 const journal=await adapter.readJournal();
 if(!journal)return null;
 for(let step=0;step<3;step++){
  const source=await adapter.readSource(),state=await adapter.readState();
  const next=reconcileResourceTransition(journal,source,state);
  if(next.action==='write-source'){
   await adapter.compareWriteSource(journal.beforeSource,journal.afterSource);
   ensure(await adapter.readSource()===journal.afterSource,'Scrittura sorgente non verificata.');
  }else if(next.action==='apply-state'){
   await adapter.compareWriteState(journal.beforeState,journal.afterState);
   ensure(equal(await adapter.readState(),journal.afterState),'Scrittura stato non verificata.');
  }else{
   // A concurrent journal must never be cleared by a stale worker.
   ensure(equal(await adapter.readJournal(),journal),'Conflitto journal.');
   await adapter.clearJournal(journal);
   ensure(!await adapter.readJournal(),'Journal non chiuso.');
   return next.state;
  }
 }
 throw Error('Transizione non riconciliata.');
}

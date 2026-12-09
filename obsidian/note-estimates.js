import {parseNoteEstimate,estimatedSeconds,estimatesOf,estimateTime} from '../core/tempo-estimates.js';
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
export class NoteEstimates {
 constructor(plugin){this.plugin=plugin;}
 get notes(){return estimatesOf(this.plugin.state);}
 get vault(){return this.plugin.app.vault?.getName?.()||'';}
 find(path){return this.notes.find(n=>n.path===path&&n.vault===this.vault);}
 async sync(context){
  const {file,block}=context,{entries,completed}=parseNoteEstimate(block.source,this.plugin.config.areas),old=this.find(file.path);
  const activity=completed!==undefined;
  if(old&&!old.archived&&Boolean(old.activity)===activity&&(!activity||old.completed===completed)&&JSON.stringify(old.entries)===JSON.stringify(entries))return;
  await this.plugin.change(()=>{
   const notes=this.plugin.config.noteEstimates??={};const preferred='note:'+encodeURIComponent(this.vault)+'/'+encodeURIComponent(file.path);
   const id=old?.id||(notes[preferred]?preferred+'/'+uid():preferred);
   const note=notes[id]={...old,...(!old?this.plugin.noteFlags?.[file.path]:{}),id,vault:this.vault,path:file.path,title:file.basename,entries,archived:false,completed:old?.completed||(!old&&this.plugin.noteFlags?.[file.path]?.completed)||false};
   if(activity){note.activity=true;note.completed=completed;}
   else delete note.activity;
   delete note.completion;
  });
 }
 async archive(path){
  const note=this.find(path);if(!note||note.archived)return;
  await this.plugin.change(()=>{this.plugin.config.noteEstimates[note.id].archived=true;});
 }
 render(parent,note){
  const box=parent.createDiv({cls:'tempvs-estimate'});
  for(const entry of note.entries){
   const seconds=estimatedSeconds({entries:[entry]});
   box.createEl('p',{text:(entry.area||'Stima totale')+' · '+estimateTime(seconds)});
  }
  box.createEl('small',{text:'Stima indipendente dalla daily. Usa T: per un consuntivo manuale facoltativo.'});
  return box;
 }

}

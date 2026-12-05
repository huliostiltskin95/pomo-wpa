import {Modal,Notice} from 'obsidian';
import {formatTime,sessionBounds} from '../core/tempo-core.js';
import {preciseClock} from './plain-syntax.js';

export class SplitSessionModal extends Modal {
  constructor(plugin,session){
    super(plugin.app);
    this.plugin=plugin;
    this.session=session;
    this.source=plugin.dailyNotes[session.noteBlockId]?.source;
  }
  onOpen(){
    const {start,end}=sessionBounds(this.session);
    this.contentEl.createEl('h3',{text:'Dividi la fascia '+preciseClock(start)+'–'+preciseClock(end)});
    const label=this.contentEl.createEl('label',{text:'Orario della divisione '});
    const input=label.createEl('input',{attr:{type:'time'}});
    const now=Date.now();
    input.value=formatTime(new Date(now>=+start+60000&&now<+end?now:(+start + +end)/2));
    this.contentEl.createEl('p',{text:'La prima parte conserva la nota. Puoi collegare la seconda dal pannello.'});
    const submit=this.contentEl.createEl('button',{text:'Dividi'});
    submit.addEventListener('click',async()=>{
      submit.disabled=true;
      try{
        await this.plugin.daily.splitSession(this.session.id,input.value,this.source);
        this.close();
      }catch(error){new Notice(error.message);}finally{submit.disabled=false;}
    });
  }
  onClose(){this.contentEl.empty();}
}

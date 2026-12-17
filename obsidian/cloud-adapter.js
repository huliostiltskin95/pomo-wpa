import { Modal } from "obsidian";

export function confirmTempvs(app, title, description) {
  return new Promise(resolve => {
    class Confirmation extends Modal {
      onOpen(){
        this.setTitle(title);
        this.contentEl.createEl("p",{text:description});
        const actions=this.contentEl.createDiv({cls:"tempvs-controls"});
        actions.createEl("button",{text:"Conferma",cls:"mod-warning"}).onclick=()=>{this.done=true;resolve(true);this.close();};
        actions.createEl("button",{text:"Annulla"}).onclick=()=>this.close();
      }
      onClose(){if(!this.done)resolve(false);this.contentEl.empty();}
    }
    new Confirmation(app).open();
  });
}

import {Modal, Notice} from 'obsidian';
import {canonicalTextPreview} from './daily-summary.js';
import {readableDuration} from './area-register.js';

export class DailyPlannerModal extends Modal {
 constructor(controller,file){
  super(controller.plugin.app);
  this.controller=controller;
  this.file=file;
 }
 onOpen(){
  const {contentEl,file,controller}=this;
  contentEl.createEl('h2',{text:'Pianifica la giornata'});
  contentEl.createEl('small',{text:file.path});
  const form=contentEl.createEl('form',{cls:'tempvs-form'});
  const input=(name,type,attrs={})=>{
   const label=form.createEl('label',{text:name});
   return label.createEl('input',{attr:{type,...attrs}});
  };
  const start=input('Inizio','time'),end=input('Fine','time');
  const minutes=input('Minuti lordi per sessione','number',{required:'',min:'1',step:'1',value:'30'});
  const count=input('Numero di sessioni','number',{min:'1',step:'1',placeholder:'1'});
  const area=form.createEl('label',{text:'Area'}).createEl('select',{attr:{required:'','aria-label':'Area'}});
  for(const item of controller.plugin.state.defaults.simple.areas)area.createEl('option',{value:item.name,text:item.name});
  const note=input('Nota','text',{placeholder:'Titolo oppure [[nota#sezione|alias]]'});
  const preview=form.createEl('code', {attr:{'aria-live':'polite'}});
  const error=form.createEl('div',{attr:{role:'alert'}});
  const save=form.createEl('button',{text:'Aggiungi alla giornata',cls:'mod-cta',attr:{type:'submit'}});
  const row=()=>{
   const time=start.value+(end.value?'-'+end.value:'');
   const name=note.value.trim();
   const link=name&&!name.startsWith('[[')?'[['+name+']]':name;
   const duration=end.value?(count.value?'x'+count.value:''):(Number(count.value)>1?count.value+'x':'')+minutes.value+'m';
   return [time,duration,link].filter(Boolean).join(' ');
  };
  const refresh=()=>{minutes.disabled=Boolean(end.value);count.placeholder=end.value?'Automatico':'1';preview.textContent=row();error.empty();};
  form.oninput=refresh;
  refresh();
  form.onsubmit=async event=>{
   event.preventDefault();
   if(save.disabled)return;
   save.disabled=true;
   try{
    if(end.value&&!start.value)throw Error('Indica anche l’orario di inizio.');
    await controller.appendPlannerRow(file,row(),area.value);
    this.close();
    new Notice('Riga aggiunta alla nota quotidiana.');
   }catch(e){error.textContent=e.message;}
   finally{save.disabled=false;}
  };
 }
 onClose(){this.contentEl.empty();}
}

export class CanonicalPreviewModal extends Modal {
 constructor(app,source,getAreas){super(app);this.source=source;this.getAreas=getAreas;}
 onOpen(){
  const el=this.contentEl;
  el.addClass('tempvs-text-preview');
  el.createEl('h2',{text:'Anteprima testuale TEMPVS'});
  el.createEl('p',{text:'Sintassi ordinaria. Prova il testo senza salvare: nessuna sessione, nota o consuntivo viene modificato. La verifica non accerta disponibilità oraria o sicurezza del salvataggio.'});
  const input=el.createEl('textarea',{attr:{'aria-label':'Testo TEMPVS di prova',rows:'8',style:'width:100%;box-sizing:border-box;resize:vertical'}});
  input.value=this.source;
  const check=el.createEl('button',{text:'Verifica sintassi',attr:{type:'button'}});
  const close=el.createEl('button',{text:'Chiudi anteprima',attr:{type:'button'}});
  close.addEventListener('click',()=>this.close());
  const output=el.createDiv({cls:'tempvs-text-preview-result',attr:{'aria-live':'polite'}});
  input.addEventListener('input',()=>{output.empty();});
  const refresh=()=>{
   output.empty();
   try{
    const {groups,diagnostics,warnings}=canonicalTextPreview(input.value,this.getAreas());
    if(diagnostics.length){
     const errors=output.createDiv({cls:'tempvs-daily-error',attr:{role:'alert'}});
     for(const d of diagnostics)errors.createEl('p',{text:(d.line?'Riga '+d.line+', colonna '+(d.focusColumn??d.column)+' · ':'')+d.code+(d.status==='incomplete'?' · Incompleta':'')+': '+d.message+(d.remedy&&d.remedy!==d.message?' '+d.remedy:'')});
     return;
    }
    output.createEl('p',{text:'Lettura sintattica riuscita (non salvata).'});
    for(const g of groups){
     const section=output.createEl('details');
     section.createEl('summary',{text:g.area+' · '+g.count+' sessioni · Budget '+readableDuration(g.budgetSeconds)+' · Programmato '+readableDuration(g.planned)+' · Consuntivo dichiarato '+readableDuration(g.recorded)+' · '+(g.remaining<0?'Eccedenza ':'Residuo ')+readableDuration(Math.abs(g.remaining))});
     for(const row of g.rows){
      const time=row.start?row.start+(row.dayOffset?' (+1g)':'')+(row.offset?' +'+row.offset+'s':''):'Senza orario';
      section.createEl('p',{text:'Riga '+(row.sourceRow+1)+' · '+time+' · '+readableDuration(Math.round(row.minutes*60))+' · '+(row.planned?'Pianificata':'Consuntivo dichiarato')+(row.completedSeconds!=null?' ('+readableDuration(row.completedSeconds)+')':'')});
      const notes=row.members??row.linkedNotes??[];
      if(notes.length)section.createEl('small',{text:notes.map(n=>n.label||n.path).join(' · ')});
     }
    }
    for(const warning of warnings)output.createEl('p',{text:warning});
   }catch(error){output.createEl('p',{text:error.message,cls:'tempvs-daily-error',attr:{role:'alert'}});}
  };
  check.addEventListener('click',refresh);
  refresh();
 }
 onClose(){this.contentEl.empty();}
}

import {Modal} from 'obsidian';

const sections=[
  ['Programmare il tempo',[
    ['Prenotare due ore senza nota','10:00 2h','Dalle 10 alle 12. Puoi aggiungere il wikilink in fondo alla riga anche in seguito.'],
    ['Assegnare tempo senza fissare un orario','30m [[Tucidide]]','Per fissare l’inizio aggiungi l’ora davanti: 14:00 30m [[Tucidide]].'],
    ['Indicare inizio e fine','23:30-00:15 [[Storia antica]]','45 minuti lordi. La fascia prosegue oltre mezzanotte.']
  ]],
  ['Ripetere una sessione',[
    ['Dividere due ore in quattro sessioni','10:00 4x30m [[Tucidide]]','Quattro sessioni consecutive da 30 minuti lordi, ciascuna con 25 minuti di concentrazione e 5 di pausa.'],
    ['Decidere gli orari in seguito','2x30m [[Platone]]','Due sessioni da mezz’ora da programmare. Per inizi distanti puoi anche scrivere una riga per ogni orario.']
  ]],
  ['Daily precedenti',[
    ['Rileggere la vecchia sintassi','- [[Tucidide]] @2h = 4 +10:00','Le daily già scritte continuano a usare le regole originali.']
  ]]
];
export class ParserGuide extends Modal {
  onOpen(){
    const root=this.contentEl;
    root.addClass('tempvs-parser-guide');
    root.createEl('h2',{text:'Guida alla sintassi TEMPVS'});
    root.createEl('p',{text:'Apri un blocco per area. Scrivi l’orario se lo conosci, poi la durata e infine la nota se ti serve. Le durate comprendono le pause.'});
    root.createEl('pre').createEl('code',{text:'```TEMPVS @Personale\n06:30-07:30 [[gestione-personale#Routine mattutina|Routine mattutina]]\n30m [[gestione-personale#Routine pomeridiana|Routine pomeridiana]]\n```'});
    root.createEl('p',{text:'Le due routine assegnano 1 h 30 min a Personale. Per fissare anche un budget scrivi, per esempio, TEMPVS @Personale = 3h nella prima riga del blocco.'});
    for(const [title,examples] of sections){
      root.createEl('h3',{text:title});
      for(const [label,syntax,effect] of examples){
        const details=root.createEl('details');
        details.createEl('summary',{text:label});
        details.createEl('pre').createEl('code',{text:syntax});
        details.createEl('p',{text:effect});
      }
    }
    root.createEl('p',{text:'Nella nota scegli «Pianifica nota». TEMPVS propone la prima sessione libera oppure 30 minuti senza orario, entro il budget disponibile. Puoi cambiare giorno o area. Trovi lo stesso comando nella palette anche per le note senza blocco TEMPVS.'});
    root.createEl('p',{text:'Per attribuire parte di una fascia a un’altra nota, apri la sessione nel pannello e scegli «Dividi qui».'});
  }
  onClose(){this.contentEl.empty();}
}

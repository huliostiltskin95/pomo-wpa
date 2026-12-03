import {Modal} from 'obsidian';

const sections=[
  ['Una fascia o una durata',[
    ['Prenotare due ore di Studio senza nota','@2h +10:00','Dalle 10 alle 12. Puoi aggiungere il wikilink in seguito.'],
    ['Collegare una nota a una fascia','14:15-15:45 [[Storia antica]]','90 minuti lordi. Una fascia come 23:30-00:15 prosegue il giorno successivo.'],
    ['Assegnare tempo senza fissare un orario','- [[Tucidide]] @30m','30 minuti da programmare. Per questa forma scrivi il trattino, il link e la durata.']
  ]],
  ['Sessioni e pause',[
    ['Dividere due ore in quattro sessioni','- [[Tucidide]] @2h = 4 +10:00','Quattro sessioni consecutive da 30 minuti. Scrivi la nota prima di @durata e = numero. Se ometti +10:00, puoi scegliere gli orari in seguito.'],
    ['Scegliere inizi diversi','- [[Tucidide]] @2h = 2 +10 +15','Due sessioni da un’ora alle 10 e alle 15. Per le 15:30 puoi scrivere +1530.'],
    ['Usare un timer con pause regolari','- [[Tucidide]] @2h +10:00 -30m','Una fascia dalle 10 alle 12. Il ciclo lordo di 30 minuti comprende 25 minuti di concentrazione e 5 di pausa.']
  ]]
];
export class ParserGuide extends Modal {
  onOpen(){
    const root=this.contentEl;
    root.addClass('tempvs-parser-guide');
    root.createEl('h2',{text:'Guida alla sintassi TEMPVS'});
    root.createEl('p',{text:'Nella nota quotidiana apri un blocco per area. Le durate sono lorde e comprendono le pause.'});
    root.createEl('pre').createEl('code',{text:'```TEMPVS @Personale\n06:30-07:30 [[gestione-personale#Routine mattutina|Routine mattutina]]\n- [[gestione-personale#Routine pomeridiana|Routine pomeridiana]] @30m\n```'});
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
    root.createEl('p',{text:'Per attribuire parte di una fascia a un’altra nota, apri la sessione nel pannello e scegli «Dividi qui».'});
  }
  onClose(){this.contentEl.empty();}
}

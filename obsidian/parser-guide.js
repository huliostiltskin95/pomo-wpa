import {Modal} from 'obsidian';
const sections=[
 ['Budget per area','@Studio = 5h','Budget lordo della giornata.'],
 ['Sessioni consecutive','+09:00 2h','Quattro sessioni da 30 minuti (25+5).'],
 ['Senza orario','+ 1h','Due sessioni da programmare in seguito.'],
 ['Sessione con riferimento','+ 1h [[Nota#Heading]]\n+ 30m +09:30 [[Nota]]','Una sessione unica con riferimento facoltativo. Le task TEMPVS idonee dell’heading sono associate alla sessione.'],
 ['Ripetizioni esplicite','- 30m = 3 +09:00 @Studio','Tre sessioni da 30 minuti. Puoi indicare più inizi distinti oppure ometterli.'],
 ['Ciclo personalizzato','+11:00 1h30m (40m)','Due cicli di 40 minuti e uno di 10, sempre in rapporto 5:1.'],
 ['Dopo mezzanotte','+23:30 2h\n+25:30 30m','25:30 indica l’01:30 del giorno seguente.'],
 ['Task senza pausa','- [ ] Routine ⌚️1x3m!\n- [ ] Lettura ⌚️1x30m','Il suffisso ! esenta la task dalle pause automatiche. Una sessione mista conserva la pausa; dal pannello si può cambiare la regola per la singola sessione.'],
 ['Avvio di una task','TEMPVS: Pianifica task sotto il cursore','L’avvio preciso e la programmazione del residuo richiedono un registro per area (anche legacy) o una daily vuota. Le vecchie fasce senza registro restano leggibili e non sono convertite automaticamente.'],
 ['Sessione conclusa','+09:00 30m done [[Nota A]] [[Nota B]]','Le note sono facoltative e il tempo lordo viene suddiviso in parti uguali.'],
 ['Consuntivo automatico','C: 15m @Studio','Calcolato dalle sole sessioni concluse; non modificare a mano.'],
 ['Stima in una nota','T: 7h @Studio','Non riserva né contabilizza sessioni.'],
 ['Consuntivo facoltativo','T: 8/7h @Studio','8 ore effettive registrate manualmente su 7 stimate.']
];
export class ParserGuide extends Modal {
 onOpen(){
  const root=this.contentEl;root.addClass('tempvs-parser-guide');
  root.createEl('h2',{text:'Guida TEMPVS · tempo per area'});
  root.createEl('p',{text:'La daily è l’unica fonte del tempo giornaliero. I riferimenti alle note o agli heading sono facoltativi; puoi aggiungerli prima o dopo la sessione.'});
  root.createEl('pre').createEl('code',{text:'@Studio = 5h\n+10:00 1h\n+ 1h\n+15:00 1h30m\n\n@Personale = 2h\n+18:00 30m'});
  for(const [title,syntax,effect] of sections){
   const details=root.createEl('details');details.createEl('summary',{text:title});
   details.createEl('pre').createEl('code',{text:syntax});details.createEl('p',{text:effect});
  }
  root.createEl('p',{text:'Riordina o alterna le sessioni per area. Le stime nelle note e i consuntivi manuali non alterano la daily.'});
 }
 onClose(){this.contentEl.empty();}
}

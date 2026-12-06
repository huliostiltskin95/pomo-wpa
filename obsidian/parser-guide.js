import {Modal} from 'obsidian';

const sections=[
  ['Sessioni condivise',[
    ['Distinguere sessione e quota','- [ ] Bibliografia ⌚️1x30m=5m @Studio','La sessione dura 30 minuti lordi. La task riceve 5 minuti nella propria nota. Con =90s puoi indicare una quota in secondi.'],
    ['Ripartire il tempo','Gestisci task → Aggiungi task','Tre task senza quota ricevono 10 minuti ciascuna. Se la prima indica =6m, le altre due ne ricevono 12 ciascuna. Con sole quote esplicite il residuo resta alla nota principale, se presente.'],
    ['Alternare le attività','Alterna le sessioni della giornata','Controlla l’anteprima e applicala alla daily. Il limite è 60 minuti lordi. Blocca sessione mantiene un orario fisso. Puoi annullare finché la daily coincide e le sessioni sono future.']
  ]],
  ['Task Markdown',[
    ['Stimare e usare i suggerimenti','- [ ] Lettura ⌚️3x30m','90 minuti lordi. Digita tempus oppure ⌚ nella task. Scegli una durata proposta o personalizzata. Dopo il parametro, + suggerisce un orario.'],
    ['Programmare direttamente','- [ ] Lettura ⌚️3x30m +12:09','La daily riceve 12:09, 12:39 e 13:09. Puoi anche indicare tre inizi distinti. La scadenza di Tasks resta indipendente.'],
    ['Assegnare sessioni e leggere i conteggi','Pianifica task → Assegna sessioni libere o budget','Scegli area e giorno. Lo storico separa stima, programmazione e tempo svolto. Ogni sessione vale una volta anche nel totale della nota e dell’area.'],
    ['Spostare le sessioni','Riordina sessioni → ⠿ oppure ↑ ↓','Seleziona una o più sessioni. Su touch tieni premuta la maniglia. La daily conserva gli intervalli liberi. Annulla riordino ripristina gli orari.'],
    ['Distribuire il lavoro','Pianifica task → Giorno','Programma una parte delle sessioni e scegli un’altra data per le successive. La daily conserva gli orari esatti anche quando la task mostra soltanto la stima.']
  ]],
  ['Programmare il tempo',[
    ['Prenotare due ore senza nota','10:00 2h','Dalle 10 alle 12. Puoi aggiungere il wikilink in fondo alla riga anche in seguito.'],
    ['Assegnare tempo senza fissare un orario','30m [[Tucidide]]','Quando decidi l’orario, aggiungilo dove preferisci: 30m [[Tucidide]] 14:00 equivale a 14:00 30m [[Tucidide]].'],
    ['Indicare inizio e fine','23:30-00:15 [[Storia antica]]','45 minuti lordi. La fascia prosegue oltre mezzanotte.']
  ]],
  ['Ripetere una sessione',[
    ['Usare la stessa durata per tutta l’area','Studio 4h -30m','Otto sessioni da 30 minuti. Nel pannello puoi fissare un orario o collegare una nota. Ogni assegnazione riduce il budget libero della giornata.'],
    ['Fissare solo l’inizio','Studio 4h -30m\n+08:00 [[Tucidide]]','Una sessione da mezz’ora alle 08:00. Puoi omettere il wikilink e aggiungerlo in seguito.'],
    ['Suddividere una fascia in parti uguali','Lavoro\n08:00-08:55 x2','Due sessioni da 27 min 30 s, con 22 min 55 s di concentrazione e 4 min 35 s di pausa ciascuna. La seconda inizia alle 08:27:30.'],
    ['Mantenere una fascia intera','Studio 4h -30m\n09:00-10:10\n15:00-16:00 x1','La prima fascia crea due sessioni da 30 minuti e una da 10. x1 mantiene intera la seconda fascia da un’ora.'],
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
    root.createEl('p',{text:'Apri un solo blocco tempus nella daily. Scrivi il nome dell’area e, se vuoi, il suo budget. Ogni attività appartiene all’area che la precede. Le durate comprendono le pause.'});
    root.createEl('pre').createEl('code',{text:'```tempus\nStudio 5h\n10:00 2x30m [[Tucidide]]\n1h [[Storia antica]]\n15:00-16:30\n\nPersonale\n18:00 30m [[gestione-personale#Routine serale]]\n```'});
    root.createEl('p',{text:'Studio ha 3 h 30 min assegnate e 1 h 30 min libere. Puoi cominciare con la sola riga Studio 5h.'});
    for(const [title,examples] of sections){
      root.createEl('h3',{text:title});
      for(const [label,syntax,effect] of examples){
        const details=root.createEl('details');
        details.createEl('summary',{text:label});
        details.createEl('pre').createEl('code',{text:syntax});
        details.createEl('p',{text:effect});
      }
    }
    root.createEl('p',{text:'Nelle sezioni come Studio o Studio 4h la durata predefinita deriva dai minuti di focus nelle impostazioni. Con 25 minuti di focus il ciclo lordo dura 30 minuti. Un valore come -60m vale solo per quell’area e quella daily. xN ha la precedenza. Se la divisione non è esatta, i primi cicli ricevono un secondo in più.'});
    root.createEl('p',{text:'Nella nota scegli «Pianifica nota». Puoi collegarla a una sessione con orario, prendere una sessione dal budget libero o inserire una durata diversa. Trovi lo stesso comando nella palette anche per le note senza blocco TEMPVS.'});
    root.createEl('p',{text:'Per attribuire parte di una fascia a un’altra nota, apri la sessione nel pannello e scegli «Dividi qui».'});
  }
  onClose(){this.contentEl.empty();}
}

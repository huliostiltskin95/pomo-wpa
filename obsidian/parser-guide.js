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
    ['Definire il budget dell’area','@Studio = 5h','Le attività appartengono all’area soprastante. Il budget non assegnato è disponibile dal pannello.'],
    ['Prenotare due ore','+09:00 2h [[Ovidio]]','Quattro sessioni consecutive da 30 minuti lordi, dalle 09 alle 11.'],
    ['Lasciare l’orario in sospeso','+ 1h [[Virgilio]]','Due sessioni da 30 minuti senza orario. Il + rimane obbligatorio.'],
    ['Personalizzare il ciclo','+11:00 1h30m (40m) [[Seneca]]','Due cicli da 40 minuti e uno da 10, sempre in rapporto 5:1.'],
    ['Superare mezzanotte','+23:30 2h\n+25:30 30m','La prima attività termina all’01:30 del giorno seguente; +25:30 significa 01:30 della stessa notte.'],
    ['Collegare una nota','+14:00 1h [[Nota#Sezione|Titolo]]','Il blocco renderizzato mostra stima e tempo lordo nelle daily, senza duplicare la stima nel Markdown.']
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
    root.createEl('p',{text:'Apri un solo blocco TEMPVS nella daily. Ogni area ha un budget; le righe seguono l’ordine +ORARIO DURATA (CICLO) [[NOTA]], senza elenchi. Le durate comprendono le pause.'});
    root.createEl('pre').createEl('code',{text:'```tempus\n@Studio = 5h\n+10:00 1h [[Tucidide]]\n+ 1h [[Storia antica]]\n+15:00 1h30m\n\n@Personale = 2h\n+18:00 30m [[gestione-personale#Routine serale]]\n```'});
    root.createEl('p',{text:'Studio ha 3 h 30 min assegnate e 1 h 30 min libere. Puoi cominciare con la sola riga @Studio = 5h.'});
    for(const [title,examples] of sections){
      root.createEl('h3',{text:title});
      for(const [label,syntax,effect] of examples){
        const details=root.createEl('details');
        details.createEl('summary',{text:label});
        details.createEl('pre').createEl('code',{text:syntax});
        details.createEl('p',{text:effect});
      }
    }
    root.createEl('p',{text:'Nel formato canonico il ciclo predefinito è 30 minuti lordi (25+5). Indica una durata diversa tra parentesi tonde; l’eventuale resto crea una sessione più breve. Il pannello ordina gli orari, la daily mantiene le aree.'});
    root.createEl('p',{text:'Nella nota scegli «Pianifica nota». Puoi collegarla a una sessione con orario, prendere una sessione dal budget libero o inserire una durata diversa. Trovi lo stesso comando nella palette anche per le note senza blocco TEMPVS.'});
    root.createEl('p',{text:'Per attribuire parte di una fascia a un’altra nota, apri la sessione nel pannello e scegli «Dividi qui».'});
  }
  onClose(){this.contentEl.empty();}
}

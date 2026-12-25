import {PILOT_PROFILE,DAILY_AUTHORITY} from './pilot-profile.js';
import {Modal} from 'obsidian';
import {dailyGuideExamples,taskGuideExamples} from './parser-guide-examples.js';

const secondary=[
 ['Ripetizioni esplicite (legacy)','- 30m = 3 +09:00 @Studio','Tre sessioni da 30 minuti. Usa più inizi distinti oppure omettili.'],
 ['Stima in una nota','T: 7h @Studio','Non riserva né contabilizza sessioni.'],
 ['Consuntivo automatico','C: 15m @Studio','Derivato dalle sessioni concluse; non modificare a mano.'],
 ['Consuntivo facoltativo','T: 8/7h @Studio','8 ore registrate manualmente su 7 stimate; non crea credito giornaliero.']
];
export class ParserGuide extends Modal {
 onOpen(){
  const root=this.contentEl;root.addClass('tempvs-parser-guide');
  root.createEl('h2',{text:'Guida TEMPVS · tempo per area'});
  root.createEl('p',{text:'La daily è l’unica fonte del tempo giornaliero. Budget, stima, tempo lordo e concentrazione effettiva restano distinti. Le attività della routine si completano alla scadenza.'});
  const section=(title,examples)=>{
   root.createEl('h3',{text:title});
   for(const {title,source,effect} of examples){
    const details=root.createEl('details');details.createEl('summary',{text:title});
    details.createEl('pre').createEl('code',{text:source});details.createEl('p',{text:effect});
   }
  };
  section(PILOT_PROFILE?'Daily · sintassi corrente':'Daily · sintassi ordinaria',dailyGuideExamples.filter(e=>!e.candidate&&!e.coordinated&&(!PILOT_PROFILE||!e.title.startsWith('Riferimenti ·'))));
  if(DAILY_AUTHORITY){
   root.createEl('h3',{text:'File e routine native'});
   root.createEl('p',{text:'Nel blocco tempvs della nota inserisci la stima, per esempio @Studio 15m. Nella daily collega la nota con [[Studio]] oppure indica una fascia esplicita.'});
   root.createEl('pre').createEl('code',{text:'## Lettura\n```tempvs-routine\n2m Leggi\n1m Elabora\n3m Ripeti a voce\n```'});
   root.createEl('p',{text:'Nella daily sotto @Studio = 1h inserisci [[Studio#Lettura]] oppure +09:00 [[Studio#Lettura]]. TEMPVS calcola 6 minuti. Un solo blocco per titolo. La sezione madre resta libera.'});
   root.createEl('p',{text:'Alla scadenza parte l’attività successiva. Avanti interrompe, Completa chiude in anticipo. Pausa sospende il lavoro e alla ripresa sposta solo le sessioni che si sovrappongono. La daily conserva gli esiti e governa gli orari.'});
  }else{
   if(PILOT_PROFILE)root.createEl('p',{text:'Associa risorsa: scegli un file o heading nella sessione. Le task ordinarie sono consultabili e completabili nel pannello Task; non ricevono quote individuali. L’ordine temporaneo appartiene alla sessione. Una sola risorsa composta da task con ! avvia una routine senza pause. Imposta la fascia nella daily; durante la pausa puoi associare una risorsa alla prossima sessione senza aprire il vault.'});
   if(PILOT_PROFILE){
    root.createEl('h3',{text:'Timer delle task di un heading'});
    root.createEl('pre').createEl('code',{text:'@Studio = 1h\n+09:00 1h (1h) [[Storia#La rivoluzione francese]]'});
    root.createEl('p',{text:'Il Timer cerca le task stimate nell’heading e nei sotto-heading. Usa le task disponibili, l’ordine della sessione e le priorità applicabili. Una stima può occupare solo il residuo della fascia. Il tempo libero resta disponibile per il lavoro.'});
    root.createEl('p',{text:'Sospendi ferma il lavoro e Riprendi riavvia lo stesso segmento. A zero scegli Prosegui per misurare lo sforamento oppure Avanti per chiudere il segmento. Puoi passare oltre anche in anticipo. La checkbox si completa separatamente.'});
    root.createEl('p',{text:'Pause programmate e task successive conservano le proprie durate. Controlla la fine aggiornata e l’avviso di sovrapposizione prima di decidere se modificare la daily.'});
   }
   section('Task Markdown · sintassi ordinaria',taskGuideExamples.filter(e=>!e.candidate));
   root.createEl('h3',{text:'Programmazione e diagnostica'});
   root.createEl('p',{text:'TEMPVS: Pianifica task sotto il cursore. L’avvio preciso e la programmazione del residuo richiedono un registro per area (anche legacy) o una daily vuota. Le vecchie fasce senza registro restano leggibili e non sono convertite automaticamente (Q10).'});
  }
  root.createEl('h3',{text:'Controllo della daily'});
  root.createEl('p',{text:'Un errore nella daily impedisce il nuovo piano. Controlla riga, colonna e rimedio; un prefisso incompleto non è una sessione valida. Il riepilogo è di sola lettura.'});
  if(!DAILY_AUTHORITY)root.createEl('p',{text:'Un heading con marker di gruppo storico non viene materializzato automaticamente se ciò perderebbe la deduplicazione: il testo resta intatto e viene segnalata l’esclusione (Q06).'});
  root.createEl('p',{text:'Nel blocco canonico, Prova sintassi TEMPVS apre una bozza separata: puoi modificare il testo, premere Verifica sintassi e consultare durate, budget e sessioni. Chiudi anteprima senza modificare la daily. Non è una verifica delle sovrapposizioni o del salvataggio.'});
  root.createEl('p',{text:'Se compare una correzione formale, copiala esplicitamente e incollala solo nella riga indicata dopo averla controllata. Non vengono corretti automaticamente orari, durate o consuntivi.'});
  root.createEl('p',{text:'Nel singolo blocco canonico, digita @ e parte del nome dell’area oppure un budget con quantità senza unità. Se l’editor di Obsidian mostra il completamento, scegli esplicitamente l’area o m/h. Nessuna quantità viene inserita automaticamente.'});
  root.createEl('h3',{text:PILOT_PROFILE?'Grammatica corrente':'Grammatica candidata · non ancora attivata'});
  root.createEl('p',{text:(PILOT_PROFILE?'Aggiorna tutti i dispositivi prima di usare la nuova sintassi nel vault sincronizzato e conserva una copia di sicurezza. ':'Gli esempi seguenti descrivono il contratto futuro, non abilitano alcuna funzionalità. ')+'Il residuo di una stima breve usa soltanto il lordo registrato e le prenotazioni non ambigue, mai il focus misurato (Q08).'});
  section(DAILY_AUTHORITY?'Daily · sintassi semplificata':'Daily e task · sintassi semplificata', [...dailyGuideExamples.filter(e=>e.candidate),...taskGuideExamples.filter(e=>!DAILY_AUTHORITY&&e.candidate)].map(e=>PILOT_PROFILE?{...e,effect:e.effect.replace('Solo profilo candidato; non usare prima dell’attivazione.','Sintassi corrente: aggiorna prima tutti i lettori del vault.')}:e));
  if(DAILY_AUTHORITY){
   root.createEl('h3',{text:'La daily fa fede'});
   root.createEl('p',{text:'Modifica direttamente le righe. Le sessioni canoniche semplici completamente trascorse diventano consuntivi lordi, anche senza timer. Le sessioni future restano pianificate; done=...s consente una rettifica precisa. Cambiare o cancellare la riga sostituisce il credito precedente.'});
   root.createEl('p',{text:'L’archivio sperimentale beta.3 non viene più utilizzato. Non riattivarlo: le vecchie cartelle e i backup rimangono intatti. I marker R011 eventualmente presenti vengono rimossi dal solo blocco TEMPVS dopo una lettura valida.'});
   root.createEl('p',{text:'Le attribuzioni avanzate di task e le precisioni storiche continuano a usare i relativi metadati compatibili. Il focus misurato è distinto dal lordo dedotto dalla daily.'});
  }
  root.createEl('h3',{text:'Timer continui · indipendenti dalle sessioni'});
  root.createEl('pre').createEl('code',{text:'~20:00 16h Digiuno'});
  root.createEl('p',{text:'Orario di inizio nella data della daily, durata in d/h/m ed etichetta libera. Puoi usare 1d2h30m o 90m; limite tecnico 365 giorni. Non occupano budget o aree, non creano pomodori e possono sovrapporsi a qualsiasi attività. La fine si calcola sulla durata realmente trascorsa, anche durante il cambio dell’ora legale. Modifica o cancella la riga per aggiornare il timer. Nessun allarme automatico.'});
  section('Precisione · aggiornamento coordinato necessario',dailyGuideExamples.filter(e=>e.coordinated));
  section('Forme secondarie e stime nelle note',secondary.map(([title,source,effect])=>({title,source,effect})));
  root.createEl('p',{text:'Non riscrivere automaticamente le vecchie daily. Riordina o alterna le sessioni per area soltanto con i comandi espliciti.'});
 }
 onClose(){this.contentEl.empty();}
}

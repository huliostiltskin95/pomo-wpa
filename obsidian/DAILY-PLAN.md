## Sessioni condivise e alternanza

In una task, `⌚️2x30m=5m` richiede due sessioni da 30 minuti con una quota di 5 minuti per sessione. Puoi usare anche i secondi, per esempio `⌚️1x30m=90s`. Aggiungi un inizio come prima, con `+12:09`. Se serve indicare l’area della task, scrivi `@Studio` dopo il parametro. La spunta, la scadenza, la priorità e le dipendenze di Obsidian Tasks restano disponibili.

Nella daily apri **Gestisci task → Aggiungi task**, seleziona le attività e conferma. Puoi associare task di note diverse alla stessa area. Per partire da una task scegli **Pianifica task → Associa a una sessione esistente**. Le sessioni compatibili con capacità sufficiente compaiono per prime. Una task può comparire in più sessioni. **Rimuovi** libera la sua quota. Le frecce cambiano l’ordine interno. Per trasferirla nella stessa daily usa la maniglia o **Trasferisci**.

| Sessione da 30 minuti | Quote delle task | Residuo |
| --- | --- | --- |
| Tre task senza quota | 10, 10 e 10 minuti | 0 |
| Prima task con `=6m` | 6, 12 e 12 minuti | 0 |
| Prima e seconda con `=5m` e `=10m` | 5 e 10 minuti | 15 minuti |

Le quote dei file si sommano. Due task da 5 e 10 minuti nella nota X e una da 15 nella nota Y attribuiscono 15 minuti a ciascuna nota. La giornata e l’area ricevono 30 minuti. Il residuo va alla nota principale, se presente. I secondi indivisibili vanno alle prime task automatiche. Una modifica oltre la capacità viene segnalata e conserva l’ultima assegnazione valida. La daily conserva le quote delle sessioni già iniziate. La chiusura di una task lascia indipendente il timer.

Apri **Alterna le sessioni della giornata** dal pannello o dalla palette. L’anteprima propone blocchi fino a 60 minuti lordi e indica gli eccessi inevitabili. Puoi includere la suddivisione delle sessioni lunghe. Per esempio, quattro mezz’ore su Tacito seguite da due su Platone diventano un’ora su Tacito, un’ora su Platone e un’ora su Tacito. Le date, gli spazi liberi e gli eventi Calendar delimitano le fasce. Le sessioni che intersecano un evento, quelle in corso, concluse o bloccate dal comando **Blocca sessione** conservano l’orario. Le righe ancora senza orario restano da programmare. **Annulla ultimo riordinamento automatico** ripristina la daily durante la stessa apertura di Obsidian, finché la nota coincide con l’anteprima applicata e le sessioni interessate sono future.

## Stimare e programmare dalle task

```markdown
- [ ] Lettura e schema ⌚️3x30m
  - [ ] Revisione ⌚2x30m +14:00 +17:00 🔼 📅 2026-12-13
```

La prima task stima 90 minuti lordi. La seconda programma due sessioni nella giornata della programmazione. La data 📅 resta la scadenza di Tasks. Un unico `+14:00` fa partire le sessioni consecutive, anche oltre mezzanotte. Scrivi `tempus` o `⌚` nella task per scegliere una stima, oppure `+` dopo la stima per scegliere un orario. Puoi riscrivere il parametro e le date di scadenza restano al loro posto.

Dal blocco della nota apri la task e scegli **Pianifica task**. Puoi avviare subito il timer, scegliere giorno, area e quantità oppure collegare sessioni libere, anche quando esiste solo un budget. Per una nota senza blocco usa il comando **Pianifica task sotto il cursore**. Se l’area della nota è ambigua, confermala in questa finestra. Per distribuire il lavoro su più giorni scegli la data a ogni assegnazione.

**Tempo in daily** mantiene il conteggio delle assegnazioni della nota. **Tempo svolto** comprende registrazioni e sessioni concluse. La task mostra stima, sessioni programmate e svolte, residuo o eccedenza e storico. La spunta Markdown resta manuale. Un riferimento a blocco e un commento gestito da TEMPVS legano gli orari alla giornata. La daily conserva il nome della task anche dopo la sua eliminazione.

In **Riordina sessioni** trascina la maniglia, oppure usa ↑ e ↓. Su touch tienila premuta. Le caselle permettono una selezione multipla, **Seleziona task** comprende le sue sessioni future. **Annulla riordino** ripristina la disposizione precedente finché la daily corrisponde e le sessioni sono ancora future. Se le durate non entrano negli spazi disponibili, il pannello segnala il conflitto. Le fasce di Calendar restano fisse. Per spostare una sessione in uno spazio libero preciso, usa **Modifica orario** nello storico della task.

Gli orari della task si aggiornano quando tutte le sessioni sono rappresentabili sulla stessa giornata. Per una programmazione parziale o distribuita consulta le daily e lo storico della task. La stima conserva il numero di sessioni scelto.

## Durata delle sessioni nella daily

```tempus
Studio 4h -30m
09:00-11:00
15:00-16:00 x1

Lavoro 4h -30m
08:00-08:55 x2

Personale 4h -60m
18:00-20:00
```

Il budget e le durate comprendono la pausa. Per Studio la prima fascia occupa quattro sessioni da mezz’ora, la seconda una da un’ora. Restano due sessioni libere da 30 minuti. Per Lavoro le due sessioni da 27 min 30 s comprendono ciascuna 22 min 55 s di concentrazione e 4 min 35 s di pausa. Per Personale restano due delle quattro sessioni da un’ora.

La durata dopo il trattino vale per l’area nella nota quotidiana in cui la scrivi. Nelle sezioni con il solo nome dell’area o con un budget semplice, TEMPVS usa altrimenti i minuti di focus delle impostazioni e aggiunge la pausa nel rapporto 5:1. Con 25 minuti di focus ottieni 30 minuti lordi. Una fascia termina sempre all’ora indicata, anche oltre mezzanotte. L’ultima sessione può essere più breve. Con `xN` scegli il numero di sessioni e con `x1` tieni intera la fascia. Gli eventuali secondi indivisibili vanno uno alla volta alle prime sessioni.

Con la sola riga `Studio 4h -30m` il pannello offre otto sessioni senza orario. Scegli **Collega nota** o **Imposta orario** per usarne una. Puoi anche scrivere `+08:00 [[Tucidide]]` sotto l’area per fissare una sessione della durata predefinita. Dalla nota di lettura scegli **Pianifica nota** e seleziona la durata disponibile. TEMPVS scrive l’assegnazione nella daily. Se poi fissi l’orario, aggiorna la stessa assegnazione. Le sessioni ancora libere sono calcolate sul budget residuo.

## Scrivere la daily

```tempus
Studio 5h
10:00 2x30m [[Tucidide]]
1h [[Storia antica]]
15:00-16:30

Personale
18:00 30m [[gestione-personale#Routine serale]]
```

Puoi iniziare con la sola riga **Studio 5h**. L’area vale fino al titolo successivo. Nell’esempio Studio ha 3 h 30 min assegnate e 1 h 30 min libere. Le durate sono lorde. Per fissare l’inizio puoi aggiungere l’orario davanti o in fondo alla riga. Una riga incompleta mostra un suggerimento nella vista lettura. Il pianificatore e il comando **Pianifica nota** aggiungono l’attività sotto la sua area.

## Fasce e divisione dal pannello · 0.8.9

```TEMPVS @Studio
14:15-15:45 [[Storia antica]]
23:30-00:15
```

Le due fasce valgono rispettivamente 90 e 45 minuti lordi. Aggiungi `= 8h` dopo il nome dell’area se vuoi vedere anche il residuo. Un intervallo con inizio e fine uguali richiede una durata esplicita.

Su una fascia pianificata scegli **Dividi qui**, indica l’orario interno e conferma. La prima riga conserva la nota, la seconda può riceverne una diversa. Il timer sul dispositivo conserva il ciclo di concentrazione e pausa. Se dividi dopo mezzanotte, TEMPVS indica il giorno successivo con `+1d`.

## Fasce facoltative per una stessa attività

```TEMPVS
Studio = 8h
- [[Psicologia dello sviluppo]] @1h = 2 10:00-10:30; 12:30-13:00
```

Con più fasce separate da punto e virgola, ogni fascia crea una sessione. Le due mezz’ore valgono insieme un’ora per la nota e per Studio. Le fasce possono avere durate diverse e attraversare la mezzanotte. In alternativa, scrivi una fascia complessiva. Con `@1h = 2 15:00-16:00` ottieni due sessioni consecutive, dalle 15:00 alle 15:30 e dalle 15:30 alle 16:00. La fascia complessiva o la somma delle singole fasce deve coprire la durata dichiarata. Con il solo inizio, per esempio `@1h = 2 +16:00`, TEMPVS calcola la fine alle 17:00. Puoi omettere tutte le fasce per registrare la durata senza fissare gli orari. Con le fasce puoi anche indicare l’area in fondo alla riga con `@Studio`. Se mancano sia l’intestazione sia l’area esplicita, viene usata la prima area nelle impostazioni.

Per fissare un inizio per sessione, separa gli orari con uno spazio. La riga `-[[Studiare]] @2h = 2 +15 +18` programma le 15–16 e le 18–19. Per indicare i minuti scrivi `+1530 +1830`. È valida anche la forma `+15:30 +18:30`. Con un solo inizio, le sessioni sono consecutive.

## TEMPVS 0.6.0 per Obsidian

Lo sviluppo di TEMPVS prosegue sul plugin Obsidian. Per installarlo o aggiornarlo con BRAT usa `huliostiltskin95/pomo-wpa`.

Nella nota quotidiana puoi cominciare con un promemoria, poi modificare la stessa riga quando decidi quanto tempo dedicarci e quando iniziare.

| Riga | Effetto |
| --- | --- |
| `[[Tacito#Agricola\|Agricola]]` | Promemoria nella daily, senza minuti o timer. |
| `30m @Studio [[Tacito]]` | Assegna 30 minuti lordi a Studio. Compare in **Da programmare**. |
| `14:30 30m @Studio [[Tacito]]` | Programma la stessa attività alle 14:30. |

Puoi spostare orario, durata, area e wikilink sulla riga. Usa `@` davanti al nome dell’area per distinguere questa assegnazione dalle precedenti forme di registrazione. Il collegamento alla nota è facoltativo. In lettura, fai clic sul link per aprire la nota, la sezione o il blocco. Nel testo sorgente usa Cmd-clic su Mac o Ctrl-clic su Windows e Linux.

## Budget lordo per area

```TEMPVS
Studio = 8h
- [[Psicologia dello sviluppo]] @60m +10:00
- [[Storia antica]] @90m
Personale = 8h
```

`Studio = 8h` e `Personale = 8h` indicano i totali lordi pianificati. Le intestazioni non occupano intervalli in agenda. Nell’esempio la prima attività occupa dalle 10:00 alle 11:00 sulla data della nota quotidiana. La seconda resta disponibile in agenda sotto **Da programmare** finché non aggiungi un orario nel testo o con **Imposta orario**. Il controllo delle sovrapposizioni confronta solo gli intervalli effettivi.

Le intestazioni precedenti come `Studio @8h` continuano a funzionare. Per migrare, modifica solo l’intestazione in `Studio = 8h`. Le sintassi storiche con orario o numero di pomodori continuano a usare le regole descritte sotto.

## Pianifica la giornata · 0.5.32

Dalla palette dei comandi scegli **Pianifica la giornata**. Controlla il nome della nota, compila orari, durata lorda, area e nota di riferimento e premi **Aggiungi alla giornata**. Per una fascia il riferimento è facoltativo. Per registrare un’attività senza orario lascia vuoti entrambi gli orari e indica la nota. Il comando usa la nota quotidiana aperta oppure quella di oggi se già presente. Aggiunge una riga al blocco TEMPVS e crea il blocco quando manca.

## Scrivere un blocco TEMPVS · 0.5.30

Nella nota quotidiana scrivi una riga per attività o fascia. Inizia con l’orario o la fascia, poi indica durata, area ed eventuali wikilink. Senza orario inizia direttamente con la durata.

```TEMPVS
30m Studio [[Tucidide]]
11:45 1h x2 Studio [[Platone#Repubblica|Repubblica]] [[Bibliografia]]
14:00-16:00 30m Personale
```

- **Attività** · Ora iniziale facoltativa, durata lorda totale, eventuale numero di pomodori (`x2`), area e wikilink. Un pomodoro è implicito. Senza orario la riga registra il tempo. Con un orario crea anche le sessioni in agenda. Il primo link riceve il credito, gli altri sono risorse.
- **Fascia** · Intervallo, durata lorda di ciascun pomodoro, area ed eventuali wikilink. La fascia dell’esempio crea quattro sessioni da 25 minuti di lavoro e 5 di pausa. Puoi aggiungere i wikilink in fondo o attraversare la mezzanotte.
- **Nota di lettura** · Per stimare il lavoro totale del file scrivi `@7h` da solo in un blocco TEMPVS. Per un obiettivo per area puoi invece aggiungere il denominatore al totale aggiornato dal plugin, per esempio `T: 30m/7h @Studio`.

La versione 0.5.29 con l’area per prima continua a funzionare, ad esempio `Studio 1h x2 11:45 [[Platone]]`.

## 0.5.28 · Elenco quotidiano

```TEMPVS
- [[Platone#Repubblica|Repubblica]] [[Bibliografia]] 30m +11:45 @Studio
- [[Spesa]] 15m @Personale
- [[Tucidide]] 1h = 2 @Studio
Studio +14:00-16:00 -30m
```

Ogni attività indica la propria area. Scrivi la durata lorda con unità (h, m o s). Un solo pomodoro è implicito. Con `= 2` dividi la durata fra due pomodori. L’orario facoltativo vale per i pomodori della riga. Una fascia crea sessioni consecutive anche oltre mezzanotte.

Il primo wikilink riceve subito il credito per l’intero file e per l’area. Gli altri sono risorse. Nella nota collegata puoi aggiungere un obiettivo al totale automatico, per esempio `T: 30m/7h @Studio`. Una correzione della nota quotidiana aggiorna il totale. Le sezioni seguenti documentano anche i formati storici.

## 0.5.27 · Orario di inizio facoltativo

`- [[Nota|Titolo]] 30m = 1 +11:45 @Studio` crea una sessione dalle 11:45 alle 12:15. Con più pomodori, l’orario indica l’inizio del primo. Ometti `+11:45` per registrare la durata senza orario.

## 0.5.26 · Registro per nota e area

Nella nota giornaliera scrivi una riga per attività:

```TEMPVS
- [[Nota su cui si lavora]] 2h = 4 @Studio
```

La riga registra due ore lorde in quattro pomodori da trenta minuti. Nella nota collegata TEMPVS crea o aggiorna una riga per area, sommando le giornate. Per fissare un obiettivo aggiungi il denominatore, ad esempio modifica `T: 2h @Studio` in `T: 2/7h @Studio`. Le correzioni alla nota giornaliera aggiornano il numeratore. Alias e sezioni accreditano il tempo al file di destinazione.

## 0.5.18 · stima lorda totale del file

In una nota di lavoro non giornaliera inserisci un blocco semplice:

```TEMPVS
@14h
```

`@14h` significa **14 ore lorde complessive** assegnate alla nota, senza obbligo di specificare un'area, il numero di sessioni o la loro durata. Sono accettati anche `@90m` e `@1,5h`. La direttiva deve essere l'unica riga non vuota del blocco; le sintassi precedenti `@Studio 20 -30m` restano compatibili, ma non si mescolano con la nuova stima totale.

Nella daily note collega il file come **primo** wikilink di una o più sessioni, ad esempio:

```TEMPVS
Studio +14:00-16:00 -60m [[zettel/Platone|Platone]] [[Materiale-di-consultazione]]
```

Il plugin calcola l'avanzamento dalla **concentrazione realmente registrata**, convertendola nel corrispondente tempo lordo usando la durata e le pause della sessione. Una sessione da 60 minuti (50 focus + 10 pausa) interamente lavorata accredita 60 minuti lordi alla nota; 25 minuti di focus misurato nella stessa sessione corrispondono a 30 minuti lordi. Le sessioni soltanto programmate, saltate o in pausa senza focus registrato non accreditano tempo; valgono anche le correzioni retroattive esplicite dal blocco giornaliero. Le stime e l'avanzamento compaiono nel blocco della nota, nel pannello «Note e stime» e, dopo sincronizzazione, nella PWA.

Solo il **primo wikilink** della sessione identifica la nota destinataria del tempo; gli altri rimangono risorse, senza duplicare il lavoro. I collegamenti possono includere alias e sezioni `[[nota#Sezione|Etichetta]]`. Il nome senza cartella viene risolto solo se non ambiguo fra le note con stima; in caso di omonimie usa il percorso completo. I crediti storici espliciti (`noteWork`) vengono conservati e non duplicati. Il progresso è calcolato in base alla nota principale attualmente collegata per la quota di lavoro non attribuita storicamente, quindi cambiare il link può riassegnare quella quota pregressa; non modifica il tempo misurato della sessione.

La stima è aggiornata modificando `@14h`, senza cancellare il lavoro già registrato. Il completamento della nota rimane manuale. Sono disponibili proiezioni in base alle sessioni giornaliere future, senza creare automaticamente alcuna prenotazione.

---

## 0.5.16 · un solo collegamento e gruppi compatti

Le sessioni consecutive con la stessa area e le stesse note sono raggruppate in una fascia espandibile. Il collegamento principale identifica la nota di lavoro; gli eventuali link aggiuntivi già presenti restano risorse rimovibili. Il selettore separato delle stime non compare più nell’agenda.

«Cambia nota» sul gruppo aggiorna tutti i suoi pomodori; nei dettagli modifica soltanto la singola sessione. Sono accettati percorsi e `[[nota#sezione|alias]]`, anche per note senza TEMPVS. Le modifiche scrivono nel blocco quotidiano e rifiutano di sovrascrivere modifiche della nota non ancora sincronizzate. Il tempo delle nuove sessioni è registrato nell’area; il credito storico delle note è conservato, senza ulteriori accrediti automatici. Le stime rimangono consultabili.

## 0.5.15 · note collegate alle sessioni

Nel blocco TEMPVS della nota quotidiana aggiungi uno o più wikilink dopo gli orari:

```TEMPVS
Studio +11:15-12:15 -30m [[Appunti|Lettura]] [[personal-management#Serie TV|Serie TV]]
```

Le note collegate non richiedono un blocco TEMPVS né una stima. Ogni sessione generata dalla riga conserva tutti i link, alias e riferimenti a sezioni o blocchi. Nel pannello laterale i titoli sono cliccabili; Ctrl/Cmd-clic apre in una nuova scheda. Aggiungere o rimuovere soltanto link conserva il tempo già misurato. I collegamenti sono risorse: non assegnano automaticamente credito alle stime delle note.

## 0.5.14 · la nota quotidiana guida l’agenda

Il blocco della daily note è il riferimento per la pianificazione di quella giornata. Al salvataggio, all’avvio e dopo un ripristino Dropbox il plugin riconcilia gli intervalli della nota con l’archivio: le vecchie prenotazioni della stessa giornata non possono bloccare un blocco valido con il messaggio «Le righe si sovrappongono a una sessione della giornata».

Le prenotazioni future non presenti nel blocco vengono rimosse con i normali identificativi di cancellazione. I vecchi intervalli avviati o conclusi vengono ritirati dall’agenda e non possono continuare ad azionare il timer o essere riscritti nel codice. I dati precedenti restano nella sessione archiviata (`dailyOriginal`); se un vecchio intervallo viene sostituito da un nuovo intervallo sovrapposto, il suo credito viene azzerato per evitare il doppio conteggio. Il lavoro passato non sovrapposto continua a essere conservato nello storico. Le altre giornate non vengono alterate; un intervallo effettivamente collegato a un’altra daily note non viene sovrascritto silenziosamente.

Sono sempre rifiutate le sovrapposizioni tra le righe della nota stessa. Un testo incompleto o non valido non modifica l’archivio. I file con il blocco corretto vengono riconciliati anche dopo l’aggiornamento del plugin, senza dover riscrivere le righe. Le aggiunte intenzionali dal pannello conservano l’aggiornamento bidirezionale già presente; gli archivi ricevuti da Dropbox vengono invece adattati alle note locali, senza reinserire vecchi slot nel testo.

L’agenda mostra anche gli intervalli conclusi della giornata selezionata. Il timer segue la sessione in corso; in attesa mostra area, focus previsto e inizio della prossima sessione. Un intervallo concluso esteso esplicitamente fino all’ora corrente torna operativo secondo gli orari corretti; lasciare il blocco invariato non riapre sessioni concluse manualmente.

Il caso dello screenshot è verificato con:

```TEMPVS
date: 2026-11-15
Personale +01:26-01:56 -30m
Studio +15:00-16:00 -60m
Svago +18:30-21:00 -120m
Studio +21:00-23:00 -60m
```

Risultato: cinque sessioni. La fascia Svago riserva 18:30–20:30 (100 minuti di focus e 20 di pausa) e lascia 30 minuti liberi, secondo la politica delle sessioni intere. Alle 20:25 il timer indica Pausa, Svago, 05:00; seguono Studio 21:00–22:00 e 22:00–23:00. I test includono vecchie sessioni sovrapposte, migrazione di collegamenti invariati, ripristino remoto, assenza di doppio credito, lettura del buffer non ancora salvato e UI del bundle con API Obsidian simulate. Non è un collaudo su un dispositivo iPad reale.

---

## 0.5.13 · correzione del tempo effettivo

Gli intervalli dei blocchi giornalieri si possono inserire e correggere anche dopo l'orario indicato. Le nuove righe trascorse e le righe trascorse modificate vengono registrate come lavoro svolto: il totale effettivo comprende solo il focus, al netto delle pause della sessione. Per esempio, `Studio +10:00-12:00 -30m` interamente trascorso registra 100 minuti di concentrazione con il rapporto 5:1.

Una fascia già presente e lasciata invariata conserva il tempo registrato dal timer: riaprire una nota non completa automaticamente tutta la pianificazione passata. Le righe future restano programmazione, con zero lavoro attribuito automaticamente. Per intervalli ancora in corso viene registrata solo la parte già trascorsa; il timer prosegue dal nuovo orario e una sospensione esistente resta attiva.

Le correzioni delle righe semplici conservano gli ID tramite il confronto con l'ultima versione del blocco. Se una fascia viene accorciata o cambia il numero di sessioni, gli slot sostituiti non sommano altro lavoro al totale: restano nell'archivio con credito azzerato e copia dei dati precedenti (`manualOriginal`). Le correzioni sono riconoscibili da `actualSource: manual` e dalla data `manualRecordedAt`; i campi sono preservati nei backup e in Dropbox. Eliminare del tutto una riga storica continua invece a nasconderla dal pianificatore, conservandone il lavoro registrato.

Lo storico associato viene aggiornato senza duplicare il credito. Se la sessione aveva lavoro assegnato a più note, i crediti vengono ridimensionati proporzionalmente mantenendo la quota non assegnata; se non aveva crediti e ha una nota assegnata, la correzione viene attribuita a quella nota. Il completamento delle note resta manuale. Le sovrapposizioni con altre prenotazioni o con lavoro registrato sono rifiutate, senza modificare l'archivio.

La sincronizzazione mantiene il comportamento automatico delle versioni recenti: modifica le righe nel codice Markdown e attendi il salvataggio. Il riquadro mostra i minuti effettivi degli intervalli con correzioni manuali. Le sintassi delle stime `@Studio 20 -30m` restano separate e non creano registrazioni di lavoro soltanto modificando una stima.

Verifiche: test unitari per correzioni retroattive, intervalli in corso, pause, mezzanotte, riduzione/estensione delle fasce, ID, storico, progresso delle note, duplicati e importazione invariata; test del controller automatico e del bundle UI con API Obsidian simulate. Il collaudo su un'installazione Obsidian/iPad reale resta da fare.

---

# Pianificazione automatica nella nota giornaliera

Da TEMPVS 0.5.9 è sufficiente un solo blocco per nota:

```TEMPVS
Studio +14:00-16:00 -60m
Personale +16:00-17:00 -60m
Studio +18:00-20:00 -60m
```

`-60m` è la durata lorda di ogni sessione, pause comprese. La prima riga crea due sessioni. Ogni sessione ha una fase di concentrazione e una pausa finale, calcolate automaticamente in rapporto esatto 5:1: -60m → 50 + 10, -30m → 25 + 5, -45m → 37 min 30 s + 7 min 30 s. Le impostazioni generali non cambiano questo rapporto. Le sessioni future già importate vengono corrette; quelle avviate o concluse lasciate invariate mantengono i dati originali. Una correzione esplicita aggiorna il tempo effettivo (0.5.13). Gli eventuali minuti insufficienti per un'altra sessione intera restano liberi e sono segnalati.

Modifica direttamente il blocco nell'editor della nota. Dopo circa 350 ms di quiete, anche prima del salvataggio automatico, le sessioni vengono aggiornate senza anteprima o conferma. Aggiunte, rimozioni e modifiche dal pannello del plugin si riflettono nello stesso blocco. Le fasce contigue equivalenti sono raggruppate. Il resto della nota non viene modificato.

La visualizzazione del blocco contiene soltanto testo e stato della sincronizzazione. Non vengono inseriti commenti identificativi o date automatiche nel testo. La data è ricavata dal nome della daily note, dal frontmatter `date` o dal formato configurato in Daily Notes. La direttiva facoltativa `date: YYYY-MM-DD` resta compatibile. Anche i vecchi commenti identificativi vengono letti e rimossi alla prima sincronizzazione.

Le righe incomplete o errate restano nella nota; l'archivio precedente viene conservato e l'errore viene mostrato sotto il blocco. Le modifiche non ancora salvate nell'editor vengono lette direttamente e non vengono sovrascritte. Il pannello segue la data della nota attiva quando aggiorni il blocco; gli errori compaiono anche nel pannello. Le sessioni iniziate o concluse restano conservate nello storico anche quando rimuovi le relative righe dal blocco; non impediscono la nuova programmazione. Un blocco svuotato rimuove le sessioni future collegate; rimuovere l'intero blocco non cancella l'archivio.

La sincronizzazione funziona anche con la nota chiusa, mentre Obsidian è aperto. All'avvio vengono lette le note Markdown con blocchi TEMPVS. Il comando di scollegamento sospende la sincronizzazione della nota per la sessione corrente e conserva le sessioni; per non ricollegarla al successivo avvio, togli l'etichetta TEMPVS dal blocco.

Aggiornamento: usa BRAT sul repository `huliostiltskin95/pomo-wpa`.

Da 0.5.10 è accettata anche l’etichetta TEMPUS (o tempus).

## Stime nelle note di lavoro

In una nota ordinaria (senza data), un blocco `TEMPVS` o `tempus` può contenere:

```TEMPVS
@Studio 20 -30m
@Studio 10 -60m
```

Ogni riga aggiunge un numero di sessioni della durata lorda indicata. Le due righe si sommano: 30 sessioni, 20 ore lorde, 16 ore e 40 minuti di concentrazione. Il rapporto lavoro/pausa è sempre 5:1. Si possono usare più aree, purché esistano nelle impostazioni. Un solo blocco per nota; stime e orari giornalieri vanno in note separate.

La nota e il pannello «Note e stime» mostrano il lavoro registrato, il residuo netto e lordo e le sessioni equivalenti ancora necessarie. Le equivalenze da 30 o 60 minuti sono alternative sullo stesso residuo, non quantità da sommare. L’ultima sessione equivalente può servire solo parzialmente.

Dalla nota usa **Pianifica nota**, disponibile anche nella palette per le note prive di blocco TEMPVS. Conferma la sessione libera proposta, oppure indica i minuti da destinare alla nota. Il giorno e l’area si cambiano nella stessa finestra. La voce **Tutte le sessioni libere** permette di collegare la nota a più righe insieme.

L’avanzamento comprende la concentrazione registrata dal timer e, da 0.5.13, le correzioni manuali degli intervalli con lavoro assegnato alla nota. Pause, sospensione, sonno del dispositivo, sessioni saltate e semplice programmazione non contano. Cambiare la nota di una sessione attribuisce soltanto il lavoro successivo alla nuova nota: quello già registrato resta alla precedente. «Segna completata» è una decisione manuale e non conclude le sessioni in calendario.

La proiezione giornaliera considera tutto il focus ancora disponibile nelle sessioni programmate per le aree della nota nel giorno visualizzato, anche se assegnate ad altre note: è l’ipotesi «se dedicassi tutti questi slot a questa attività», non una modifica della programmazione. Non assume una giornata lavorativa di durata arbitraria. In mancanza di slot, la proiezione non viene calcolata.

Modificare il blocco aggiorna la stima conservando l’avanzamento. Rimuovere il blocco nasconde la stima ma conserva i dati; reinserirlo nello stesso file la ripristina. Rinominare o spostare la nota mentre Obsidian è aperto conserva l’identità. Le stime, le assegnazioni e i progressi sono inclusi nel backup e nella sincronizzazione Dropbox; sono visibili anche nella PWA, che non legge direttamente i file del vault. La PWA permette di assegnare le note sincronizzate alle sessioni e registrarne il lavoro.

## Pianificazione per area e compito

```TEMPVS
Studio @8h
- [[Matematica#Fibonacci|Fibonacci]] @1h = 2
- [[Geografia#Vaticano|Vaticano]] @1h = 1
- [[Greco]] @6h = 12
Personale @4h
- [[Personale#Budapest|Budapest]] @1h = 2 +02:50
```

La riga dell’area indica il tempo disponibile. Ogni compito assegna la propria durata lorda a una sola nota e la divide in pomodori consecutivi. Budapest riceve un’ora e rimangono tre ore disponibili per Personale. Con Obsidian aperto il timer segue gli orari specificati. I conteggi si aggiornano anche alla riapertura e seguono le correzioni nel blocco.

Le durate accettano h, m e s. Senza unità si intendono ore. Una durata indivisibile distribuisce i secondi residui sui primi pomodori. Un orario si applica solo al compito sulla stessa riga. Un budget superato viene evidenziato nel pannello. Per una stima facoltativa della nota si può usare la proprietà YAML `tempvs: 8h` oppure il blocco di stima `@8h`.

## Formato precedente per sessione

```TEMPVS
date: 1995-01-01
Studio @2h 14:00 = 4
- [[Aritmetica]]
- [[Geometria|Geo]]
- [[Fisica]]
Personale @1h = 1
- [[Spesa]]
```

Ogni quota è registrata subito per intero, pause comprese. Le prime tre note ricevono 30 minuti ciascuna. La quarta quota di Studio conta solo per l’area. Spesa riceve 60 minuti senza orario. La data si può omettere nelle note quotidiane con data riconoscibile.

L’orario sull’area avvia una sequenza. Una riga come `- 16:00 [[Fisica]]` fissa un nuovo inizio e le sessioni successive proseguono da lì. Una riga con il solo trattino lascia la quota all’area. I minuti indivisibili sono distribuiti sulle prime sessioni. Il timer segue gli intervalli con orario. Il registro conserva la durata dichiarata anche con Obsidian chiuso.

Modificare la durata, il numero di quote o un wikilink aggiorna i totali. Le note senza stima compaiono nel pannello con il tempo svolto. Per una stima facoltativa si può usare la proprietà YAML `tempvs: 8h` oppure il blocco di stima `@8h`.


## Sessioni numerate e totali per heading (0.8.7)

```tempvs
- [[Nota]] @4h = 4
  - 1 +13:00
  - 2-3 +18:00
  - 4 +20:00
```

Le sottorighe non aggiungono durata: assegnano l'inizio a cicli già dichiarati. Un intervallo di numeri usa cicli consecutivi; un numero senza orario è valido. Lacune, numeri fuori intervallo, duplicati e conflitti sono segnalati senza cancellare il resto del registro. Un conflitto di sottoriga mantiene l'orario nel testo, ma non crea un secondo timer sovrapposto. Per scrivere elenchi nel blocco: Invio continua la lista, Tab indenta, Maiusc+Tab riduce il rientro; Invio su un elemento vuoto risale di un livello.

I registri `T:` seguono l'heading superiore, con un H1 iniziale unico come sommario dell'intera nota. Un collegamento `[[Nota#Heading|Alias]]` alimenta il registro della sezione e il totale globale, mentre `[[Nota]]` alimenta solo il totale globale. Le stime dopo la barra sono conservate. Non vengono attribuiti crediti a heading omonimi o non risolti. La nota quotidiana resta l'unica fonte dei tempi.

## Blocchi per area

~~~markdown
```TEMPVS @Studio = 8h
@2h +10:00
@30m +15:00 [[Storia]]
```
~~~

Il budget indica il tempo lordo previsto per l’area. Ogni riga crea un timer.
Puoi aggiungere il wikilink in fondo alla riga anche in seguito e inserire un altro blocco per un’altra area.

## 1.1 — Registrazione retrospettiva

La pianificazione per area è invariata. Quando un ciclo effettivamente seguito dal timer si conclude, il plugin separa la singola riga dal gruppo, mantenendo compatto il residuo. `done` identifica esplicitamente una sessione conclusa; soltanto dopo questo marcatore sono accettati i wikilink facoltativi. Esempio: `+09:00 30m done [[Ovidio]] [[Seneca]]`. Il consuntivo lordo è diviso in parti uguali tra file distinti, al secondo. Un termine anticipato conserva il tempo lordo trascorso in `done=450s`; la durata originaria della prenotazione non cambia. Per una sessione non osservata dal timer, il semplice trascorrere dell'orario non genera un consuntivo: l'utente può dichiarare `done` manualmente. Il consuntivo derivato `C: 15m @Studio` non sovrascrive le righe `T:` manuali. Il comando Ricalcola consuntivi delle note ricostruisce i dati dalle daily. Il write-back automatico è previsto per la grammatica canonica e compatta della 1.0; per vecchie grammatiche non rappresentabili senza perdita, la scrittura è rifiutata.

## Pausa immersiva

Quando la funzione è attiva, PAVSA copre la finestra di Obsidian all'inizio della pausa. Il conto alla rovescia rappresenta il timer esistente. Per tornare alle note, tieni premuto il pulsante per 3 secondi (configurabile tra 1 e 10), anche con Spazio o Invio tenuti premuti. La pausa prosegue e PAVSA non riappare fino alla pausa successiva. Le nuove installazioni hanno la funzione attiva; nelle installazioni esistenti si abilita da Impostazioni → Pausa immersiva. La modalità e-ink riduce gli aggiornamenti della barra e non usa animazioni. La schermata copre l'area della finestra, non il sistema operativo.

I timer avviati direttamente dal pannello in una daily ancora non canonica conservano anche i secondi/millisecondi e le impostazioni del ciclo nella riga esplicita `- @... @Area done`; non è necessario convertire preventivamente la daily.

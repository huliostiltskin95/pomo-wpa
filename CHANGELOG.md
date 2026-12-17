## TEMPVS 1.3.2-beta.2 — Timer individuale e sessioni elastiche

- Mantiene le novità della beta.1: agenda per task, checkbox Tasks e nuova occorrenza senza associazione temporanea ereditata.
- Nelle sequenze continue il quadrante mostra il countdown della task corrente. Scadenza e Skip fanno avanzare senza completare; Completa delega a Obsidian Tasks e avanza; il completamento tardivo di una task precedente non salta quella corrente. Continua task mantiene volontariamente la task oltre la stima e mostra il tempo eccedente. Rimane il timer della sessione quando la sequenza termina.
- Il countdown distingue tempo trascorso da focus osservato: un intervallo non osservato non crea crediti di lavoro. Le pause automatiche previste rimangono in vigore.
- Estensione automatica nelle sequenze canoniche compatibili, prima della fine della fase di lavoro: riserva incrementale di 60 secondi, scrittura protetta della daily e posticipo delle sole sessioni future che si sovrappongono nella stessa daily. Gli intervalli liberi assorbono il ritardo. Stime, ordine e associazioni invariati; nessuna modifica a Google Calendar, sovrapposizioni orarie segnalate.
- Limiti della prova: l'estensione non attraversa altre daily né sposta righe bloccate, storiche, non canoniche o fasce già divise/attribuite; in tali casi mostra un errore invece di riscriverle. Le sessioni ordinarie non continue conservano il motore precedente. La riserva di un minuto può precedere di pochi secondi lo sforamento effettivo e rimanere come tempo libero finale. Nessuna estensione garantita a plugin chiuso.
- Nessuna nuova grammatica, migrazione o archivio; il completamento rimane esplicito. Obsidian Tasks attivo e compatibile necessario per Completa.

**Prerelease BRAT per il collaudo personale.** Stabile 1.3.1 invariata. Backup prima dell'uso su una daily reale; verificare Skip, completamento anticipato/tardivo, sforamento con e senza pausa, consuntivi, riprogrammazione, riapertura, e-ink e sincronizzazione. Non è un'autorizzazione alla pubblicazione stabile.

## TEMPVS 1.3.2-beta.1 — Agenda per task e ricorrenze

- Nel pannello giornaliero le task aperte sostituiscono la riga generica della sessione: orari individuali nell’ordine delle quote già assegnate, con le pause rispettate nelle sequenze di lavoro. I controlli della sessione rimangono accessibili.
- Completamento manuale tramite checkbox e API ufficiale di Obsidian Tasks. La ricorrenza successiva conserva stima e regola di ripetizione, ma non eredita il riferimento TEMPVS, i suoi orari o il suo marcatore di pianificazione. La daily e il consuntivo rimangono invariati.
- Quando non restano task aperte, riappare la sessione ordinaria. Nessun arresto del timer o completamento implicito. Nessuna nuova grammatica o migrazione.
- Richiede Obsidian Tasks attivo e compatibile con apiV1.executeToggleTaskDoneCommand; una transizione di stato non riconosciuta viene rifiutata senza salvare. I riferimenti storici rimangono consultabili nel dettaglio.

**Prerelease BRAT per il collaudo personale.** La stabile 1.3.1 resta invariata. Provare una sessione singola, più task in una sessione, una ricorrenza e la riapertura del vault; controllare che le ore e i consuntivi non cambino. Backup consigliato.

## TEMPVS 1.3.1 — Sessioni daily senza pause

- Suffisso `!` dopo la durata canonica: `+10:55 15m!`, `+08:00 1h! (1h)`, `+08:00 2h!`. Disattiva le pause automatiche senza cambiare durata lorda, orario o suddivisione.
- Scrittura coerente dalla scelta Pause: disattivate in Gestisci task, preservazione nei consuntivi e nelle sessioni derivate. Le vecchie righe e i metadati storici rimangono leggibili.
- Guida interna, evidenziazione della sintassi e test di regressione aggiornati.
- Nessuna modifica al modello delle task, nessuna migrazione del vault, nessuna PWA o Dropbox.

**Aggiornamento coordinato:** aggiornare tutti i lettori del vault via BRAT prima di introdurre `!` nelle righe daily; 1.3.0 e precedenti non riconoscono questa forma. Conservare un backup. Il collaudo automatico non sostituisce la verifica sul dispositivo reale.

## TEMPVS 1.3.0 — Parser semplificato, daily autorevole e timer informativi

- Profilo definitivo collaudato nella beta.5: cicli lordi indipendenti dai riferimenti, stime brevi (`⌚️40m` → 30 + 10 minuti), orari distinti, pause esplicite e quote legacy preservate.
- Diagnostica strutturata, completamento editor, anteprima senza scritture e suggerimenti copiabili.
- Programmazione e avvio delle task, residui esatti al secondo, riprogrammazione e split protetti; il completamento delle task resta manuale.
- La daily fa fede per piano, tempo lordo e attribuzioni. Modificare o cancellare una riga rettifica il credito; il focus misurato è separato. Nessun archivio shadow attivo o migrazione massiva.
- Timer informativi indipendenti, ad esempio `~20:00 16h Digiuno`, oltre mezzanotte, senza credito di lavoro, budget o allarme automatico.
- Collaudo beta.5 positivo riferito dall'utente per editor, task, iPad, Boox/e-ink, Syncthing, rettifiche, timer, PWA esistente e ripristino.

**Aggiornamento coordinato:** conserva un backup e aggiorna tutti i lettori del vault prima di usare nuove forme non leggibili da 1.2.0. Il ramo di release Obsidian non pubblica la PWA. Le vecchie cartelle e i backup shadow non vengono cancellati.

## 1.2.0 — Sessioni flessibili e attribuzione per ciclo

- Riferimenti preventivi facoltativi nella daily: `+ 1h [[Nota#Heading]]` crea una sola sessione; `+ 30m +09:30 [[Nota]]` indica anche l'orario. Le righe ordinarie conservano la precedente suddivisione.
- Associazione iniziale delle task TEMPVS idonee dell'heading e delle sottosezioni, con durate individuali e controlli di date e dipendenze.
- Suffisso facoltativo `!` (es. `⌚️1x3m!`): esenzione esplicita dalle pause automatiche. Una sessione mista mantiene le pause; override manuale Auto / Attive / Disattivate.
- Timer unico per le sequenze di task; nessuna pausa aggiuntiva al passaggio tra task. Le stime non vengono ridotte per forzare l'inserimento.
- PAVSA: selezione e riprogrammazione delle sessioni future o senza orario; comando Avvia adesso nel pannello ordinario.
- Attribuzione retrospettiva durante la pausa finale e le pause interne di fasce esplicite: note, heading, task anche completate e quote effettive per ciclo. Le correzioni sostituiscono le quote precedenti; nessuna duplicazione del tempo o modifica delle checkbox.
- Daily come fonte autorevole, distinzione tra durata lorda e lavoro osservato, guida interna aggiornata.

Attiva il selettore in Impostazioni → Pausa immersiva per accedere ai pannelli di PAVSA.

**Limiti:** l'associazione da heading è iniziale, non dinamica; PAVSA riprogramma sessioni esistenti, non crea nuove righe. Alcune sintassi storiche prive di una riga di registro individuale non supportano l'attribuzione per ciclo. La divisione manuale di fasce già dotate di consuntivi per ciclo è bloccata. Collaudo su dispositivi reali ancora da eseguire; i test automatici costituiscono il gate di pubblicazione.

## 1.1.1 — Task durante la pausa

- Selettore facoltativo PAVSA e associazioni multiple nella daily; filtri temporali e dipendenze, stima residua e titolo delle note.
- Suddivisione prospettica del prossimo ciclo senza riavviare il timer; associazioni modificabili nel lavoro restante.
- Consuntivo delle task derivato dai cicli conclusi, senza completamento automatico delle checkbox.
- Integrazione in sola lettura con la cache di Obsidian Tasks quando disponibile; verifica di testo e pianificazione prima di salvare.

## 1.1.0

- Espansione progressiva delle sessioni concluse nelle daily canoniche e compatte.
- Attribuzione facoltativa a posteriori con `done` e uno o più wikilink; ripartizione per file distinto e consuntivo automatico `C:`, senza modificare le stime `T:`.
- Ricalcolo manuale, aggiornamento alla modifica dei link e ricostruzione dopo riavvio.
- Pausa immersiva PAVSA a tutta finestra, con pressione prolungata configurabile, chiusura volontaria senza alterare il timer, ripristino dopo riavvio e modalità e-ink.
- Suite di verifica aggiornata alla grammatica per aree e pubblicazione BRAT condizionata a tutti i test attivi.

## 1.0.0 — Pianificazione per aree

**Modifica incompatibile:** non è prevista la migrazione delle associazioni storiche.

- Le sessioni della daily appartengono esclusivamente alle aree, senza note o task.
- Sintassi canonica invariata al netto dei collegamenti: `@Studio = 5h`, `+09:00 2h (40m)`, `+ 1h`; disponibile anche `- 30m = 3 +09:00 @Studio` con più orari o nessuno.
- Stime indipendenti: `T: 7h @Studio`. Consuntivo manuale facoltativo: `T: 8/7h @Studio`; nessuna riscrittura automatica dalle daily.
- Alternanza per area; comandi di associazione e suggerimenti task rimossi.
- Timer, calendario, riordino e interfaccia e-ink conservati nel codice.

**Verifica di questa release:** compilazione e suite mirata alle nuove regole e al core. La suite storica di attribuzione alle note e il collaudo UI integrale non sono stati completati per questa major release; residui di codice legacy possono ancora essere presenti.

## 0.11.1

- Conserva secondi e millisecondi di avvio immediato del timer in metadati interni: la sintassi visibile resta `+HH:MM`.
- Include la nuova grammatica canonica della 0.11.0 e la relativa guida.

## 0.11.0

- Nuova sintassi canonica della daily: `@Studio = 5h`, `+09:00 2h (40m) [[Nota]]`, orario facoltativo, sessioni da 30 minuti lordi per default, orari estesi oltre mezzanotte.
- Riepilogo delle stime delle note collegate e dei tempi lordi attribuiti nelle daily, senza duplicare le stime nel Markdown.
- Riordino, alternanza, assegnazioni e split in formato canonico; le daily precedenti conservano la sintassi storica.
- Guida interna aggiornata e test di regressione.

## 0.10.0

- Associa più task alla stessa sessione, anche da note diverse della stessa area. Selezionale insieme, riordinale, trasferiscile o rimuovile dal pannello.
- Indica una quota opzionale con `⌚️1x30m=5m`. La daily conserva le quote esplicite, divide il residuo tra quelle automatiche e alimenta il registro di ciascuna nota al secondo.
- Alterna le sessioni con anteprima, blocco delle sessioni fisse, suddivisione facoltativa delle sessioni lunghe e annullamento.

## 0.9.1

- La maniglia mantiene il controllo del gesto dopo la pressione prolungata su touch. Il collaudo automatico verifica trascinamento con mouse e touch, selezione multipla e annullamento.

## 0.9.0

- Stima le task Markdown con `⌚️3x30m` e programmale con un solo orario o con un orario per sessione. L’editor propone durate e orari.
- Assegna timer, sessioni libere e budget a una task dal pannello della nota o dall’agenda. Le daily conservano i riferimenti e la descrizione storica.
- Consulta il tempo svolto per task e nota. La stima della nota e le spunte delle task rimangono indipendenti.
- Riordina le sessioni future con maniglia, selezione multipla e frecce. Gli orari vengono scritti nella daily. Puoi annullare l’ultimo riordino.

## TEMPVS 2.0.0 — Routine native e release stabili progressive

- Promozione della versione 1.3.2-beta.10 già verificata: nessuna nuova migrazione o modifica del motore rispetto alla beta.10.
- Le routine sono blocchi `tempvs-routine` sotto un heading, indipendenti dalle checkbox Markdown/Obsidian Tasks. La daily deriva la durata dalle attività e ospita i relativi esiti. La checklist si aggiorna automaticamente alla scadenza; Completa anticipa la chiusura, Avanti registra un'interruzione.
- Recupero delle routine arretrate: conserva solo il tempo osservato, registra come interrotta l'attività parziale e lascia le residue da svolgere. Concludi non posticipa gli impegni successivi; gli snapshot compatibili sono riconciliati senza perdita o duplicazione.
- **Compatibilità con la stabile 1.3.1:** le task individuali Markdown non vengono più pianificate/gestite dal Timer. Per le stime ordinarie usa un blocco `tempvs`; per le routine usa un blocco `tempvs-routine`. Il nuovo formato e i controlli sostituiscono il vecchio modello operativo: per questo il rilascio è major. Non riscrivere automaticamente le vecchie daily.
- **Aggiornamento:** da 1.3.1 o precedente conserva un backup del vault, verifica le vecchie pianificazioni in un vault di prova e aggiorna in modo coordinato tutti i dispositivi prima di usare la nuova sintassi. Da 1.3.2-beta.10 è sufficiente selezionare la versione stabile/latest in BRAT e aggiornare tutti i lettori; nessuna conversione aggiuntiva. Non installare una versione precedente su daily già aggiornate.
- Da ora in avanti GitHub pubblica soltanto release stabili MAJOR.MINOR.PATCH progressive, dopo verifica completa. Il collaudo di nuove modifiche avviene sui branch/PR e, quando necessario, in un vault di prova con gli artefatti CI. I tag e le release storiche restano disponibili per recupero. Il collaudo fisico sui propri dispositivi va distinto dai controlli automatici.

## TEMPVS 1.3.2-beta.10 — Recupero delle routine scadute

- Le attività avanzano alla scadenza anche senza premere Completa; la checklist resta in sola lettura.
- Una routine rimasta aperta oltre la fascia e riaperta dopo un'interruzione si conclude all'ultimo checkpoint osservato. Le attività già registrate restano intatte; la parziale è interrotta e le residue restano da svolgere.
- Concludi funziona anche dopo la scadenza e non riprogramma gli impegni successivi. La pausa nello stesso giorno resta recuperabile; una pausa abbandonata non blocca le giornate successive.
- Versione BRAT di collaudo: 1.3.2-beta.10. La stabile 1.3.1 resta invariata; conservare un backup della daily.

## TEMPVS 1.3.2-beta.9 — Checklist nella scheda della sessione

- La scheda mostra le attività in ordine e si aggiorna automaticamente con il timer.
- Completa registra la conclusione anticipata. Avanti segna l’interruzione. Alla scadenza la spunta compare automaticamente.
- Le attività ancora da svolgere rimangono visibili anche quando concludi prima la sessione. Il blocco tempvs-routine resta intatto.
- Installa la prerelease nel vault di collaudo dopo averne salvato una copia.

## TEMPVS 1.3.2-beta.8 — Routine native

- Inserisci un blocco `tempvs-routine` sotto un titolo e collega il titolo nella daily. La durata deriva dalla somma delle attività.
- Il timer registra scadenza, completamento anticipato e interruzione. Alla ripresa sposta solo gli impegni sovrapposti.
- Il supporto alle task individuali è stato rimosso. Per le stime dei file usa il blocco `tempvs`. Conserva una copia del vault prima della prova e verifica le vecchie pianificazioni in un vault separato.
- Versione di collaudo. Il formato delle routine richiede la stessa versione su tutti i dispositivi.

## 1.3.2-beta.7

- Timer individuali per le task di un heading, sospensione manuale, sforamento esplicito e consuntivo nella daily.

## TEMPVS 1.3.2-beta.6 — Layout Timer e riapertura task

Schede leggibili a larghezze ridotte, test di riapertura e conservazione dei consuntivi.

## TEMPVS 1.3.2-beta.5 — Aggiornamento task nel Timer

Aggiorna il riepilogo dopo modifiche alle risorse e aggiornamenti della cache Obsidian.

## TEMPVS 1.3.2-beta.4 — Riepilogo delle sessioni nel Timer

Descrizioni, risorse navigabili e task visibili nelle schede e nei gruppi chiusi. Restano i limiti funzionali della beta.3.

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

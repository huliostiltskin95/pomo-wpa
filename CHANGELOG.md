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

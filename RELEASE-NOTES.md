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

## TEMPVS 1.3.2-beta.7 — Timer delle task di un heading

In una sessione associata a un heading, il Timer propone le task idonee in sequenza. Ogni task ha un conto alla rovescia. A zero puoi proseguire con il cronometro o passare alla successiva. Puoi sospendere il lavoro o chiudere un segmento in anticipo. Il Timer aggiorna la fine prevista e segnala eventuali sovrapposizioni.

Per il collaudo con BRAT seleziona la versione 1.3.2-beta.7. La guida interna e la sezione “Timer delle task di un heading” nel repository contengono un esempio completo.

## TEMPVS 1.3.2-beta.6 — Layout e riapertura delle task

- Schede Timer adattate a pannelli stretti e titoli lunghi, con controlli accessibili al tocco.
- Test di completamento e riapertura delle task, con verifica che daily, pianificazione e consuntivi restino invariati.
- Collaudo personale riferito positivo per la tranche layout e riapertura.

### BRAT
Selezionare 1.3.2-beta.6. Conservare un backup della daily e delle note con task e aggiornare i lettori del vault. Restano aperti i limiti funzionali delle routine già documentati.

## TEMPVS 1.3.2-beta.5 — Aggiornamento dello stato delle task

- Il Timer aggiorna il riepilogo dopo la modifica di una nota ordinaria e dopo l’aggiornamento della cache Obsidian.
- Test di regressione sul completamento e sulla notifica alle viste.

### Collaudo BRAT
Selezionare 1.3.2-beta.5. Su una daily di prova completare una task della risorsa e controllare che il Timer mostri il nuovo stato senza riaprire la vista. Verificare anche la riapertura della task e la modifica del titolo. Conservare un backup della daily e delle note con task.

### Limiti
Restano i limiti funzionali della beta.4 sulle routine. La stabile 1.3.1 resta invariata.

## TEMPVS 1.3.2-beta.4 — Riferimenti visibili nel Timer

- Le schede mostrano descrizione, collegamenti alle risorse e task contestuali direttamente all’apertura. Nei gruppi chiusi ogni sessione resta identificabile.
- Collegamenti navigabili con destinazione file o heading, titolo della nota e riepilogo delle task senza duplicazioni.
- Test del riepilogo e correzione di un controllo di test dipendente dal fuso orario.

### Limiti e collaudo
Restano i limiti della beta.3, inclusi durata automatica delle routine, riesame delle task bloccate e riordinamento della coda attiva. Provare gruppi chiusi, risorse con heading, testi lunghi e aggiornamenti delle task su una daily di prova. Conservare un backup. La stabile 1.3.1 resta invariata.

## TEMPVS 1.3.2-beta.3 — Modello risorsa-first e routine (prerelease di collaudo)

### Funzionalità disponibili
- Associazione primaria di una sessione a file o heading; più risorse ordinarie facoltative. Pannello Task contestuale con gerarchia e stima residua, priorità, idoneità e completamento manuale tramite API Obsidian Tasks.
- Stime ordinarie indipendenti dal consuntivo. Ripartizione del tempo tra risorse senza duplicare secondi o alias. La daily resta la fonte autorevole.
- Riordinamento temporaneo delle task nelle sessioni future e ripristino dell'ordine; nessuna modifica dell'ordine nel file sorgente.
- Routine con `!`: acquisizione delle occorrenze all'avvio, sequenza di timer individuali senza pause; stime non ridimensionate quando la fascia è più breve. Il motore elastico esistente gestisce lo sforamento nei casi supportati. Le nuove task non entrano nello snapshot attivo.
- Pausa immersiva: selettore circoscritto di file/heading per una futura sessione della daily; niente apertura del vault o attribuzione retrospettiva alle singole task ordinarie.
- Guida integrata aggiornata.

### Limiti noti, non ancora coperti dal contratto finale UI-I007
- La durata della routine va ancora specificata nella daily; derivazione automatica e aggiornamento della fascia prima dell'avvio non completati.
- Se lo snapshot contiene task bloccate o non verificabili, l'acquisizione automatica è rifiutata con avviso. Il riesame dinamico delle task bloccate e il riordinamento della coda durante l'esecuzione sono ancora da implementare. L'acquisizione iniziale richiede un avvio osservabile; non viene ricostruita a posteriori.
- La sequenza usa i riferimenti di blocco Obsidian necessari al motore esistente, anche quando deve assegnarne uno. Non sono nuove associazioni permanenti di singole task ordinarie.
- La ripartizione tra risorse è automatica; rettifica manuale a posteriori e completa eliminazione dei percorsi task-first storici non incluse. Le associazioni storiche possono conservare i metadati precedenti. Il selettore pausa non riprogramma gli orari: usare la daily o il pannello ordinario.
- La beta è destinata al collaudo personale, non è una stabile né la chiusura dell'intera tranche UI-I007.

### Collaudo
Richiede Obsidian Tasks attivo e compatibile con apiV1.queryTasks e apiV1.executeToggleTaskDoneCommand. Effettuare un backup della daily e delle note con task prima della prova; verificare sessioni ordinarie, heading, routine senza dipendenze bloccanti, riapertura di una routine attiva, pausa immersiva e assenza di doppio credito. La stabile 1.3.1 e main non vengono modificati. Installazione BRAT selezionando 1.3.2-beta.3.

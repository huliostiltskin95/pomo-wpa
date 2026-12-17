## TEMPVS 1.3.2-beta.1 — Agenda per task e ricorrenze

- Nel pannello giornaliero le task aperte sostituiscono la riga generica della sessione: orari individuali nell’ordine delle quote già assegnate, con le pause rispettate nelle sequenze di lavoro. I controlli della sessione rimangono accessibili.
- Completamento manuale tramite checkbox e API ufficiale di Obsidian Tasks. La ricorrenza successiva conserva stima e regola di ripetizione, ma non eredita il riferimento TEMPVS, i suoi orari o il suo marcatore di pianificazione. La daily e il consuntivo rimangono invariati.
- Quando non restano task aperte, riappare la sessione ordinaria. Nessun arresto del timer o completamento implicito. Nessuna nuova grammatica o migrazione.
- Richiede Obsidian Tasks attivo e compatibile con apiV1.executeToggleTaskDoneCommand; una transizione di stato non riconosciuta viene rifiutata senza salvare. I riferimenti storici rimangono consultabili nel dettaglio.

**Prerelease BRAT per il collaudo personale.** La stabile 1.3.1 resta invariata. Provare una sessione singola, più task in una sessione, una ricorrenza e la riapertura del vault; controllare che le ore e i consuntivi non cambino. Backup consigliato.

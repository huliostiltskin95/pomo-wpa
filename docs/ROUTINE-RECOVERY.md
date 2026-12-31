# Recupero routine scadute — 1.3.2-beta.10

Baseline verificata: tag 1.3.2-beta.9, commit b1818db9dd1f501fa4ca62683780d70cf019880d.
La checklist della routine nativa è solo un risultato visuale; la scadenza avanza già il timer, senza un clic di completamento. Una sessione iniziata e non conclusa resta invece prioritaria nell'algoritmo di selezione. Se riaperta giorni dopo l'orario previsto, la beta.9 tratta tutto l'intervallo non osservato come sospensione da recuperare, può superare il limite di 24 ore o incontrare un impegno protetto e si blocca.

## Intervento e criteri
1. Recuperare automaticamente una routine già iniziata e riaperta oltre il proprio termine senza attribuire lavoro non osservato. Concludere al checkpoint verificabile, con attività parziale interrotta e attività residue conservate.
2. Non estendere una sessione chiusa né spostare appuntamenti successivi; preservare gli spostamenti precedentemente registrati.
3. Consentire la chiusura anche se il timer corrente non è ancora caricato. Una pausa esplicita può essere ripresa durante la giornata; se abbandonata fino a una giornata successiva, non deve monopolizzare il timer.
4. Verificare su routine sintetiche reali dal bundle: ripresa dopo più giorni, pausa prolungata, chiusura senza riscrivere altre fasce, quantità e stati conservati, reindicizzazione idempotente. Il blocco sorgente e le checkbox Markdown non cambiano.
5. Il collaudo ha rilevato un secondo difetto: alla reindicizzazione le daily prive di identificatore persistito possono ricevere un nuovo ID, facendo perdere l'osservazione locale. Riconciliare solo un checkpoint con corrispondenza esatta e univoca di daily, data, area, inizio, routine e metadati; testare il rifiuto di uno snapshot da altra daily.
6. Eseguire regressioni, typecheck, build, smoke, interop e UI E2E tramite il workflow Verify TEMPVS Obsidian. Il workflow storico publish-approved-1.3.2-beta.10 ha pubblicato dopo verifica completa. La correzione è promossa invariata in 2.0.0 e la pubblicazione corrente segue [RELEASE-POLICY.md](RELEASE-POLICY.md). Collaudo fisico da distinguere.

Nessun nuovo formato, nessuna migrazione di massa, nessun accesso al vault da parte delle Actions.

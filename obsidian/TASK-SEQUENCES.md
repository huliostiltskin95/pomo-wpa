# Sessioni e routine native

Da TEMPVS 2.0.0 le routine attive sono blocchi `tempvs-routine` collegati a un heading della daily. La durata deriva dalla somma delle attività; la checklist è un esito della singola sessione, senza modificare checkbox Markdown. Le attività avanzano automaticamente alla scadenza; Completa chiude in anticipo, Avanti interrompe. Una routine arretrata riaperta dopo la fascia termina al checkpoint osservato; le residue restano da svolgere. Vedi [README](../README.md) per esempio e aggiornamento.

## Storico del vecchio modello task individuali (non operativo in 2.0.0)

## Sequenze esplicite e routine
Le durate individuali costituiscono tempo di lavoro interno alla sessione e non producono pause fra le task. La sequenza e il regime di pausa sono indipendenti.

- `⌚️1x30m`: comportamento Pomodoro tradizionale.
- `⌚️1x30m!`: unità di lavoro senza pausa automatica.
- `⌚️1x30m=5m!`: quota individuale esplicita, senza pausa.
- `⌚️3x30m!`: tre unità di lavoro senza pause automatiche.

La sessione non riserva una pausa soltanto se tutte le task associate sono esplicitamente marcate con !, oppure se l'utente disattiva le pause nel pannello della singola sessione. Una sessione mista o senza task conserva il comportamento di base, anche se le task sono molto brevi. Il menu Pause consente Auto / Attive / Disattivate per la singola sessione futura. Con pausa attiva, la somma delle quote di lavoro di una sequenza deve rientrare nella capacità netta (per un ciclo canonico di 30m, 25m). Non si riducono le stime automaticamente. Le task senza stima mantengono il comportamento preesistente.

I flag sono conservati nel commento interno già usato per le associazioni della daily; non occorre scriverlo a mano. Il timer complessivo è unico. Il passaggio alla task successiva è automatico alla soglia prevista oppure manuale; Continua task sospende soltanto l'avanzamento automatico. Il completamento delle checkbox rimane indipendente. Il consuntivo conserva distinti durata lorda trascorsa, lavoro osservato e quote effettive per task. Le registrazioni storiche senza indicatore restano invariate.

Da collaudare su dispositivi reali: sincronizzazione dei cambiamenti del cursore e conservazione dei consuntivi alla scadenza. La selezione delle sessioni libere, la materializzazione iniziale degli heading e l’attribuzione retrospettiva durante la pausa finale sono implementate.

## Timer delle task di un heading

Nella daily, sotto il budget dell’area, scrivi ad esempio:

```text
@Studio = 1h
+09:00 1h (1h) [[Storia#La rivoluzione francese]]
```

La durata tra parentesi crea una fascia unica di un’ora. In `Storia.md` puoi usare le normali stime TEMPVS:

```markdown
## La rivoluzione francese
- [ ] Lettura e puntualizzazione ⌚️30m
### Appunti
- [ ] Elaborazione ⌚️20m
```

All’avvio la prima task riceve 30 minuti di lavoro e la seconda 20. I dieci minuti di pausa provengono dal ciclo della daily. La ricerca si ferma al prossimo heading dello stesso livello o superiore. L’ordine tiene conto di gerarchia, preferenze della sessione e priorità applicabili. A parità di condizioni vale l’ordine della nota. Sono eleggibili solo le task aperte, disponibili e con stima utilizzabile. Le associazioni esplicite conservano la precedenza.

Se il budget si esaurisce a metà di una stima, il Timer assegna al segmento la sola parte disponibile. Il tempo libero resta utilizzabile nella fascia. Per terminare il segmento in anticipo usa il comando della task corrente. La checkbox rimane a disposizione per il completamento manuale. Un segmento può acquisire il consueto riferimento di blocco Obsidian per registrare il lavoro sulla stessa occorrenza.

**Sospendi** ferma il conteggio produttivo. **Riprendi** riparte dal valore sospeso. A zero il Timer attende una scelta. **Prosegui** avvia il cronometro di sforamento e **Avanti** avvia la prossima task idonea. Una pausa programmata mantiene la propria durata e la schermata immersiva. La fine prevista si aggiorna durante attese, sospensioni e sforamenti. Se supera l’inizio di un’altra sessione, il Timer mostra il conflitto e puoi riprogrammare la giornata nella daily.

## Programmazione preventiva

In una riga senza orario puoi associare la risorsa in anticipo. Per avviare il timer, assegna un orario alla sessione nella daily. Nel pannello Task puoi controllare le quote previste e l’ordine. Le modifiche nella nota sorgente aggiornano le task ancora disponibili.

## Attribuzione durante la pausa finale
Il pannello facoltativo consente di associare una nota o un heading e più task, anche già completate, con quote effettive espresse in secondi. Il limite è il lavoro osservato, non la durata lorda. Salva sulla stessa riga canonica della daily senza anticipare il completamento, modificare il timer o riaprire le note. Nelle pause interne di una fascia esplicita, il consuntivo riguarda solo il lavoro osservato nel ciclo appena concluso; resta nella stessa riga in metadati separati dalla pianificazione. Riaprire e salvare lo stesso ciclo sostituisce le sue quote. Alla conclusione si sommano le attribuzioni dei singoli cicli, senza conteggiare due volte lo stesso lavoro. Le vecchie fasce senza una riga di registro individuale restano escluse.

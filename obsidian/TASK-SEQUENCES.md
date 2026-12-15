# Sessioni articolate in task (sviluppo)
Le durate individuali costituiscono tempo di lavoro interno alla sessione e non producono pause fra le task. La sequenza e il regime di pausa sono indipendenti.

- `⌚️1x30m`: comportamento Pomodoro tradizionale.
- `⌚️1x30m!`: unità di lavoro senza pausa automatica.
- `⌚️1x30m=5m!`: quota individuale esplicita, senza pausa.
- `⌚️3x30m!`: tre unità di lavoro senza pause automatiche.

La sessione non riserva una pausa soltanto se tutte le task associate sono esplicitamente marcate con !, oppure se l'utente disattiva le pause nel pannello della singola sessione. Una sessione mista o senza task conserva il comportamento di base, anche se le task sono molto brevi. Il menu Pause consente Auto / Attive / Disattivate per la singola sessione futura. Con pausa attiva, la somma delle quote di lavoro di una sequenza deve rientrare nella capacità netta (per un ciclo canonico di 30m, 25m). Non si riducono le stime automaticamente. Le task senza stima mantengono il comportamento preesistente.

I flag sono conservati nel commento interno già usato per le associazioni della daily; non occorre scriverlo a mano. Il timer complessivo è unico. Il passaggio alla task successiva è automatico alla soglia prevista oppure manuale; Continua task sospende soltanto l'avanzamento automatico. Il completamento delle checkbox rimane indipendente. Il consuntivo conserva distinti durata lorda trascorsa, lavoro osservato e quote effettive per task. Le registrazioni storiche senza indicatore restano invariate.

Da collaudare su dispositivi reali: sincronizzazione dei cambiamenti del cursore e conservazione dei consuntivi alla scadenza. La selezione delle sessioni libere, la materializzazione iniziale degli heading e l’attribuzione retrospettiva durante la pausa finale sono implementate.

## Programmazione preventiva
`+ 1h [[Nota#Heading]]` rappresenta una sola sessione, senza orario; `+ 30m +09:30 [[Nota]]` la colloca a un orario preciso. I riferimenti sono facoltativi. Le task idonee dell'heading e delle sottosezioni sono materializzate nella daily durante la sincronizzazione, senza sovrascrivere una selezione manuale già salvata. Dal pannello pausa puoi scegliere una sessione libera o futura, mantenerla senza orario, attribuirle un orario successivo alla pausa e modificarne la durata. La verifica di sovrapposizioni e budget resta attiva.

## Attribuzione durante la pausa finale
Il pannello facoltativo consente di associare una nota o un heading e più task, anche già completate, con quote effettive espresse in secondi. Il limite è il lavoro osservato, non la durata lorda. Salva sulla stessa riga canonica della daily senza anticipare il completamento, modificare il timer o riaprire le note. Nelle pause interne di una fascia esplicita, il consuntivo riguarda solo il lavoro osservato nel ciclo appena concluso; resta nella stessa riga in metadati separati dalla pianificazione. Riaprire e salvare lo stesso ciclo sostituisce le sue quote. Alla conclusione si sommano le attribuzioni dei singoli cicli, senza conteggiare due volte lo stesso lavoro. Le vecchie fasce senza una riga di registro individuale restano escluse.

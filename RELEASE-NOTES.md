## TEMPVS 1.2.0 — Sessioni flessibili e attribuzione per ciclo

- Riferimenti preventivi facoltativi nella daily: `+ 1h [[Nota#Heading]]` crea una sola sessione; `+ 30m +09:30 [[Nota]]` indica anche l'orario. Le righe ordinarie conservano la precedente suddivisione.
- Associazione iniziale delle task TEMPVS idonee dell'heading e delle sottosezioni, con durate individuali e controlli di date e dipendenze.
- Suffisso facoltativo `!` (es. `⌚️1x3m!`): esenzione esplicita dalle pause automatiche. Una sessione mista mantiene le pause; override manuale Auto / Attive / Disattivate.
- Timer unico per le sequenze di task; nessuna pausa aggiuntiva al passaggio tra task. Le stime non vengono ridotte per forzare l'inserimento.
- PAVSA: selezione e riprogrammazione delle sessioni future o senza orario; comando Avvia adesso nel pannello ordinario.
- Attribuzione retrospettiva durante la pausa finale e le pause interne di fasce esplicite: note, heading, task anche completate e quote effettive per ciclo. Le correzioni sostituiscono le quote precedenti; nessuna duplicazione del tempo o modifica delle checkbox.
- Daily come fonte autorevole, distinzione tra durata lorda e lavoro osservato, guida interna aggiornata.

Attiva il selettore in Impostazioni → Pausa immersiva per accedere ai pannelli di PAVSA.

**Limiti:** l'associazione da heading è iniziale, non dinamica; PAVSA riprogramma sessioni esistenti, non crea nuove righe. Alcune sintassi storiche prive di una riga di registro individuale non supportano l'attribuzione per ciclo. La divisione manuale di fasce già dotate di consuntivi per ciclo è bloccata. Collaudo su dispositivi reali ancora da eseguire; i test automatici costituiscono il gate di pubblicazione.

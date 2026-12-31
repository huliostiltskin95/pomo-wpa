# TEMPVS — Plugin per Obsidian

TEMPVS è un plugin personale per pianificare tempo lordo, sessioni e routine nelle note quotidiane di Obsidian. La PWA separata non è più sviluppata; non utilizzare le vecchie istruzioni Dropbox o GitHub Pages. I dati del vault e le release esistenti non vengono cancellati.

## 2.0.0 · Routine native

La scheda della sessione mostra una checklist in sola lettura. Il timer indica l’attività in corso o in pausa e aggiorna gli esiti alla scadenza, con Completa o con Avanti. La spunta indica il completamento, la croce un’interruzione e la casella vuota un’attività da svolgere. Gli esiti appartengono alla singola sessione della daily. La nota originale resta intatta.

Nella nota Studio.md inserisci il blocco direttamente sotto il titolo.

````markdown
## Lettura
```tempvs-routine
2m Leggi
1m Elabora
3m Ripeti a voce
```
````

Nella nota giornaliera usa il blocco seguente.

```tempvs
@Studio = 1h
+09:00 [[Studio#Lettura]]
```

La sequenza dura sei minuti. Senza orario la voce resta da programmare. Un link alla sezione madre lascia la sessione libera. Per una stima del file usa il suo blocco `tempvs`. Le task individuali Markdown non sono più pianificate dal Timer; restano indipendenti.

Alla scadenza parte l’attività successiva, anche senza premere Completa. Alla riapertura di una routine rimasta aperta oltre la fascia prevista, TEMPVS conserva il tempo misurato e chiude all'ultimo checkpoint; l'attività parziale resta interrotta e le residue da svolgere. Concludi non estende retroattivamente la fascia o gli impegni successivi. Una pausa esplicita resta riprendibile nello stesso giorno. **Completa** registra la conclusione anticipata e **Avanti** l’interruzione. Una pausa posticipa gli impegni sovrapposti fino al primo spazio sufficiente. Il tempo guadagnato rimane libero. Dopo una modifica alla routine controlla l’avviso e correggi gli orari nella daily.

Per il collaudo copia main.js, manifest.json e styles.css nella cartella del plugin tempo-pomodoro di un vault di prova con Obsidian chiuso.

## Installazione e aggiornamento

In BRAT aggiungere `huliostiltskin95/pomo-wpa` e selezionare l'ultima release stabile (Latest). Da 1.3.2-beta.10 non è necessaria alcuna conversione aggiuntiva. Da 1.3.1 o precedente conservare una copia del vault, verificare le vecchie pianificazioni in un vault di prova e aggiornare tutti i lettori in modo coordinato: le task Markdown non sono più gestite come timer individuali e le routine native usano un nuovo formato. [Note di rilascio](RELEASE-NOTES.md).

## Documentazione delle versioni precedenti (storico)

## TEMPVS 1.3.1 · Guida del parser

La grammatica semplificata è attiva nella build stabile. In una daily, il budget `@Studio = 5h` non crea sessioni; `+09:00 2h` crea quattro cicli lordi da 30 minuti. Con `+09:00 1h [[Nota#Heading|Titolo]]` crea due cicli da 30 minuti: il collegamento non cambia la suddivisione. Per un ciclo personalizzato senza riferimenti: `+11:00 1h30m (40m)` → 40 + 40 + 10 minuti. `+ 1h` lascia l'orario libero; `+25:30` indica le 01:30 del giorno successivo.

Nelle task Markdown puoi usare `⌚️40m` (30 + 10 minuti), `⌚️3x30m`, oppure `⌚️1x30m=5m @Studio` per una quota esplicita, e `!` per una task senza pausa. La stima non crea sessioni da sola; il completamento della task resta manuale.

### Sessioni senza pause automatiche (1.3.1)

`+10:55 15m!` crea una sessione di 15 minuti senza pausa; `+08:00 1h! (1h) [[Nota]]` crea un’ora indivisa, `+08:00 2h!` quattro mezz’ore senza pausa. Il suffisso appartiene alla durata totale, non al ciclo o al budget. La scelta Pause: disattivate in Gestisci task lo scrive nella daily; tornando ad automatiche lo rimuove. I vecchi metadati delle pause restano leggibili. La 1.3.0 pubblicata non legge il nuovo suffisso: aggiornare tutti i dispositivi prima dell’uso.

### Strumenti di verifica del testo

- **Prova sintassi TEMPVS**: apri una bozza separata dal blocco canonico, modifica il testo e premi **Verifica sintassi**. Consulta il riepilogo o gli errori (riga, colonna e rimedio), quindi **Chiudi anteprima**. Nessuna scrittura nella daily o nell'archivio. La prova non verifica sovrapposizioni o sicurezza del commit.
- Le correzioni formali suggerite sono copiabili su richiesta, mai applicate automaticamente. Controlla la riga prima di incollarle.
- Nel singolo blocco canonico non associato a un'intestazione, il completamento dell'editor può proporre aree configurate dopo `@` e unità m/h per una quantità già digitata. L'inserimento richiede una scelta esplicita nella UI dell'host; nessuna quantità o orario viene inventato. Il popup è stato collaudato nell'Obsidian reale.

### Sintassi corrente e compatibilità

- D004/D006: `+09:00 1h (30m) [[Nota#Heading|Titolo]]` crea due cicli da 30 minuti; i collegamenti non cambiano la suddivisione.
- D005/Q07: `⌚️40m!` produce 30 + 10 minuti, entrambi senza pausa; le quote richiedono la forma esplicita NxDm. `⌚️40m +15:00 +18:00` assegna due orari distinti.
- Q06: preservare i marker di gruppo storici e segnalare l'esclusione dalla materializzazione incompatibile, senza riscrivere il gruppo.
- Q08: il residuo esatto sottrae il lordo registrato e le prenotazioni non ambigue, non il focus misurato.
- Q09: `+09:00 1650s (1650s) [[Nota]]` è una riga individuale precisa nel nuovo lettore. **1.2.0 non la legge:** prima di usare nuove scritture aggiornare tutti i lettori del vault. Nessuna migrazione automatica.
- Q10: avvio preciso e residuo associato soltanto in registri per area o daily vuote predisponibili; il non-register storico rimane invariato.

Il riepilogo è di sola lettura; un errore non produce un piano parziale. Le forme e le durate degli esempi della guida interna sono raccolte in [parser-guide-examples.js](obsidian/parser-guide-examples.js) e sottoposte ai test dei lettori in [parser-guide-examples.test.mjs](tests/parser-guide-examples.test.mjs).

### Daily autorevole e timer informativi

La daily determina il tempo lordo trascorso e le attribuzioni: una correzione o cancellazione sostituisce il credito derivato. Il focus realmente misurato resta distinto. Nessun archivio shadow è attivo. `~20:00 16h Digiuno` aggiunge un timer informativo indipendente, con durata d/h/m, senza budget, credito o allarme automatico. Aggiorna tutti i lettori del vault via BRAT e mantieni un backup prima di nuove scritture incompatibili con 1.2.0.

## Sviluppo

- `npm install` — dipendenze di sviluppo.
- `npm test` — unit test, inclusi i contratti storici del parser.
- `npm run typecheck` — controllo tipi.
- `npm run build:all` — solo build Obsidian e verifica packaging (non pubblica).
- I file per BRAT vengono generati in `obsidian/dist/`: `main.js`, `manifest.json`, `styles.css`.
- Il workflow di verifica distingue il profilo storico dei test dal bundle effettivo stabile. Il core condiviso necessario al plugin resta invariato.

## Documentazione e storico

Le specifiche del plugin sono in `obsidian/` e `docs/OBSIDIAN_DAILY_TEMPVS.md`. I changelog e le istruzioni precedenti, anche quelli relativi alla PWA dismessa, sono conservati nel [tag 1.3.0](https://github.com/huliostiltskin95/pomo-wpa/tree/1.3.0) e nella cronologia Git. Non applicare le procedure storiche come istruzioni correnti.

[Guida e cronologia del modello di routine](obsidian/TASK-SEQUENCES.md). La precedente pianificazione di task individuali è documentata soltanto per ricostruire il comportamento storico.

## Politica release

Solo versioni stabili progressive `MAJOR.MINOR.PATCH`. Preparare/testare le modifiche in branch e PR verso `main`; il workflow di pubblicazione verifica nuovamente ogni modifica integrata e crea la release stabile con i tre artefatti BRAT soltanto se la versione è nuova, superiore alle precedenti, e tutti i controlli sono verdi. [Procedura](docs/RELEASE-POLICY.md).

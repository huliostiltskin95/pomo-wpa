# Migrazione della suite TEMPVS 1.1

Base di confronto: tag 1.0.0 (`d66f7e110823d2cf7ff09b3bdb24d4fa66b33911`). I corpi dei test ritirati restano recuperabili dal tag; nessun errore viene ignorato dal nuovo gate. I test misti di planner, budget, orari estesi, riordino e alternanza sono stati riscritti per le aree; il nuovo modello retrospettivo è verificato da retrospective-v1 e dal runtime. Le API note/task preventive non sono più supportate.

## Test precedenti ritirati o sostituiti dal modello attuale

- `tests/daily-register.test.mjs`: registro giornaliero: lordo, sessioni senza orario, correzioni e cancellazioni
- `tests/daily-register.test.mjs`: budget e tempo svolto indipendenti, timer con precisione al secondo
- `tests/daily-register.test.mjs`: riga autonoma con alias, durata e inizio facoltativo
- `tests/daily-register.test.mjs`: short activities and ranges use the original planners
- `tests/daily-register.test.mjs`: time-first daily syntax preserves scheduling, credits, highlighting and range write-back
- `tests/daily-register.test.mjs`: budget rows receive optional starts without giving credit for planned work
- `tests/daily-register.test.mjs`: gross budgets reserve no time on the daily note date
- `tests/daily-register.test.mjs`: fasce distinte della stessa attività, budget, credito e modifica
- `tests/daily-register.test.mjs`: inizi separati da spazi con ore o ore e minuti
- `tests/daily-register.test.mjs`: sottorighe numerate: orari indipendenti, intervalli di sessioni e lacune
- `tests/daily-register.test.mjs`: totali T: per heading, alias, sommario H1 e conservazione delle stime
- `tests/daily-register.test.mjs`: area fences preserve prose and attach a note to the existing timer
- `tests/daily-register.test.mjs`: split across midnight keeps the budget, note credit, focus and break schedule
- `tests/daily-register.test.mjs`: tempo prima: budget lordo, assegnazioni, ripetizioni e mezzanotte
- `tests/daily-register.test.mjs`: one daily block: named areas, flexible clocks and incomplete rows
- `tests/daily-register.test.mjs`: budget giornalieri e fasce con precedenza xN conservano ogni secondo
- `tests/daily-register.test.mjs`: residui, mezzanotte, durata generale e divisioni non intere
- `tests/daily-simple.test.mjs`: panel note editing writes one session back to daily text without losing its neighbors
- `tests/daily-simple.test.mjs`: compact daily updates the linked Markdown file and preserves its target after deletion
- `tests/daily-simple.test.mjs`: controller splits an area timer in the daily and accepts a note on either part
- `tests/daily-simple.test.mjs`: planner places short rows in the selected area and schedules one pending cycle
- `tests/daily-simple.test.mjs`: reading-note assignment uses the current budget even when two requests race
- `tests/daily-simple.test.mjs`: una sessione del budget si può collegare e poi programmare una volta sola
- `tests/daily-simple.test.mjs`: modificare un ciclo di una fascia conserva i secondi, gli ID e il budget dei vicini
- `tests/note-estimates.test.mjs`: assignment respects area and occupied assignments, rename retains identity and progress
- `tests/note-estimates.test.mjs`: folder move updates the daily block without changing aliases, unrelated links or prose
- `tests/note-ledger.test.mjs`: registro compatto: correzioni, aree e obiettivo facoltativo
- `tests/note-ledger.test.mjs`: elenco libero con aree esplicite, riferimenti e fascia oltre mezzanotte
- `tests/obsidian-daily.test.mjs`: daily session resources preserve multiple aliases, headings and block targets through normalization and serialization
- `tests/obsidian-daily.test.mjs`: link edits in an active session do not change measured work or reprogram it
- `tests/obsidian-daily.test.mjs`: sessions with different resources do not collapse and overnight links roundtrip
- `tests/shared-sessions.test.mjs`: daily restart, file and area accounting, main-note residual, lone task syntax
- `tests/shared-sessions.test.mjs`: atomic batch assignment, transfer, reorder, removal and conflict checks

## Runtime storico ritirato

- unlinking a daily note preserves all sessions and removes only the local association
- starting from an estimate writes the daily and derives gross minutes once
- assigned study time is editable in the daily note and becomes one linked timer session
- migration adds each previous allocation once and preserves the existing daily block
- daily authority survives interrupted edits, ignores orphan history, and supersedes stored ledgers
- a malformed daily row does not block valid credits in the same or other days
- a unique bibliographic title or alias credits the existing reading note
- task ↔ daily: anchored dates, persistent task links, totals, rename, restart and history
- multi-day and partial assignments keep estimate and daily ownership
- shared task estimates follow future daily rows, preserve elapsed shares, rename and reload

I test UI precedenti sono conservati nel tag 1.0.0. Il collaudo attivo usa il bundle reale e verifica timer, pianificazione, blocco Markdown, consuntivi e navigazione retrospettiva, responsive e PAVSA.

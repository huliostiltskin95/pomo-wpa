## TEMPVS 1.3.1 — Sessioni daily senza pause

- Suffisso `!` dopo la durata canonica: `+10:55 15m!`, `+08:00 1h! (1h)`, `+08:00 2h!`. Disattiva le pause automatiche senza cambiare durata lorda, orario o suddivisione.
- Scrittura coerente dalla scelta Pause: disattivate in Gestisci task, preservazione nei consuntivi e nelle sessioni derivate. Le vecchie righe e i metadati storici rimangono leggibili.
- Guida interna, evidenziazione della sintassi e test di regressione aggiornati.
- Nessuna modifica al modello delle task, nessuna migrazione del vault, nessuna PWA o Dropbox.

**Aggiornamento coordinato:** aggiornare tutti i lettori del vault via BRAT prima di introdurre `!` nelle righe daily; 1.3.0 e precedenti non riconoscono questa forma. Conservare un backup. Il collaudo automatico non sostituisce la verifica sul dispositivo reale.

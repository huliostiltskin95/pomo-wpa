# Sviluppo e pubblicazione TEMPVS per Obsidian

- La base di lavoro ordinaria è `main`, allineata ai sorgenti della release 1.1.0.
- Prima della modifica, verificare l'ultima release BRAT (tag senza prefisso `v`) e il manifest sorgente; se non coincidono, riallineare prima il ramo principale mediante fast-forward o PR.
- Modificare i sorgenti `obsidian/`, aggiornare i test pertinenti e verificare `npm test`, `npm run typecheck`, `npm run build:obsidian`, il runtime e i due collaudi Chromium.
- Aggiornare `manifest.json`, `obsidian/manifest.json`, entrambi i package.json, `versions.json`, CHANGELOG.md e RELEASE-NOTES.md.
- Pubblicare dal ramo `obsidian-release/X.Y.Z` corrispondente alla versione dei manifest. Il workflow `release-tempvs-brat.yml` esegue tutti i controlli, genera e verifica i tre asset BRAT e non sovrascrive tag/release esistenti.
- Verificare su GitHub il tag, il commit e gli asset `main.js`, `manifest.json`, `styles.css` prima di dichiarare disponibile l'aggiornamento. Integrare lo stesso commit in `main` senza riscrivere la storia.
- La suite precedente alla 1.0 è conservata nel tag storico. La migrazione dei test è documentata in tests/MIGRATION-1.1.md. Nessun test attivo viene escluso dal gate di pubblicazione.
- Il vecchio workflow dedicato alla sola versione 0.5.7 è archiviato in docs/legacy e non viene più avviato automaticamente. Il workflow coordinato PWA si attiva soltanto per tag espliciti con prefisso `v` o su richiesta manuale.

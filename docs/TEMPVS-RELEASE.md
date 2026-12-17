# TEMPVS — Release Obsidian

La PWA standalone è dismessa nel ramo di sviluppo Obsidian-only. Non esiste un percorso di build o distribuzione PWA in questo tree. GitHub Pages deve essere disattivato nelle impostazioni del repository prima di riallineare main, per evitare pubblicazioni automatiche. I vecchi tag, commit, asset BRAT e dati personali rimangono intatti.

## Verifica

- npm install --no-package-lock
- npm test
- npm run typecheck
- npm run build:all (solo Obsidian)
- Workflow Verify TEMPVS Obsidian: regressioni storiche, writer fra due checkout, runtime del profilo definitivo, E2E e packaging. La build storica è esclusivamente un profilo di test; la build standard resta il profilo 1.3.0.

## Rilascio

La pulizia non costituisce una nuova release. La 1.3.0 resta quella pubblicata il 17 dicembre 2026. Per una futura release esplicitamente autorizzata, allineare le versioni di package.json, obsidian/package.json, manifest.json, obsidian/manifest.json, versions.json e RELEASE-NOTES.md; creare il ramo obsidian-release/<versione> da sorgente verificata. Avviare manualmente Publish TEMPVS for Obsidian su tale ramo con la versione esatta. Il workflow riutilizza le verifiche e pubblica solo i tre asset BRAT verificati, senza sovrascrivere una release esistente. Nessun trigger di pubblicazione automatica su push.

Il tag 1.3.0 e la cronologia Git conservano le precedenti procedure coordinate PWA/Obsidian a fini storici. Non riattivare tali procedure.

# Politica TEMPVS: solo release stabili progressive

Decisione del 31 dicembre 2026. La linea stabile riparte da 2.0.0 perché il modello operativo di routine native, già collaudato nella serie 1.3.2 beta, elimina la pianificazione di task Markdown individuali e introduce un formato incompatibile con 1.3.1. Nessuna nuova migrazione da 1.3.2-beta.10.

## Flusso ordinario
1. GitHub è la fonte autorevole. Creare un branch di lavoro dal ramo `main`; aggiornare codice, test e documentazione, incrementando MAJOR/MINOR/PATCH coerentemente con incompatibilità, novità compatibili o correzioni.
2. Aggiornare insieme `manifest.json`, `obsidian/manifest.json`, i due `package.json`, `package-lock.json` e `versions.json`. Le mappature storiche rimangono; il nuovo identificativo non ammette suffissi beta, rc o metadata.
3. Preparare una normale PR verso `main`. Il workflow Verify TEMPVS Obsidian esegue regressione, typecheck, build, smoke, interop, test del bundle e UI E2E; non crea release. Per il collaudo manuale usare gli artefatti verificati in un vault di prova, con backup.
4. Integrare solo dopo i controlli e le autorizzazioni pertinenti, senza bypass delle protezioni. Il workflow Publish stable TEMPVS for Obsidian si attiva su `main`, ripete integralmente la verifica sull'esatto commit da pubblicare. Nessuna duplicazione del workflow su push di rami destinati a PR.
5. Il gate verifica versione stabile, strettamente superiore alle release stabili esistenti, e non riusa tag o release. Una versione già pubblicata non è ripubblicata: un merge senza bump non crea release. Viene usato un draft transitorio e non visibile a BRAT soltanto per caricare e controllare dimensioni/hash dei tre artefatti. La pubblicazione è stabile, latest, e il tag coincide con il commit verificato.
6. Verificare su GitHub esito CI, tag/commit, release latest, nome/versione manifest, tre asset `main.js`, `manifest.json`, `styles.css`, e digest. Distinguere il collaudo su dispositivo fisico.

## Vincoli
Nessun nuovo tag o release beta/prerelease; non modificare release storiche o riutilizzarne il numero. I vecchi riferimenti Git e i backup restano recuperabili. Le tre pipeline dedicate a 1.3.2-beta.8/.9/.10 sono rimosse dalla linea operativa e restano nella cronologia. Non cancellare tag, asset o branch con lavoro non integrato senza inventario e decisione esplicita. Le release storiche di collaudo si possono ritirare solo dopo garanzia di rollback e aggiornamento BRAT dei dispositivi.

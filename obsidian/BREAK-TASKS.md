## Preparazione delle sessioni

1. In Impostazioni → Pausa immersiva attiva PAVSA e «Prepara la prossima sessione durante la pausa». L’opzione «Includi task senza date» è disattivata per default.
2. Durante la pausa apri il pannello, seleziona le task (o usa il suggerimento), quindi conferma prima della fine della pausa. I riferimenti sono registrati nella daily, non in un archivio separato.
3. Per modificare il lavoro restante durante una fascia attiva usa «Modifica task rimanenti». La parte trascorsa resta invariata.

Il sistema usa le date e gli stati della cache Tasks quando il plugin è disponibile; se la cache non coincide con il Markdown corrente, la task viene esclusa finché non è aggiornata. Nei vault senza Tasks sono riconosciuti gli stati predefiniti e le date esplicite. Dipendenze mancanti o ambigue bloccano la selezione. La divisione di una fascia canonica richiede durate in minuti interi; in caso di precisione non rappresentabile il salvataggio viene rifiutato, non viene alterato il timer. L’unico aggiornamento alla nota sorgente, se manca un ID di blocco, è l’identificatore necessario al riferimento stabile.

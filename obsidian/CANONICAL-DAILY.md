# TEMPVS — revisione della grammatica quotidiana (lavori in corso)

Base: release 0.10.0. La distribuzione della nuova versione è subordinata al workflow BRAT.

## Formato canonico

~~~tempus
@Studio = 5h
+09:00 2h [[Ovidio]]
+11:00 1h30m (45m) [[Seneca]]
+ 1h (20m) [[Virgilio]]

@Lavoro = 3h
+15:00 2h (1h)
+ 1h

@Personale = 2h
+18:00 1h
~~~

Una sezione per area, intestazione obbligatoria con budget lordo, senza elenchi. Marcatore +, orario HH:MM facoltativo, durata complessiva, eventuale durata unitaria tra parentesi (default fisso 30m lordi, rapporto 5:1), un wikilink facoltativo. Il resto crea un ciclo più breve. Orari 24:00–47:59 si riferiscono al giorno seguente; nessuna fascia oltre il giorno seguente. Il tempo libero è budget meno assegnazioni; il pannello privilegia l'ordine cronologico globale. Le stime non sono sessioni; la daily è la sola fonte di contabilizzazione. Il formato precedente resta leggibile separatamente.

## Checklist di completamento prima della pubblicazione

- [x] Riconoscimento della grammatica canonica nel parser delle aree e distinzione dalle stime.
- [x] Casi di test per budget, durate, alias, orari estesi e righe malformate (da eseguire).
- [x] Formattazione canonica per nuove assegnazioni in blocchi canonici e scrittura del riordino manuale/alternanza; precisione al millisecondo conservata nei commenti interni e rifiuto esplicito dei parametri non rappresentabili.
- [ ] Verifica completa di tutte le scritture (split, calendario, migrazione, creazione di nuove daily e casi limite), senza perdita di dati. Non pubblicare prima dei test.
- [x] Lettura diretta delle stime delle note linkate e riepilogo di oggi, totale attribuito nelle daily, residuo da assegnare; non chiamare il totale attribuito tempo svolto.
- [ ] Verificare anche la distinzione tra tempo attribuito, timer conclusi e registrazioni retrospettive, senza mutare l’autorità della daily.
- [ ] Protezione delle sessioni già svolte/in corso, vincoli e finestre libere, durata unitaria invariata nel riordino, task condivise e identità.
- [x] Guida interna con esempi canonici e comando di inserimento con tutte le aree a 0h.
- [x] README e changelog aggiornati.
- [ ] Aggiornamento completo dei suggerimenti editor.
- [ ] Test di regressione, round trip, smoke/UI, build e packaging BRAT. Nessuna modifica delle release pubblicate.

# TEMPVS — pianificazione per area

Prima fase della major release, basata su 0.11.1. La daily governa le sessioni; le note conservano stime e consuntivi manuali indipendenti.

```tempus
@Studio = 5h
+09:00 2h (40m)
+ 1h
@Lavoro = 2h
+14:30 1h
```

È disponibile anche la forma compatta concordata: `- 30m = 3 +09:00 @Studio`, con un orario consecutivo, più orari distinti o nessun orario. La durata è quella di una sessione.

In una nota, in un blocco TEMPVS: `T: 7h @Studio` indica una stima; `T: 8/7h @Studio` indica un consuntivo manuale di 8 ore rispetto a 7 stimate. Nessuna scrittura automatica dal planner. Le vecchie associazioni non sono più supportate; nessuna migrazione richiesta.

Questo branch è in lavorazione: prima della release completare la rimozione dei moduli/metadata di attribuzione rimasti, aggiornare i test e la documentazione legacy, verificare il build e i flussi runtime su desktop e mobile. Non pubblicare prima dei controlli.

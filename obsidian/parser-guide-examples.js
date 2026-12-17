// Copyable examples with their actual parser profile. No feature flag is
// enabled by opening the guide. Keep expected slot seconds beside examples.
export const dailyGuideExamples=[
 {title:'Sessioni senza pause automatiche',source:'@Studio = 2h15m\n+08:00 1h! (1h)\n+09:00 1h!\n+10:00 15m!',seconds:[3600,1800,1800,900],effect:'Il suffisso ! dopo la durata disattiva le pause in tutte le sessioni della riga, senza cambiare la durata o la suddivisione. Togli ! per tornare alla policy automatica. Aggiorna tutti i lettori del vault prima di usare questa forma.'},
 {title:'Budget e sessioni consecutive',source:'@Studio = 5h\n+09:00 2h',seconds:[1800,1800,1800,1800],effect:'Il budget non crea sessioni. La seconda riga crea quattro cicli lordi da 30 minuti.'},
 {title:'Senza orario',source:'@Studio = 1h\n+ 1h',seconds:[1800,1800],effect:'Due cicli senza orario da collocare successivamente.'},
 {title:'Riferimenti · lettura ordinaria',source:'@Studio = 1h\n+09:00 1h [[Nota#Heading|Titolo]]',seconds:[3600],effect:'Nel profilo ordinario una riga con riferimento rappresenta una sola sessione; la futura grammatica cambia questa regola.'},
 {title:'Ciclo personalizzato',source:'@Studio = 1h30m\n+11:00 1h30m (40m)',seconds:[2400,2400,600],effect:'Due cicli da 40 minuti e un residuo da 10.'},
 {title:'Oltre mezzanotte',source:'@Studio = 2h30m\n+23:30 2h\n+25:30 30m',seconds:[1800,1800,1800,1800,1800],effect:'25:30 indica l’01:30 del giorno seguente.'},
 {title:'Sessione conclusa',source:'@Studio = 30m\n+09:00 30m done=750s [[Nota]]',seconds:[1800],effect:'750 secondi lordi registrati, non una nuova stima di concentrazione.'},
 {title:'Riferimenti · candidato D004/D006',source:'@Studio = 1h\n+09:00 1h (30m) [[Nota#Heading|Titolo]]',candidate:true,seconds:[1800,1800],effect:'Il riferimento non modifica il ciclo. Solo profilo candidato; non usare prima dell’attivazione.'},
 {title:'Sessione precisa · Q09',source:'@Studio = 30m\n+09:00 1650s (1650s) [[Nota]]',seconds:[1650],effect:'Una sessione individuale da 1650 secondi. Il lettore 1.2.0 non supporta questa forma: coordinare tutti i dispositivi prima dell’uso.',coordinated:true}
];
export const taskGuideExamples=[
 {title:'Stima esplicita',source:'- [ ] Lettura ⌚️3x30m',minutes:[30,30,30],effect:'Tre sessioni lorde; la sola stima non crea sessioni.'},
 {title:'Quota esplicita',source:'- [ ] Bibliografia ⌚️1x30m=5m @Studio',minutes:[30],quotaSeconds:300,effect:'La quota è 5 minuti per unità, distinta dai 30 minuti lordi.'},
 {title:'Routine senza pausa',source:'- [ ] Routine ⌚️1x3m!',minutes:[3],noBreak:true,effect:'Il suffisso ! esenta la task dalle pause automatiche; una sessione mista segue la sua policy.'},
 {title:'Stima abbreviata · candidato D005/Q07',source:'- [ ] Routine ⌚️40m!',candidate:true,minutes:[30,10],noBreak:true,effect:'Due cicli senza pausa, 30 e 10 minuti. Le quote richiedono ancora NxDm esplicito.'},
 {title:'Orari distinti · candidato D005',source:'- [ ] Lettura ⌚️40m +15:00 +18:00',candidate:true,minutes:[30,10],times:['15:00','18:00'],effect:'Due sessioni con inizi distinti; la seconda dura 10 minuti.'}
];

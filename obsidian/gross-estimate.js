// @ts-check
// Pure planning intent: no dates, IDs, persistence or changes to historical rows.
export function grossEstimate(text) {
 const match=/^(?:(\d+)h(?:(\d+)m)?|(\d+)m)$/i.exec(text);
 if(!match)throw Error('Usa una durata come 2h, 30m o 1h30m.');
 const [,hours,remainder,minutes]=match;
 const totalMinutes=Number(hours||0)*60+Number(remainder||minutes||0);
 if(!Number.isSafeInteger(totalMinutes)||totalMinutes<1||
    (hours!==undefined&&remainder!==undefined&&Number(remainder)>=60))
  throw Error('Indica una durata positiva in minuti interi.');
 const cycleMinutes=Math.min(30,totalMinutes);
 return {totalMinutes,cycleMinutes,count:Math.ceil(totalMinutes/cycleMinutes),lastMinutes:totalMinutes%cycleMinutes||cycleMinutes};
}

// An explicit per-session duration, repeat count, and area. One start
// schedules consecutive cycles; several starts specify individual cycles.
const compact=/^-\s*(\d+(?:[.,]\d+)?)([hm])(?:\s*=\s*(\d+))?((?:\s+\+\d{2}:\d{2})*)\s+@([^@\[\]+]+?)\s*$/i;
export const isCompactAreaRow=line=>compact.test(line.trim());
export function compactAreaSlots(line,areas,sourceRow){
 const match=compact.exec(line.trim());
 if(!match)return null;
 const [,value,unit,repeated,clockText,name]=match;
 const area=areas.find(a=>a.name.toLowerCase()===name.trim().toLowerCase());
 if(!area)throw Error('Area sconosciuta: '+name);
 const minutes=Number(value.replace(',','.'))*(unit.toLowerCase()==='h'?60:1),count=Number(repeated??1);
 if(!Number.isSafeInteger(minutes)||minutes<1||!Number.isSafeInteger(count)||count<1||minutes*count>1440)
  throw Error('Usa minuti interi positivi, fino a 24 ore complessive.');
 const clocks=clockText.trim()?clockText.trim().split(/\s+/).map(s=>{
  const [h,m]=s.slice(1).split(':').map(Number);
  if(h>47||m>59)throw Error('Usa orari HH:MM da 00:00 a 47:59.');
  return h*60+m;
 }):[];
 if(clocks.length>count)throw Error('Indica al massimo un orario per sessione.');
 return Array.from({length:count},(_,i)=>{
  const at=clocks.length===1?clocks[0]+i*minutes:clocks[i];
  if(at!==undefined&&at+minutes>2880)throw Error('La fascia oltrepassa il giorno successivo.');
  return {area:area.name,areaId:area.id,minutes,sourceRow,linkedNotes:[],planned:true,singleCycle:true,
   start:at===undefined?null:String(Math.floor(at/60)%24).padStart(2,'0')+':'+String(at%60).padStart(2,'0'),dayOffset:at!==undefined&&at>=1440?1:0};
 });
}

// Manual estimates and optional actuals are owned exclusively by the Markdown.
const scale={h:3600,m:60,s:1};
const row=/^\s*T:\s*(\d+(?:[.,]\d+)?)([hms]?)(?:\s*\/\s*(\d+(?:[.,]\d+)?)([hms]))?\s+@(.+?)\s*$/i;
export function parseManualEstimates(source,areas){
 const entries=[],seen=new Set();
 const seconds=(value,unit)=>{
  const result=Number(value.replace(',','.'))*scale[unit.toLowerCase()];
  if(!Number.isSafeInteger(result)||result<0)throw Error('Usa durate non negative in secondi interi.');
  return result;
 };
 for(const [index,line] of source.split(/\r?\n/).entries()){
  if(!line.trim())continue;
  const match=row.exec(line);
  if(!match||(!match[2]&&!match[4]))throw Error('Riga '+(index+1)+': usa T: 7h @Studio oppure T: 8/7h @Studio.');
  const [,first,firstUnit,estimate,unit,name]=match;
  const area=areas.find(a=>a.name.toLowerCase()===name.trim().toLowerCase());
  if(!area)throw Error('Area sconosciuta: '+name);
  if(seen.has(area.id??area.name))throw Error('Indica una sola stima per area nel blocco.');
  seen.add(area.id??area.name);
  const estimated=seconds(estimate??first,unit??firstUnit);
  if(estimated===0)throw Error('La stima deve essere positiva.');
  const actual=estimate===undefined?null:seconds(first,firstUnit||unit);
  entries.push({area:area.name,areaId:area.id,estimated,actual});
 }
 if(!entries.length)throw Error('Inserisci almeno una stima.');
 return entries;
}
export function renderManualEstimates(parent,source,areas,format){
 const manual=source.split(/\r?\n/).filter(line=>!/^\s*C:/i.test(line)).join('\n');
 const entries=manual.trim()?parseManualEstimates(manual,areas):[];
 for(const line of source.split(/\r?\n/).filter(line=>/^\s*C:/i.test(line))){
  const m=/^\s*C:\s*(\d+)([hms])\s+@(.+?)\s*$/i.exec(line);
  if(m)parent.createDiv({cls:'tempvs-estimate'}).createEl('strong',{text:m[3]+' · Consuntivo automatico '+format(Number(m[1])*scale[m[2].toLowerCase()])});
 }
 for(const entry of entries){
  const box=parent.createDiv({cls:'tempvs-estimate'});
  box.createEl('strong',{text:entry.area+' · Stima '+format(entry.estimated)});
  if(entry.actual===null)box.createEl('p',{text:'Consuntivo non registrato'});
  else {
   const delta=entry.actual-entry.estimated;
   box.createEl('p',{text:'Consuntivo manuale '+format(entry.actual)+' · '+(delta===0?'Stima rispettata':format(Math.abs(delta))+(delta>0?' oltre la stima':' sotto la stima'))});
  }
 }
}

import {isCanonicalDaily} from './canonical-daily.js';
import {diagnoseCanonicalRegister,parseAreaRegister} from './area-register.js';
// Pure projection of accepted register records. No IDs, writes or parser side effects.
export function registerSummary(binding,records){
 const groups=new Map();
 for(const budget of binding.budgets||[])groups.set(budget.areaId,{areaId:budget.areaId,area:budget.area,budget,rows:[]});
 for(const row of records){
  if(!groups.has(row.areaId))groups.set(row.areaId,{areaId:row.areaId,area:row.area,budget:null,rows:[]});
  groups.get(row.areaId).rows.push(row);
 }
 return [...groups.values()].map(({areaId,area,budget,rows})=>{
  const planned=rows.filter(r=>r.planned).reduce((sum,r)=>sum+Math.round(r.minutes*60),0);
  const recorded=rows.filter(r=>!r.planned).reduce((sum,r)=>sum+(r.completedSeconds??Math.round(r.minutes*60)),0);
  const assigned=budget?.assigned??rows.reduce((sum,r)=>sum+Math.round(r.minutes*60),0);
  const remaining=budget?.seconds==null?null:budget.seconds-assigned;
  return {areaId,area,budgetSeconds:budget?.seconds??null,assigned,planned,recorded,remaining,count:rows.length,rows};
 });
}

// Preview the ordinary textual reader, not the live archive or timer.
// No partial totals for an invalid draft and no implicit candidate activation.
export function canonicalTextPreview(source,areas){
 if(!isCanonicalDaily(source))return {groups:[],diagnostics:[{
  code:'DAILY_CANONICAL_REQUIRED',message:'Usa un budget canonico @Area = DURATA.'
 }],warnings:[]};
 const diagnostics=diagnoseCanonicalRegister(source,areas);
 if(diagnostics.length)return {groups:[],diagnostics,warnings:[]};
 const {budgets,slots,warnings}=parseAreaRegister(source,areas);
 return {groups:registerSummary({budgets},slots),diagnostics:[],warnings};
}

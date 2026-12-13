import {dateTime,sessionBounds} from '../core/tempo-core.js';

export function agendaTotals(day,sessions,registered,events){
 const byArea=new Map(),intervals=[];
 const startOfDay=+dateTime(day,'00:00'),endOfDay=+dateTime(day,'24:00');
 const addArea=(area,seconds)=>{
  if(area&&seconds>0)byArea.set(area,(byArea.get(area)||0)+seconds);
 };
 const addInterval=(start,end)=>{
  const from=Math.max(start,startOfDay),until=Math.min(end,endOfDay);
  if(until>from)intervals.push([from,until]);
 };
 for(const record of registered)addArea(record.area,record.completedSeconds??Math.round(record.minutes*60));
 // Timed register entries also have a session with precise start and end.
 for(const session of sessions){
  if(session.dailyRetired||session.manualSuperseded)continue;
  const {start,end}=sessionBounds(session);
  if(session.date===day&&!session.registerMinutes)addArea(session.area,(end-start)/1000);
  addInterval(+start,+end);
 }
 for(const event of events){
  if(event.minutes<=0)continue;
  const [start,end]=event.time.split('–');
  addInterval(+dateTime(day,start),+dateTime(day,end));
 }
 intervals.sort((a,b)=>a[0]-b[0]);
 let end=startOfDay,chronological=0;
 for(const [from,until] of intervals){
  chronological+=Math.max(0,until-Math.max(from,end));
  end=Math.max(end,until);
 }
 return {byArea,chronological:chronological/1000};
}

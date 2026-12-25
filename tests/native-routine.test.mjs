import test from 'node:test';
import assert from 'node:assert/strict';
import {
 routineSteps,headingRoutine,advanceRoutine,measuredMs,readRun,runSuffix,shiftedRows
} from '../obsidian/native-routine.js';

const steps=routineSteps('2m Lettura\n1m Elaborazione\n3m Ripasso a voce');
const fresh=()=>({version:1,path:'Studio#Lettura',seconds:360,at:1,elapsed:0,pause:0,results:[]});
const row=(text='2m Lettura')=>'~~~tempvs-routine\n'+text+'\n~~~';

test('direct heading owns its fenced block; parent, sibling, nested code and Tasks stay independent',()=>{
 const md=['## Studio','- [ ] 50m Altro','### Lettura',row(),'#### Figlia',row('1m Figlia'),'## Fine','~~~~markdown',row(),'~~~~'].join('\r\n');
 assert.equal(headingRoutine(md,'Studio'),null);
 assert.equal(headingRoutine(md,'Fine'),null);
 assert.deepEqual(headingRoutine(md,'Lettura'),steps.slice(0,1));
 assert.equal(headingRoutine(md,'Figlia')[0].seconds,60);
 assert.equal(headingRoutine(md,'Assente'),null);
});
test('routine: refuse ambiguous headings, duplicated or broken fences and empty activities',()=>{
 for(const source of ['## H\n'+row()+'\n## H\n','## H\n'+row()+'\n'+row(),'## H\n~~~tempvs-routine\n4m Test','## H\n'+row('')]){
  assert.throws(()=>headingRoutine(source,'H'));
 }
 for(const source of ['12m','0s A','0m B','2m -\n- [ ] 1m C','120m A\n24h B','30k C'])assert.throws(()=>routineSteps(source));
});
test('routine: 40 seconds then Avanti, Completa, or expiry keep distinct credits',()=>{
 const initial=fresh();
 for(const [action,expected] of [['next','interrotta'],['complete','completata in anticipo']]){
  const x=advanceRoutine(initial,steps,40001,action);
  assert.equal(x.results[0].outcome,expected);
  assert.equal(x.results[0].ms,40000);
  assert.equal(x.elapsed,0);
  assert.equal(steps[1].seconds,60);
 }
 assert.equal(advanceRoutine(initial,steps,120001,'next').results[0].outcome,'completata');
 assert.deepEqual(initial,fresh());
});
test('routine: pause and manual resume preserve the remainder and exact time',()=>{
 const first=advanceRoutine(fresh(),steps,40001,'pause');
 const suspended=advanceRoutine(first,steps,200001);
 const resume=advanceRoutine(suspended,steps,220001,'resume');
 assert.equal(resume.pause,180000);
 assert.equal(measuredMs(resume),40000);
 const completed=advanceRoutine(resume,steps,550001);
 assert.equal(completed.end,540001);
 assert.equal(completed.results.length,3);
 assert.equal(measuredMs(completed),360000);
 assert.deepEqual(advanceRoutine(completed,steps,650001),completed);
});
test('routine: saved metadata round trip, bad versions and forged time refused',()=>{
 const run=advanceRoutine(fresh(),steps,45001,'complete');
 assert.deepEqual(readRun('+09:00 6m! (6m) [[Studio#Lettura]]'+runSuffix(run)),run);
 for(const bad of [{...run,version:21},{...run,elapsed:-1},{...run,results:[{...run.results[0],ms:150000}]}])
  assert.throws(()=>readRun(runSuffix(bad)));
 assert.throws(()=>readRun(runSuffix(run)+runSuffix(run)));
});
test('routine: cascade absorbs a partial gap, stops on contact and rejects a different day block',()=>{
 const make=(id,start,end)=>({id,noteBlockId:'b',date:'2099-12-03',start,end,minutes:6});
 const a=make('a','20:00','20:06'),b=make('b','20:06','20:16'),c=make('c','20:18','20:23'),d=make('d','20:24','20:25');
 const changes=shiftedRows([d,a,b,c],a,180000);
 assert.deepEqual([...changes.keys()],['a','b','c']);
 assert.equal(new Date(changes.get('b').start).getMinutes(),9);
 assert.equal(new Date(changes.get('c').start).getMinutes(),19);
 assert.equal(changes.get('c').end-changes.get('c').start,300000);
 assert.equal(shiftedRows([a,b],a,0).size,0);
 assert.throws(()=>shiftedRows([a,{...b,noteBlockId:'different'}],a,60000));
 assert.throws(()=>shiftedRows([a,{...b,locked:true}],a,60000));
});
test('routine: final interruption while paused credits no suspension',()=>{
 const run=advanceRoutine(fresh(),steps,10101,'pause');
 const closed=advanceRoutine(run,steps,30001,'finish');
 assert.equal(measuredMs(closed),10100);
 assert.equal(closed.results[0].outcome,'interrotta');
 assert.equal(closed.pause,19900);
 assert.equal(closed.end,30001);
});
test('routine: second-level durations and long names are parsed exactly',()=>{
 assert.deepEqual(routineSteps('30s Una breve attività\n1h15m Conclusione'),[
  {label:'Una breve attività',seconds:30},{label:'Conclusione',seconds:4500}
 ]);
});

test('routine: early stop preserves untouched items independently of future template changes',()=>{
 const run={version:1,path:'Studio#H',at:1000,elapsed:0,pause:0,results:[],seconds:360};
 for(const paused of [true,false]){
  const closed=advanceRoutine({...run,paused},steps,4200,'finish');
  const saved=readRun('+09:00 [[Studio#H]]'+runSuffix(closed));
  assert.equal(saved.results[0].outcome,'interrotta');
  assert.deepEqual(saved.pendingSteps,steps.slice(1));
  assert.equal(measuredMs(saved),paused?0:3200);
  assert.throws(()=>readRun(runSuffix({...closed,pendingSteps:[steps[0]]})));
 }
});

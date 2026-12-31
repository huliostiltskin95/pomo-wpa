import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {webcrypto} from "node:crypto";

// The old Markdown API and the pilot used incompatible daily writers.
// Exercise both against current sources, isolated from the shipped plugin.
import {historicalCode} from './historical-build.mjs';
import {AsyncLocalStorage} from 'node:async_hooks';
const profile=new AsyncLocalStorage();
const legacy=await historicalCode(false),previousPilot=await historicalCode(true);
const historical=(name,fn)=>test(name,()=>profile.run(legacy,fn));
const legacyPilot=(name,fn)=>test(name,()=>profile.run(previousPilot,fn));

function mockPlugin(mobile) {
  let saved=null;
  const storage=new Map(),intervals=new Map(),notices=[];let clockId=0;
  const element=()=>({addClass(){},setAttribute(){},addEventListener(){},textContent:""});
  const workspace={
    getLeavesOfType:()=>[],
    getActiveFile:()=>null,
    getRightLeaf:()=>({setViewState:async()=>{}}),
    revealLeaf:async()=>{}
  };
  const files=new Map();
  const vault={getAbstractFileByPath:path=>files.get(path),getMarkdownFiles:()=>[...files.values()],
    read:async file=>file.text,process:async(file,edit)=>{file.text=edit(file.text);},
    create:async(path,text)=>{const file={path,basename:path.split('/').pop().slice(0,-3),extension:'md',text};files.set(path,file);return file;}};
  class Plugin {
    constructor(){this.app={workspace,vault};this.commands=[];}
    loadData(){return Promise.resolve(saved);}
    saveData(value){saved=structuredClone(value);return Promise.resolve();}
    registerMarkdownCodeBlockProcessor(){}
    registerEvent(){}
    registerView(){}
    addSettingTab(){}
    addCommand(command){this.commands.push(command);}
    addRibbonIcon(){}
    addStatusBarItem(){return element();}
    registerInterval(){}
    registerDomEvent(){}
  }
  class ItemView {}
  class Modal {}
  class PluginSettingTab { constructor(app,plugin){this.app=app;this.plugin=plugin;} }
  class Setting {}
  const setIcon=()=>{};
  class Notice {constructor(message){notices.push(message);if(/failed|errore/i.test(message))throw Error(message);}}
  const context={
    module:{exports:{}},exports:{},require:id=>{
      if(id!=="obsidian")throw Error("Unexpected external "+id);
      return {Plugin,ItemView,Modal,MarkdownRenderChild:class{},Notice,PluginSettingTab,Setting,setIcon,Platform:{isMobile:mobile},requestUrl:async()=>{throw Error("No live Dropbox in mock");}};
    },
    console,Date,Intl,Math,JSON,Map,Set,Symbol,Error,Number,String,Boolean,Array,Object,
    Promise,URL,URLSearchParams,TextEncoder,Uint8Array,btoa,clearTimeout,setTimeout,
    crypto:webcrypto,navigator:{onLine:false},
    window:{localStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)},setInterval:fn=>{intervals.set(++clockId,fn);return clockId;},clearInterval:id=>intervals.delete(id),setTimeout,clearTimeout},
    document:{hidden:false}
  };
  const code=profile.getStore()??readFileSync("obsidian/dist/main.js","utf8");
  vm.runInNewContext(code,context,{filename:"tempvs-obsidian.cjs"});
  const PluginClass=context.module.exports.default;
  assert.equal(typeof PluginClass,"function");
  return {PluginClass,getSaved:()=>saved,intervals,notices,context};
}
for(const mobile of [false,true])test("Obsidian "+(mobile?"mobile":"desktop")+" runtime loads and preserves a completed session",async()=>{
  const {PluginClass,getSaved}=mockPlugin(mobile);
  const p=new PluginClass();
  await p.onload();
  assert.ok(p.commands.some(c=>c.id==="open-tempvs"));
  assert.ok(p.commands.some(c=>c.id==="toggle-compact-view"));
  assert.equal(p.commands.some(c=>c.id==="plan-task-at-cursor"),false);
  assert.equal(p.taskSync,undefined);
  assert.equal(p.prepareBreakTasks,undefined);
  assert.equal(p.prepareBreakAttribution,undefined);
  await p.start("Studio",30,25,5);
  assert.equal(p.state.sessions.length,1);
  assert.equal(p.state.sessions[0].customBreakMinutes,5);
  await p.togglePause();
  assert.equal(p.state.sessions[0].paused,true);
  await p.finish();
  assert.equal(p.state.sessions[0].finished,true);
  assert.match(p.app.vault.getMarkdownFiles()[0].text,/done/);
  await p.onunload();
  const next=new PluginClass();
  await next.onload();await next.daily.initialize();
  assert.equal(next.state.sessions.length,1);
  assert.equal(next.state.sessions[0].finished,true);
  assert.equal(getSaved().archive,undefined);
  assert.equal(next.compact,mobile);
  await next.onunload();
});

test('settings persistence writes no global session archive',async()=>{
 const {PluginClass,getSaved}=mockPlugin(false),p=new PluginClass();await p.onload();
 await p.start('Studio',30,25);await p.persist();
 assert.equal(getSaved().format,2);assert.equal(getSaved().archive,undefined);assert.equal(getSaved().dailyNotes,undefined);
 assert.equal(p.app.vault.getMarkdownFiles().length,1);await p.onunload();
});
test('overlapping Obsidian mutations cannot roll back each other',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();await p.onload();
 const save=p.saveData.bind(p);let unblock;
 p.saveData=value=>new Promise(resolve=>{unblock=()=>resolve(save(value));});
 const first=p.change(()=>{p.state.defaults.workMinutes=50;});
 // Let the queued write begin before attempting another mutation.
 await Promise.resolve();await Promise.resolve();
 await assert.rejects(p.change(()=>{p.state.defaults.workMinutes=99;}),/Salvataggio in corso/);
 p.saveData=save;unblock();await first;
 assert.equal(p.state.defaults.workMinutes,50);
 await p.onunload();
});
test('local write failure rolls back and unlocks the next Obsidian mutation',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();await p.onload();
 const save=p.saveData.bind(p);
 p.saveData=()=>Promise.reject(Error('disk full'));
 await assert.rejects(p.change(()=>{p.state.defaults.workMinutes=45;}),/disk full/);
 assert.equal(p.state.sessions.length,0);
 p.saveData=save;
 await p.start('Studio',30,25);
 assert.equal(p.state.sessions.length,1);
 await p.onunload();
});

function dailyVault(plugin,initial='Studio +10:00-12:00 -30m'){
 let text='# Giorno\n\n```TEMPVS\n'+initial+'\n```\n\nAltre note.\n';
 const file={path:'Daily/2099-11-06.md',basename:'2099-11-06',extension:'md'};
 plugin.app.internalPlugins={getPluginById:()=>({instance:{options:{folder:'Daily'}}})};
 plugin.app.vault={getMarkdownFiles:()=>[file],getAbstractFileByPath:path=>path===file.path?file:null,read:async()=>text,process:async(f,change)=>{text=change(text);},on:()=>({})};
 const child=()=>({source:text.slice(text.indexOf('```TEMPVS\n')+10,text.indexOf('\n```',text.indexOf('```TEMPVS\n')+10)),ctx:{sourcePath:file.path,getSectionInfo:()=>({lineStart:2})},containerEl:{}});
 return {child,file,text:()=>text,edit:value=>{text=value;}};
}
test('daily note apply is idempotent, survives reload and mirrors new plugin sessions',async()=>{
 const {PluginClass,getSaved}=mockPlugin(false),p=new PluginClass(),vault=dailyVault(p);await p.onload();
 const plan=await p.daily.preview(vault.child());assert.equal(p.state.sessions.length,0);
 await p.daily.apply(plan);assert.equal(p.state.sessions.length,4);assert(!vault.text().includes('tempvs-session:'));assert(vault.text().endsWith('Altre note.\n'));
 const ids=p.state.sessions.map(s=>s.id);
 const again=await p.daily.preview(vault.child());await p.daily.apply(again);
 assert.deepEqual(p.state.sessions.map(s=>s.id),ids);assert.equal(getSaved().dailyNotes,undefined);
 await p.schedule('Lavoro +14:00-15:00 -30m','2099-11-06');
 assert.equal(p.state.sessions.length,6);assert(vault.text().includes('+14:00')&&vault.text().includes('@Lavoro'));
 await p.removeSession(p.state.sessions.at(-1).id);assert.equal(p.state.sessions.length,5);assert(!vault.text().includes('Lavoro +14:30-15:00'));
 await p.onunload();
 const next=new PluginClass();const reopened=dailyVault(next);reopened.edit(vault.text());await next.onload();await next.daily.initialize();
 assert.equal(Object.keys(next.dailyNotes).length,1);const repeated=await next.daily.preview(reopened.child());await next.daily.apply(repeated);assert.equal(next.state.sessions.length,5);await next.onunload();
});
test('daily note refuses stale previews and keeps drafts during plugin changes',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=dailyVault(p);await p.onload();
 const plan=await p.daily.preview(vault.child());vault.edit(vault.text().replace('-30m','-45m'));
 await assert.rejects(p.daily.apply(plan),/nota è cambiata/);assert.equal(p.state.sessions.length,0);
 await p.daily.apply(await p.daily.preview(vault.child()));
 const draft=vault.text().replace('Studio +10:00-11:30','Studio +10:00-12:00');vault.edit(draft);
 await p.schedule('Lavoro +14:00-14:30 -30m','2099-11-06');assert(vault.text().includes('Studio +10:00-12:00'));
 const child=vault.child(),preview=await p.daily.preview(child);
 await p.schedule('Personale +16:00-16:30 -30m','2099-11-06');
 await assert.rejects(p.daily.apply(preview),/sessioni sono cambiate/);await p.onunload();
});
test('daily note rolls back its text after an archive save failure and rejects file write failure',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=dailyVault(p);await p.onload();
 const original=vault.text(),plan=await p.daily.preview(vault.child()),save=p.saveData.bind(p);
 p.saveData=()=>Promise.reject(Error('disk full'));await assert.rejects(p.daily.apply(plan),/disk full/);
 assert.equal(p.state.sessions.length,0);assert.equal(Object.keys(p.dailyNotes).length,0);assert.equal(vault.text(),original);
 p.saveData=save;p.app.vault.process=async()=>{throw Error('file locked');};
 await assert.rejects(p.daily.apply(plan),/file locked/);assert.equal(p.state.sessions.length,0);await p.onunload();
});
test('daily code import adopts existing session IDs and isolates two notes for the same date',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=dailyVault(p);await p.onload();
 await p.daily.syncFile(vault.file.path);const ids=p.state.sessions.map(s=>s.id);
 await p.daily.apply(await p.daily.preview(vault.child()));assert.deepEqual(p.state.sessions.map(s=>s.id),ids);
 const other={...vault.file,path:'Other/2099-11-06.md'};const originalRead=p.app.vault.read,originalGet=p.app.vault.getAbstractFileByPath;
 p.app.vault.getAbstractFileByPath=path=>path===other.path?other:originalGet(path);
 p.app.vault.read=file=>file.path===other.path?Promise.resolve('```TEMPVS\nLavoro +16:00-16:30 -30m\n```'):originalRead(file);
 await assert.rejects(p.daily.preview({source:'Lavoro +16:00-16:30 -30m',ctx:{sourcePath:other.path,getSectionInfo:()=>({lineStart:0})},containerEl:{}}),/nota quotidiana|già un blocco/);await p.onunload();
});
test('a plugin change during note write cannot be overwritten by the prepared daily plan',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=dailyVault(p);await p.onload();
 const original=vault.text(),plan=await p.daily.preview(vault.child()),process=p.app.vault.process;
 let first=true;p.app.vault.process=async(...args)=>{await process(...args);if(first){first=false;p.state.defaults.workMinutes=50;await p.persist();}};
 await assert.rejects(p.daily.apply(plan),/sessioni sono cambiate durante il salvataggio/);
 assert.equal(p.state.defaults.workMinutes,50);assert.equal(p.state.sessions.length,0);assert.equal(vault.text(),original);await p.onunload();
});








test('e-ink uses one boundary alarm and no hidden countdown, retains focus and restores the device preference',async()=>{
 const {PluginClass,intervals,notices,context}=mockPlugin(true);
 const p=new PluginClass();await p.onload();
 const origin=new Date(2026,10,28,10).getTime();
 let now=origin;
 context.Date=class extends Date{
   constructor(...args){super(...(args.length?args:[now]));}
   static now(){return now;}
 };
 let alarm;
 context.window.setTimeout=(callback,delay)=>{alarm={callback,delay};return 1;};
 context.window.clearTimeout=()=>{alarm=null;};
 p.chimeEnabled=false;p.lastTick=now;p.setEink(true);
 assert.equal(intervals.size,0);
 const start=origin+60000,end=start+1800000;
 p.state.sessions=[{id:'eink-test',title:'Studio',area:'Studio',date:'2026-11-28',start:'10:01',end:'10:31',workMinutes:25,breakEnabled:true,
   timerStartedAt:new Date(start).toISOString(),timerEndsAt:new Date(end).toISOString()}];
 p.refresh();
 assert.equal(alarm.delay,60000);
 now=start;const queued=alarm; p.refresh();assert.equal(alarm,queued);alarm.callback();
 assert.match(notices.at(-1),/Inizia la sessione/);
 assert.equal(alarm.delay,1500000);
 const view={timerVisible:true,containerEl:{getClientRects:()=>[{}]},update(){}};
 p.app.workspace.getLeavesOfType=()=>[{view}];p.updateClock();
 assert.equal(intervals.size,1);
 view.timerVisible=false;p.updateClock();
 assert.equal(intervals.size,0);
 now=start+1500000;alarm.callback();
 assert.match(notices.at(-1),/Inizia la pausa/);
 assert.equal(p.state.sessions[0].actualSeconds,1500);
 assert.equal(alarm.delay,300000);
 now=end;alarm.callback();
 assert.equal(alarm,null);assert.equal(intervals.size,0);
 await p.onunload();
 const next=new PluginClass();await next.onload();
 assert.equal(next.eink,true);assert.equal(intervals.size,0);
 next.setEink(false);assert.equal(intervals.size,1);
 await next.onunload();assert.equal(intervals.size,0);
});



test('upgrade excludes archive-only sessions, allocations and Dropbox data even when the old ledger says otherwise',async()=>{
 const {PluginClass,getSaved}=mockPlugin(false),p=new PluginClass();
 const recovery=new Map();
 p.manifest={dir:'.obsidian/plugins/tempo-pomodoro'};
 p.app.vault.adapter={exists:async key=>recovery.has(key),write:async(key,data)=>recovery.set(key,data)};
 await p.saveData({archive:{sessions:[],history:[{area:'Studio',sessionId:'obsolete',minutes:120,linkedNotes:[{path:'Libro'}]}]},
   allocations:[{date:'2099-12-01',area:'Studio',minutes:30}],cloudData:{unused:true}});
 const book=await p.app.vault.create('Libro.md','```TEMPVS\nT: 2h @Studio\n```');
 await p.onload();await p.daily.initialize();
 assert.equal(p.state.sessions.length,0);assert.equal(p.state.history.length,0);
 assert.equal(p.allocatedOn('2099-12-01').length,0);
 assert.equal(p.app.vault.getMarkdownFiles().length,1);
 assert.match(book.text,/T: 2h @Studio/);assert.doesNotMatch(book.text,/C:/);
 assert.equal(getSaved().archive,undefined);assert.equal(getSaved().cloudData,undefined);assert.equal(recovery.size,1);
 await p.onunload();
});

test('a dated project note outside the configured daily location cannot contribute time',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();await p.onload();
 p.app.internalPlugins={getPluginById:()=>({instance:{options:{folder:'Daily',format:'YYYY-MM-DD'}}})};
 const vault=p.app.vault,source='```TEMPVS\n@Studio = 1h\n+09:00 30m done [[Libro]]\n```';
 const book=await vault.create('Libro.md','Testo');p.app.metadataCache={getFirstLinkpathDest:target=>vault.getAbstractFileByPath(target+'.md')};
 const daily=await vault.create('Daily/2099-12-01.md',source);
 const outside=await vault.create('Daily/Progetti/2099-12-02.md',source);
 await assert.rejects(p.daily.syncFile(outside.path),/nota quotidiana/);await p.daily.syncFile(daily.path);
 assert.match(book.text,/C: 30m @Studio/);assert.equal(p.state.history.filter(r=>r.completed).length,1);
 await p.onunload();
});










test('legacy timed ranges retain duration and can be reordered without converting their register',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();await p.onload();
 const v=p.app.vault;
 const f=await v.create('2090-10-10.md','~~~TEMPVS\nStudio +09:00-10:00 -30m\nLavoro +10:00-10:30 -30m\n~~~');
 await p.daily.syncFile(f.path);
 const [a,b,c]=p.state.sessions;
 await p.daily.moveTimes(new Map([[a.id,+new Date('2090-10-10T10:00')],[c.id,+new Date('2090-10-10T09:00')]]));
 assert.equal(p.state.sessions.length,3);assert.ok(p.state.sessions.every(s=>!s.linkedNotes?.length));
 assert.equal(p.state.history.filter(r=>r.registerBlock).length,0);
 assert.equal(p.state.sessions.find(s=>s.area==='Lavoro').start,'09:00');
 await p.daily.undoOrder();assert.match(f.text,/Lavoro \+10:00-10:30 -30m/);
 await p.onunload();
});



historical('retrospective runtime 1.0: daily expansion, editing, reload and deletion',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=p.app.vault;
 const day=await vault.create('2026-12-10.md','~~~TEMPVS\n@Studio = 2h\n+09:00 2h\n~~~');
 const a=await vault.create('A.md','~~~TEMPVS\nT: 7h @Studio\n~~~'),b=await vault.create('B.md','Testo B');
 p.app.metadataCache={getFirstLinkpathDest:target=>vault.getAbstractFileByPath(target.replace(/\.md$/,'')+'.md')};
 await p.onload();await p.daily.initialize();
 const first=p.state.history[0].sessionId;
 await p.daily.completeSessions(new Map([[first,1800]]));
 assert.match(day.text,/\+09:00 30m done/);assert.match(day.text,/\+09:30 1h30m/);
 day.text=day.text.replace('done','done [[A]] [[B]]');
 await p.daily.syncFile(day.path);
 assert.match(a.text,/T: 7h @Studio\nC: 15m @Studio/);
 assert.match(b.text,/C: 15m @Studio/);
 await p.onunload();
 const next=new PluginClass();next.app.metadataCache=p.app.metadataCache;
 await next.onload();await next.daily.initialize();
 assert.equal(next.state.history.filter(r=>r.completed).length,1,JSON.stringify([...next.daily.errors]));
 assert.match(a.text,/C: 15m @Studio/);
 day.text=day.text.replace(' [[B]]','');await next.daily.syncFile(day.path);
 assert.match(a.text,/C: 30m @Studio/);assert.doesNotMatch(b.text,/C:/);
 day.text=day.text.split('\n').filter(l=>!l.includes(' done')).join('\n');await next.daily.syncFile(day.path);
 assert.doesNotMatch(a.text,/C:/);assert.match(a.text,/T: 7h @Studio/);
 await next.onunload();
});

historical('retrospective runtime 1.0: timer boundary, unobserved slots, rename and rebuild',async()=>{
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass(),vault=p.app.vault;
 const realDate=Date;let time=+new Date('2026-12-10T09:29:59');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}};
 const day=await vault.create('2026-12-10.md','~~~TEMPVS\n@Studio = 2h\n+08:30 30m\n+09:00 1h\n~~~');
 const note=await vault.create('A.md','Testo');
 p.app.metadataCache={getFirstLinkpathDest:target=>vault.getAbstractFileByPath(target.replace(/\.md$/,'')+'.md')};
 await p.onload();await p.daily.initialize();
 const active=p.state.sessions.find(s=>s.start==='09:00');active.actualSeconds=1500;p.lastTick=time;
 time+=2000;p.tick();await p.completionWrite;
 assert.match(day.text,/\+09:00 30m done/);assert.doesNotMatch(day.text,/\+08:30 30m done/);
 day.text=day.text.replace('done','done [[A]]');await p.daily.syncFile(day.path);
 assert.match(note.text,/C: 30m @Studio/);
 const original=note.path,renamed='B.md',get=vault.getAbstractFileByPath;
 note.path=renamed;note.basename='B';
 vault.getAbstractFileByPath=path=>path===original?null:path===renamed?note:get(path);
 await p.daily.moveReferences(original,renamed);await p.daily.syncFile(day.path);
 assert.match(day.text,/\[\[B\]\]/);assert.match(note.text,/C: 30m @Studio/);
 note.text=note.text.replace('30m','9h');
 const command=p.commands.find(c=>c.id==='rebuild-note-ledgers');assert.ok(command);await command.callback();
 assert.match(note.text,/C: 30m @Studio/);
 await p.onunload();
});

test('immersive settings runtime: new install, existing data and persisted dismissal',async()=>{
 const fresh=mockPlugin(false),p=new fresh.PluginClass();await p.onload();
 assert.equal(p.breakSettings.enabled,true);assert.equal(p.breakSettings.holdSeconds,3);
 p.breakSettings.dismissed='test-key';await p.persist();await p.onunload();
 const again=new fresh.PluginClass();await again.onload();assert.equal(again.breakSettings.dismissed,'test-key');await again.onunload();
 const old=mockPlugin(true),existing=new old.PluginClass();await existing.saveData({format:2,defaults:{workMinutes:25}});
 await existing.onload();assert.equal(existing.breakSettings.enabled,false);await existing.onunload();
});

historical('break selection persists task membership in daily and reloads without completing the task',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();await p.onload();
 const date='2099-12-15';
 await p.schedule('Studio +09:00-10:00 -30m',date);
 const note=await p.app.vault.create('Studio.md','- [ ] Leggere ⌚️2x30m 📅 2099-12-14 ^read');
 const next=p.state.sessions.slice().sort((a,b)=>a.start.localeCompare(b.start))[0];
 const phase={kind:'break',end:new Date(date+'T09:00:00')},settings={includeUndated:false};
 const initial=await p.prepareBreakTasks(null,phase,settings);
 assert.equal(initial.candidates.length,1);
 await p.confirmBreakTasks(null,phase,settings,initial,new Set(['Studio.md#^read']));
 const day=p.app.vault.getMarkdownFiles().find(f=>f.path!==note.path);
 assert.match(day.text,/tempvs-tasks:/);assert.match(day.text,/Studio.md#\^read/);
 assert.equal(p.state.history.find(r=>r.sessionId===next.id).members[0].path,'Studio.md#^read');
 assert.match(note.text,/- \[ \]/);
 await p.onunload();
 const q=new PluginClass();await q.onload();await q.daily.initialize();
 assert.ok(q.state.history.some(r=>r.members?.some(m=>m.path==='Studio.md#^read')));
 const reloaded=await q.prepareBreakTasks(null,phase,settings);
 await q.confirmBreakTasks(null,phase,settings,reloaded,new Set());
 assert.ok(!q.state.history.some(r=>r.members?.length));
 assert.match(note.text,/- \[ \]/);await q.onunload();
});

historical('a sync change during selection rejects stale task data and retains existing plan',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();await p.onload();
 const date='2099-12-15';await p.schedule('Studio +09:00-10:00 -30m',date);
 const note=await p.app.vault.create('Studio.md','- [ ] Leggere ⌚️2x30m 📅 2099-12-14 ^read');
 const phase={kind:'break',end:new Date(date+'T09:00:00')},settings={includeUndated:false};
 const initial=await p.prepareBreakTasks(null,phase,settings);
 note.text=note.text.replace('[ ]','[x]');
 await assert.rejects(p.confirmBreakTasks(null,phase,settings,initial,new Set(['Studio.md#^read'])),/non è più idonea/);
 assert.ok(!p.state.history.some(r=>r.members?.length));
 await p.onunload();
});

historical('internal pause splits only the next cycle, preserves cadence and records task credit',async()=>{
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass();
 const realDate=Date;let time=+new Date('2026-12-14T09:00:00');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}};
 await p.onload();await p.start('Studio',90,25);
 const note=await p.app.vault.create('A.md','- [ ] Lettura ⌚️3x30m 📅 2026-12-14 ^read');
 const original=p.state.sessions[0];
 time=+new Date('2026-12-14T09:26:00');original.actualSeconds=1500;p.lastTick=time;
 const phase={kind:'break',end:new Date('2026-12-14T09:30:00')},settings={includeUndated:false};
 const initial=await p.prepareBreakTasks(original,phase,settings);
 assert.equal(initial.row.minutes,30);
 await p.confirmBreakTasks(original,phase,settings,initial,new Set(['A.md#^read']));
 const sessions=p.state.sessions.slice().sort((a,b)=>a.start.localeCompare(b.start));
 assert.equal(sessions.length,3);
 assert.deepEqual(Array.from(sessions,s=>s.start),['09:00','09:30','10:00']);
 assert.deepEqual(Array.from(sessions,s=>s.end),['09:30','10:00','10:30']);
 assert.equal(sessions[0].actualSeconds,1500);
 assert.equal(sessions[1].members[0].path,'A.md#^read');
 assert.equal(sessions[2].members.length,0);
 assert.equal(sessions[1].phaseSchedule.timerEndsAt,original.timerEndsAt);
 time=+new Date('2026-12-14T10:00:00');
 await p.daily.completeSessions(new Map([[sessions[1].id,1800]]));
 const row=p.state.history.find(r=>r.sessionId===sessions[1].id);
 assert.equal(row.completed,true);assert.equal(row.members.length,1);
 assert.match(note.text,/C: 30m @Studio/);assert.match(note.text,/- \[ \]/);
 await p.onunload();
});


historical('explicit exemption persists for one of three units, and removing ! restores the standard pause',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();await p.onload();
 const date='2099-12-15';
 await p.schedule('Studio +09:00-10:00 -30m',date);
 const note=await p.app.vault.create('Studio.md','- [ ] Routine ⌚️3x30m! 📅 2099-12-14 ^read');
 const phase={kind:'break',end:new Date(date+'T09:00:00')},settings={includeUndated:false};
 const initial=await p.prepareBreakTasks(null,phase,settings);
 await p.confirmBreakTasks(null,phase,settings,initial,new Set(['Studio.md#^read']));
 let next=p.state.sessions.find(s=>s.start==='09:00');
 assert.equal(next.breakEnabled,false);assert.equal(next.members[0].seconds,1800);
 assert.equal(next.members[0].noBreak,true);
 note.text=note.text.replace('30m!','30m');
 await p.taskSync.reconcile(note.path);
 next=p.state.sessions.find(s=>s.start==='09:00');
 assert.equal(next.breakEnabled,true);
 assert.equal(Boolean(next.members[0].noBreak),false);
 assert.equal(Boolean(next.continuous),false);
 await p.onunload();
});


historical('heading association materializes eligible tasks in one flexible session and persists exemption',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();await p.onload();
 const date='2099-12-15',vault=p.app.vault;
 await vault.create('Routine.md','# Mattina\n- [ ] A ⌚️1x3m! ^a\n## Figlia\n- [ ] B ⌚️1x5m! ^b\n- [x] C ⌚️1x1m! ^c\n- [>] D ⌚️1x1m! ^d\n# Sera\n- [ ] E ⌚️1x5m! ^e');
 const day=await vault.create(date+'.md','~~~TEMPVS\n@Personale = 2h\n+ 1h [[Routine#Mattina]]\n~~~');
 await p.daily.syncFile(day.path);
 const rows=p.state.history.filter(r=>r.registerDay===date);
 assert.equal(rows.length,1);assert.equal(rows[0].minutes,60);assert.equal(rows[0].start,null);
 assert.deepEqual(Array.from(rows[0].members,m=>m.path),['Routine.md#^a','Routine.md#^b']);
 assert.match(day.text,/tempvs-tasks:/);
 const phase={kind:'break',end:new Date(date+'T09:00:00')},settings={includeUndated:true};
 const free=await p.prepareBreakTasks(null,phase,settings);
 assert.equal(free.free,true);assert.equal(free.row.sessionId,rows[0].sessionId);
 assert.equal(p.state.sessions.length,0);
 await p.onunload();
});

import {replanSession,editProspectiveMembers} from '../obsidian/session-edit.js';
test('replan a flexible canonical session without duplicates; overlap and stale edits rejected',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();await p.onload();
 const date='2099-12-15',day=await p.app.vault.create(date+'.md','~~~TEMPVS\n@Personale = 2h\n+ 30m\n+10:00 30m\n~~~');
 await p.daily.syncFile(day.path);
 const id=Object.keys(p.daily.bindings)[0],r=p.state.history.find(x=>!x.start),key=r.sessionId;
 const source=p.daily.bindings[id].source;
 await assert.rejects(replanSession(p.daily,id,source,key,{start:new Date(date+'T10:00:00'),minutes:30}),/sovrappongono/);
 assert.equal(p.daily.bindings[id].source,source);
 await replanSession(p.daily,id,source,key,{start:new Date(date+'T09:00:00'),minutes:45});
 assert.equal(p.state.history.length,2);assert.equal(p.state.history.find(x=>x.sessionId===key).minutes,45);
 assert.match(day.text,/\+09:00 45m \(45m\)/);
 await assert.rejects(replanSession(p.daily,id,source,key,{start:null}),/daily è cambiata/);
 await replanSession(p.daily,id,p.daily.bindings[id].source,key,{start:null});
 assert.equal(p.state.history.find(x=>x.sessionId===key).start,null);assert.equal(p.state.sessions.length,1);
 await p.onunload();
});


historical('retrospective final break attribution preserves clock, actual work, checkbox and daily credit',async()=>{
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass();
 const realDate=Date;let time=+new Date('2026-12-15T09:00:00');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}};
 await p.onload();
 const day=await p.app.vault.create('2026-12-15.md','~~~TEMPVS\n@Studio = 1h\n+09:00 30m\n+09:30 30m\n~~~');
 const note=await p.app.vault.create('A.md','# Lettura\n- [x] Prima ⌚️1x3m! ^a\n- [ ] Seconda ⌚️1x5m ^b');
 await p.daily.syncFile(day.path);
 let s=p.state.sessions.find(s=>s.start==='09:00'),key=s.id;
 time=+new Date('2026-12-15T09:26:00');s.actualSeconds=1500;p.lastTick=time;
 const phase={kind:'break',start:new Date('2026-12-15T09:25:00'),end:new Date('2026-12-15T09:30:00')};
 const initial=p.prepareBreakAttribution(s,phase),tasks=p.taskSync.index(note.path,note.text);
 assert.equal(initial.work,1500);
 await assert.rejects(p.confirmBreakAttribution(s,phase,initial,{tasks:[{task:tasks[0],seconds:1501}]}),/supera/);
 await p.confirmBreakAttribution(s,phase,initial,{note:'A#Lettura',tasks:[{task:tasks[0],seconds:180},{task:tasks[1],seconds:300}]});
 s=p.state.sessions.find(s=>s.id===key);
 assert.equal(Boolean(s.finished),false);assert.equal(s.breakEnabled,true);assert.equal(s.actualSeconds,1500);
 assert.equal(s.start,'09:00');assert.equal(s.end,'09:30');
 assert.match(day.text,/work=1500s/);assert.doesNotMatch(day.text,/ done/);
 assert.match(note.text,/- \[x\] Prima/);assert.match(note.text,/- \[ \] Seconda/);
 await assert.rejects(p.confirmBreakAttribution(s,phase,initial,{tasks:[]}),/cambiato/);
 time=+phase.end;await p.daily.completeSessions(new Map([[key,1800]]));
 const r=p.state.history.find(r=>r.sessionId===key);
 assert.equal(r.completed,true);assert.equal(r.completedSeconds,1800);assert.equal(r.actualWorkSeconds,1500);
 assert.deepEqual(Array.from(r.members,m=>m.actualSeconds),[180,300]);
 assert.equal(p.state.history.length,2);assert.match(note.text,/C: 25m @Studio/);
 await p.onunload();
});


historical('internal pauses attribute each observed cycle without fragmenting the daily or doubling credits',async()=>{
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass();
 const realDate=Date;let time=+new Date('2026-12-15T09:00:00');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}};
 await p.onload();await p.start('Studio',90,25);
 const a=await p.app.vault.create('A.md','- [ ] Prima ⌚️1x10m ^a');
 const b=await p.app.vault.create('B.md','- [x] Seconda ⌚️1x20m ^b');
 const day=p.app.vault.getMarkdownFiles().find(f=>f.path!==a.path&&f.path!==b.path);
 const key=p.state.sessions[0].id;
 const move=until=>{while(time<+until){time=Math.min(time+10000,+until);p.record();}};
 const phase=(start,end)=>({kind:'break',start:new Date('2026-12-15T'+start+':00'),end:new Date('2026-12-15T'+end+':00')});
 const current=()=>p.state.sessions.find(s=>s.id===key);
 move(new Date('2026-12-15T09:26:00'));
 const first=phase('09:25','09:30');
 let snap=p.prepareBreakAttribution(current(),first);
 assert.equal(snap.work,1500);assert.equal(snap.cycleMode,true);
 await p.confirmBreakAttribution(current(),first,snap,{note:'A',tasks:[{task:p.taskSync.index(a.path,a.text)[0],seconds:600}]});
 snap=p.prepareBreakAttribution(current(),first);
 await p.confirmBreakAttribution(current(),first,snap,{note:'A',tasks:[{member:snap.members[0],seconds:900}]});
 assert.equal(p.state.history.length,1);assert.equal(p.state.history[0].cycleAttributions.length,1);
 assert.equal(p.state.history[0].cycleAttributions[0].tasks[0].seconds,900);
 move(new Date('2026-12-15T09:56:00'));
 const second=phase('09:55','10:00');snap=p.prepareBreakAttribution(current(),second);
 assert.equal(snap.work,1500);assert.equal(current().actualSeconds,3000);
 await p.confirmBreakAttribution(current(),second,snap,{note:'B',tasks:[{task:p.taskSync.index(b.path,b.text)[0],seconds:1200}]});
 move(new Date('2026-12-15T10:26:00'));
 const third=phase('10:25','10:30');snap=p.prepareBreakAttribution(current(),third);assert.equal(snap.work,1500);
 await p.confirmBreakAttribution(current(),third,snap,{note:'',tasks:[]});
 assert.equal(p.state.history.length,1);assert.equal(current().end,'10:30');assert.equal(Boolean(current().finished),false);
 assert.doesNotMatch(day.text,/ done/);
 move(new Date('2026-12-15T10:30:00'));await p.completionWrite;
 const r=p.state.history[0];assert.equal(r.completed,true);assert.equal(r.actualWorkSeconds,4500);assert.equal(r.completedSeconds,5400);assert.equal(r.cycleAttributions.length,3);
 assert.match(a.text,/C: 25m @Studio/);assert.match(b.text,/C: 25m @Studio/);assert.match(a.text,/- \[ \]/);assert.match(b.text,/- \[x\]/);
 await p.onunload();
});

historical('register replay rolls back a preview when the timer becomes active during the note write',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=dailyVault(p,'@Studio = 1h\n+09:00 1h [[A]]');await p.onload();
 await p.daily.syncFile(vault.file.path);
 const original=vault.text(),id=p.state.sessions[0].id;
 const plan=await p.daily.preview(vault.child(),'@Studio = 1h');
 const process=p.app.vault.process;let first=true;
 p.app.vault.process=async(...args)=>{await process(...args);if(first){first=false;Object.assign(p.state.sessions[0],{actualSeconds:420,paused:true});}};
 await assert.rejects(p.daily.apply(plan),/sessione TEMPVS è in corso/);
 assert.equal(vault.text(),original);
 assert.equal(p.state.sessions[0].id,id);assert.equal(p.state.sessions[0].actualSeconds,420);assert.equal(p.state.sessions[0].paused,true);
 assert.ok(!p.state.syncDeleted.sessions.includes(id));assert.ok(!p.state.syncDeleted.history.includes(id));
 assert.equal(Object.values(p.daily.bindings)[0].source,'@Studio = 1h\n+09:00 1h [[A]]');
 await p.onunload();
});

historical('startup reconciliation of a missing daily protects its active register timer and binding',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=dailyVault(p,'@Studio = 1h\n+09:00 1h [[A]]');await p.onload();
 await p.daily.syncFile(vault.file.path);
 const id=p.state.sessions[0].id;
 Object.assign(p.state.sessions[0],{actualSeconds:420,paused:true});
 p.app.vault.getMarkdownFiles=()=>[];p.app.vault.getAbstractFileByPath=()=>null;
 await p.daily.initialize();
 assert.equal(p.state.sessions[0].id,id);assert.equal(p.state.sessions[0].actualSeconds,420);assert.equal(p.state.sessions[0].paused,true);
 assert.ok(p.daily.bindingId(vault.file.path));assert.ok(p.daily.unreadDays.has(vault.file.path));
 assert.match(p.daily.errors.get(vault.file.path),/sessione TEMPVS è in corso/);
 assert.ok(!p.state.syncDeleted.sessions.includes(id));assert.ok(!p.state.syncDeleted.history.includes(id));
 await p.onunload();
});

historical('missing daily delete and recovery preserve a finished timer until explicit completion succeeds',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=dailyVault(p,'@Studio = 1h\n+09:00 1h [[A]]');
 const callbacks=new Map(),api=p.app.vault;
 api.on=(event,callback)=>{const entries=callbacks.get(event)||[];entries.push(callback);callbacks.set(event,entries);return {};};
 await p.onload();await p.daily.syncFile(vault.file.path);
 const live=p.state.sessions[0],id=live.id,binding=p.daily.bindingId(vault.file.path);
 Object.assign(live,{finished:true,actualSeconds:2700,actualSource:'timer'});
 const before=JSON.parse(JSON.stringify(live));
 const lookup=api.getAbstractFileByPath,list=api.getMarkdownFiles;
 api.getAbstractFileByPath=()=>null;api.getMarkdownFiles=()=>[];
 for(const callback of callbacks.get('delete'))callback(vault.file);
 await p.daily.chain.catch(()=>{});
 assert.equal(p.daily.bindingId(vault.file.path),binding);
 assert.ok(p.daily.unreadDays.has(vault.file.path));
 assert.deepEqual(JSON.parse(JSON.stringify(p.state.sessions[0])),before);
 assert.match(p.daily.errors.get(vault.file.path),/in attesa di registrazione/);
 assert.ok(!p.state.syncDeleted.sessions.includes(id));assert.ok(!p.state.syncDeleted.history.includes(id));
 api.getAbstractFileByPath=lookup;api.getMarkdownFiles=list;
 await p.daily.syncFile(vault.file.path);
 assert.ok(!p.daily.unreadDays.has(vault.file.path));assert.ok(!p.daily.errors.has(vault.file.path));
 assert.deepEqual(JSON.parse(JSON.stringify(p.state.sessions[0])),before);
 await p.daily.completeSessions(new Map([[id,3599]]));
 const record=p.state.history.find(r=>r.sessionId===id);
 assert.equal(record.completed,true);assert.equal(record.completedSeconds,3599);
 assert.equal(p.state.sessions.find(s=>s.id===id).actualSeconds,2700);
 assert.match(vault.text(),/done=3599s/);
 assert.ok(!p.state.syncDeleted.sessions.includes(id));assert.ok(!p.state.syncDeleted.history.includes(id));
 await p.onunload();
});

test('completion writer protects another live session and keeps measured metadata on the selected session',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=dailyVault(p,'@Studio = 1h\n+09:00 30m [[A]]\n+09:30 30m [[B]]');
 await p.onload();await p.daily.syncFile(vault.file.path);
 const first=p.state.sessions[0],other=p.state.sessions[1];
 Object.assign(first,{finished:true,actualSeconds:1400,actualSource:'timer',noteWork:{estimate:1400}});
 Object.assign(other,{actualSeconds:300,paused:true,actualSource:'timer',noteWork:{estimate:300}});
 const before=JSON.parse(JSON.stringify(other));
 await p.daily.completeSessions(new Map([[first.id,1799]]));
 const done=p.state.sessions.find(s=>s.id===first.id);
 assert.equal(done.completed,true);assert.equal(done.actualSeconds,1400);assert.equal(done.actualSource,'timer');
 assert.equal(done.noteWork.estimate,1400);
 assert.deepEqual(JSON.parse(JSON.stringify(p.state.sessions.find(s=>s.id===other.id))),before);
 assert.match(vault.text(),/done=1799s/);
 assert.ok(!p.state.syncDeleted.sessions.includes(other.id));assert.ok(!p.state.syncDeleted.history.includes(other.id));
 await p.onunload();
});


historical('planning allocation rejects a collateral register change before writing the daily',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=dailyVault(p,'@Studio = 2h\n+09:00 1h [[A]]');
 await p.onload();await p.daily.syncFile(vault.file.path);
 const live=p.state.sessions[0];Object.assign(live,{actualSeconds:420,paused:true,actualSource:'timer',noteWork:{estimate:420}});
 const before=JSON.parse(JSON.stringify(live)),original=vault.text();
 const rows=[{date:'2099-11-06',area:'Studio',minutes:30,start:'10:00'}];
 await assert.rejects(p.daily.writeAllocations(rows,false,text=>text.replace('[[A]]','[[B]]')),/sessione TEMPVS è in corso/);
 assert.equal(vault.text(),original);
 assert.deepEqual(JSON.parse(JSON.stringify(p.state.sessions[0])),before);
 assert.ok(!p.state.syncDeleted.sessions.includes(live.id));assert.ok(!p.state.syncDeleted.history.includes(live.id));
 await p.daily.writeAllocations(rows,false,text=>text.replace('\n\x60\x60\x60\n','\n+10:00 30m\n\x60\x60\x60\n'));
 assert.equal(p.state.sessions.length,2);
 assert.deepEqual(JSON.parse(JSON.stringify(p.state.sessions.find(s=>s.id===live.id))),before);
 await p.onunload();
});

test('future register reordering and undo preserve an unrelated running timer',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=dailyVault(p,'@Studio = 2h\n+09:00 30m [[A]]\n+10:00 30m');
 await p.onload();await p.daily.syncFile(vault.file.path);
 const live=p.state.sessions[0],future=p.state.sessions[1];
 Object.assign(live,{actualSeconds:420,paused:true,actualSource:'timer',noteWork:{estimate:420}});
 const before=JSON.parse(JSON.stringify(live));
 await p.daily.moveTimes(new Map([[future.id,+new Date('2099-11-06T10:30')]]));
 assert.equal(p.state.sessions.find(s=>s.id===future.id).start,'10:30');
 assert.deepEqual(JSON.parse(JSON.stringify(p.state.sessions.find(s=>s.id===live.id))),before);
 await p.daily.undoOrder();
 assert.equal(p.state.sessions.find(s=>s.id===future.id).start,'10:00');
 assert.deepEqual(JSON.parse(JSON.stringify(p.state.sessions.find(s=>s.id===live.id))),before);
 await p.onunload();
});


historical('canonical split writer keeps original ID and unrelated paused timer',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=dailyVault(p,'@Studio = 2h\n+09:00 1h [[A]]\n+10:00 30m [[B]]');
 await p.onload();await p.daily.syncFile(vault.file.path);
 const first=p.state.sessions.find(s=>s.start==='09:00'),other=p.state.sessions.find(s=>s.start==='10:00');
 Object.assign(other,{actualSeconds:300,paused:true,actualSource:'timer',noteWork:{b:300}});
 const before=JSON.parse(JSON.stringify(other)),source=p.daily.bindings[first.noteBlockId].source;
 await p.daily.splitSession(first.id,'09:30',source);
 assert.equal(p.state.sessions.length,3);
 assert.equal(p.state.sessions.find(s=>s.id===first.id).end,'09:30');
 assert.ok(p.state.sessions.some(s=>s.start==='09:30'&&s.end==='10:00'));
 assert.deepEqual(JSON.parse(JSON.stringify(p.state.sessions.find(s=>s.id===other.id))),before);
 assert.ok(!p.state.syncDeleted.sessions.includes(first.id));assert.ok(!p.state.syncDeleted.history.includes(first.id));
 await p.onunload();
});


test('legacy register split writer keeps the original slot ID and unrelated live timer',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=dailyVault(p,'Studio = 2h\n09:00-10:00 x1\n10:00-10:30 x1');
 await p.onload();await p.daily.syncFile(vault.file.path);
 const first=p.state.sessions.find(s=>s.start==='09:00'),other=p.state.sessions.find(s=>s.start==='10:00');
 assert.ok(first);assert.ok(other);
 Object.assign(other,{actualSeconds:300,paused:true,actualSource:'timer',noteWork:{b:300}});
 const before=JSON.parse(JSON.stringify(other)),source=p.daily.bindings[first.noteBlockId].source;
 await p.daily.splitSession(first.id,'09:30',source);
 assert.equal(p.state.sessions.length,3);
 assert.equal(p.state.sessions.find(s=>s.id===first.id).end,'09:30');
 assert.deepEqual(JSON.parse(JSON.stringify(p.state.sessions.find(s=>s.id===other.id))),before);
 assert.ok(!p.state.syncDeleted.sessions.includes(first.id));assert.ok(!p.state.syncDeleted.history.includes(first.id));
 await p.onunload();
});


test('replan writer rolls back if selected timer starts during the note write',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=dailyVault(p,'@Studio = 2h\n+09:00 30m [[A]]\n+10:00 30m [[B]]');
 await p.onload();await p.daily.syncFile(vault.file.path);
 const first=p.state.sessions.find(s=>s.start==='09:00'),other=p.state.sessions.find(s=>s.start==='10:00');
 const id=first.noteBlockId,source=p.daily.bindings[id].source,original=vault.text(),otherBefore=JSON.parse(JSON.stringify(other));
 const process=p.app.vault.process;let writing=true;
 p.app.vault.process=async(...args)=>{await process(...args);if(writing){writing=false;Object.assign(p.state.sessions.find(s=>s.id===first.id),{actualSeconds:420,paused:true});}};
 await assert.rejects(replanSession(p.daily,id,source,first.id,{start:new Date('2099-11-06T09:15:00')}),/sessione TEMPVS è in corso|sessioni sono cambiate/);
 assert.equal(vault.text(),original);assert.equal(p.daily.bindings[id].source,source);
 const live=p.state.sessions.find(s=>s.id===first.id);
 assert.equal(live.start,'09:00');assert.equal(live.actualSeconds,420);assert.equal(live.paused,true);
 assert.deepEqual(JSON.parse(JSON.stringify(p.state.sessions.find(s=>s.id===other.id))),otherBefore);
 assert.ok(!p.state.syncDeleted.sessions.includes(first.id));assert.ok(!p.state.syncDeleted.history.includes(first.id));
 await p.onunload();
});


// The clock is fixed in the bundle; no elapsed work is fabricated by the
// fixture's record callback. The prospective caller itself uses real source
// code, and commits through the actual bundled DailyBlocks implementation.
async function sequenceSplitFixture(time,extra=''){
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass();
 const realDate=Date,now=+new Date('2099-11-06T'+time);
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};
 const vault=dailyVault(p,'@Studio = 1h\n+09:00 1h (1h) <!-- tempvs-tasks: seq [[A.md#^a|A]]=600s [[B.md#^b|B]]=600s --> <!-- tempvs-allocation:slot-sequence-fixture -->'+extra);
 await p.onload();await p.daily.syncFile(vault.file.path);
 p.record=()=>{};
 const live=p.state.sessions.find(s=>s.id==='sequence-fixture');
 assert.ok(live);assert.equal(live.continuous,true);
 Object.assign(live,{actualSeconds:700,actualSource:'timer',sequenceState:{paths:['A.md#^a','B.md#^b'],credited:[600,100],index:1,hold:true}});
 return {p,vault,live};
}
test('prospective member edit preserves measured sequence through actual daily commit',async()=>{
 const {p,vault,live}=await sequenceSplitFixture('09:20:00');
 const id=live.noteBlockId,source=p.daily.bindings[id].source;
 const snapshot=JSON.parse(JSON.stringify(live.sequenceState));
 await editProspectiveMembers(p.daily,id,source,live.id,+new Date('2099-11-06T09:30:00'),+new Date('2099-11-06T10:00:00'),draft=>{
  draft.members=[{path:'C.md#^c',label:'C',seconds:600}];
 });
 const first=p.state.sessions.find(s=>s.id===live.id),second=p.state.sessions.find(s=>s.start==='09:30');
 assert.equal(first.end,'09:30');assert.equal(first.actualSeconds,700);
 assert.deepEqual(JSON.parse(JSON.stringify(first.sequenceState)),snapshot);
 assert.equal(second.actualSeconds,0);assert.equal(second.sequenceState,undefined);
 assert.equal(second.members[0].path,'C.md#^c');
 assert.match(vault.text(),/C.md#\^c/);
 assert.equal(p.state.history.length,2);
 assert.ok(!p.state.syncDeleted.sessions.includes(live.id));assert.ok(!p.state.syncDeleted.history.includes(live.id));
 await p.onunload();
});
test('unrepresentable historical sequence split restores daily, binding and measured record',async()=>{
 const {p,vault,live}=await sequenceSplitFixture('09:40:00');
 const id=live.noteBlockId,source=p.daily.bindings[id].source,original=vault.text(),before=JSON.parse(JSON.stringify(p.state));
 await assert.rejects(p.daily.splitSession(live.id,'09:30',source),/non può preservare esattamente/);
 assert.equal(vault.text(),original);assert.equal(p.daily.bindings[id].source,source);
 assert.deepEqual(JSON.parse(JSON.stringify(p.state)),before);
 await p.onunload();
});

historical('candidate task sync writes variable individual slots with task links and reflects without expanding estimate',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();await p.onload();
 const date='2099-12-15',vault=p.app.vault;
 const day=await vault.create(date+'.md','~~~TEMPVS\n@Studio = 2h\n~~~');
 await p.daily.syncFile(day.path);
 const note=await vault.create('Candidate.md','- [ ] Lettura <!--tempvs:'+date+'|pending--> ⌚️40m +15:00 @Studio ^read');
 assert.ok(p.taskSync.index(note.path,note.text)[0].error);
 p.taskSync.candidateTaskGrammar=true;
 const [task]=p.taskSync.index(note.path,note.text);
 assert.deepEqual(Array.from(task.slotMinutes),[30,10]);
 await p.taskSync.apply(task,'Studio');
 const rows=p.state.history.filter(r=>r.registerDay===date);
 assert.deepEqual(Array.from(rows,r=>r.minutes),[30,10]);
 assert.deepEqual(Array.from(rows,r=>r.start),['15:00','15:30']);
 assert.ok(rows.every(r=>r.linkedNotes[0]?.path==='Candidate.md#^read'&&r.planned&&!r.completed));
 assert.match(day.text,/\[\[Candidate\.md#\^read\|⌚ Lettura\]\]/u);
 assert.match(note.text,/⌚️40m \+15:00 @Studio/);
 const ids=Array.from(rows,r=>r.sessionId);
 await p.daily.syncFile(day.path);
 assert.deepEqual(Array.from(p.state.history.filter(r=>r.registerDay===date),r=>r.sessionId),ids);
 await p.daily.moveTimes(new Map([[ids[1],+new Date(date+'T18:00')]]));
 await p.taskSync.reflect(p.taskSync.index(note.path,note.text)[0]);
 assert.match(note.text,/⌚️40m \+15:00 \+18:00 @Studio/);
 const reflected=p.taskSync.index(note.path,note.text)[0];
 assert.equal(reflected.signature,reflected.token);
 assert.deepEqual(Array.from(reflected.slotMinutes),[30,10]);
 assert.equal(p.taskSync.stats(reflected).scheduled,2);
 assert.equal(p.taskSync.stats(reflected).seconds,0);
 assert.match(note.text,/^- \[ \]/);
 await p.onunload();
});

historical('manual task scheduling uses task-specific guarded daily writer and keeps residual slot',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();await p.onload();
 const date='2099-12-16',vault=p.app.vault;
 const day=await vault.create(date+'.md','~~~TEMPVS\n@Studio = 2h\n~~~');
 await p.daily.syncFile(day.path);
 const note=await vault.create('Manual.md','- [ ] Lettura ⌚️40m @Studio ^manual');
 p.taskSync.candidateTaskGrammar=true;
 const [task]=p.taskSync.index(note.path,note.text);
 await assert.rejects(p.daily.writeAllocations([{date,area:'Studio',minutes:30,start:'15:00',note:{path:'Manual.md#^manual',label:'⌚ Lettura'}}]),/appartengono soltanto alle aree/);
 await assert.rejects(p.taskSync.scheduleManual(task,date,'Studio','15:00',3),/Numero di sessioni/);
 await p.taskSync.scheduleManual(task,date,'Studio','15:00',2);
 const rows=p.state.history.filter(r=>r.registerDay===date);
 assert.deepEqual(Array.from(rows,r=>[r.start,r.minutes]),[['15:00',30],['15:30',10]]);
 assert.ok(rows.every(r=>r.linkedNotes[0]?.path==='Manual.md#^manual'&&r.planned&&!r.completed));
 assert.match(day.text,/Manual\.md#\^manual/);
 assert.equal(p.taskSync.stats(task).seconds,0);
 assert.match(note.text,/^- \[ \]/);
 const before=day.text,archive=JSON.stringify(p.state);
 await assert.rejects(p.taskSync.scheduleManual({...task,line:task.line+' changed'},date,'Studio','18:00',2),/task è cambiata/);
 assert.equal(day.text,before);assert.equal(JSON.stringify(p.state),archive);
 await p.onunload();
});

historical('opt-in daily heading materialization rolls back a concurrent live timer and then replays individual slots',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();await p.onload();
 const date='2099-12-17',vault=p.app.vault;
 const routine=await vault.create('HeadingCandidate.md','# Mattina\n- [ ] A ⌚️1x35m! ^a\n- [ ] B ⌚️1x10m! ^b');
 const day=await vault.create(date+'.md','~~~TEMPVS\n@Studio = 2h\n+09:00 1h\n+11:00 30m\n~~~');
 await p.daily.syncFile(day.path);
 const first=p.state.sessions.find(s=>s.date===date&&s.start==='09:00'),key=first.noteBlockId;
 const ids=Array.from(p.state.history.filter(r=>r.registerDay===date),r=>r.sessionId);
 const source=p.daily.bindings[key].source;
 day.text=day.text.replace('+09:00 1h','+09:00 1h [[HeadingCandidate#Mattina|Alias]]');
 const edited=day.text,process=vault.process;let armed=true;
 vault.process=async(file,edit)=>{
  await process(file,edit);
  if(armed&&file.path===day.path&&file.text.includes('tempvs-tasks:')){
   armed=false;Object.assign(p.state.sessions.find(s=>s.id===first.id),{actualSeconds:420,paused:true});
  }
 };
 await assert.rejects(p.daily.syncFile(day.path,{candidateGrammar:true}),/sessione TEMPVS è in corso|sessioni sono cambiate/);
 assert.equal(armed,false);
 assert.equal(day.text,edited);assert.equal(p.daily.bindings[key].source,source);
 const live=p.state.sessions.find(s=>s.id===first.id);
 assert.equal(live.actualSeconds,420);assert.equal(live.paused,true);
 assert.deepEqual(Array.from(p.state.history.filter(r=>r.registerDay===date),r=>r.sessionId),ids);
 assert.ok(!p.state.syncDeleted.sessions.includes(first.id));assert.ok(!p.state.syncDeleted.history.includes(first.id));
 Object.assign(live,{actualSeconds:0,paused:false});
 await p.daily.syncFile(day.path,{candidateGrammar:true});
 const rows=p.state.history.filter(r=>r.registerDay===date);
 assert.deepEqual(Array.from(rows,r=>r.sessionId),ids);
 assert.deepEqual(Array.from(rows,r=>r.minutes),[30,30,30]);
 assert.deepEqual(Array.from(rows.slice(0,2),r=>Array.from(r.members,m=>[m.path,m.seconds])),[
  [['HeadingCandidate.md#^a',1800]],[['HeadingCandidate.md#^a',300],['HeadingCandidate.md#^b',600]]]);
 assert.ok(rows.every(r=>r.planned&&!r.completed));
 assert.match(routine.text,/^- \[ \] A/m);
 const written=day.text;
 await p.daily.syncFile(day.path,{force:true});
 assert.equal(day.text,written);
 assert.deepEqual(Array.from(p.state.history.filter(r=>r.registerDay===date),r=>r.sessionId),ids);
 await p.onunload();
});

 historical('manual candidate scheduling uses the remaining slot and allows explicit extra work',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();await p.onload();
 const date='2099-12-18',vault=p.app.vault;
 const day=await vault.create(date+'.md','~~~TEMPVS\n@Studio = 3h\n~~~');
 await p.daily.syncFile(day.path);
 const note=await vault.create('ManualResidual.md','- [ ] Lettura ⌚️40m @Studio ^residual');
 p.taskSync.candidateTaskGrammar=true;
 const [task]=p.taskSync.index(note.path,note.text);
 await p.taskSync.scheduleManual(task,date,'Studio','15:00',1);
 const rows=()=>p.state.history.filter(r=>r.registerDay===date);
 const first=rows()[0].sessionId;
 assert.deepEqual(Array.from(rows(),r=>r.minutes),[30]);
 const before=day.text;
 await assert.rejects(p.taskSync.scheduleManual(task,date,'Studio','18:00',2),/superiore a quelle residue/);
 assert.equal(day.text,before);
 await p.taskSync.scheduleManual(task,date,'Studio','18:00',1);
 assert.deepEqual(Array.from(rows(),r=>[r.start,r.minutes]),[['15:00',30],['18:00',10]]);
 assert.equal(rows()[0].sessionId,first);
 await assert.rejects(p.taskSync.scheduleManual(task,date,'Studio','19:00',1),/superiore a quelle residue/);
 await p.taskSync.scheduleManual(task,date,'Studio','19:00',1,true);
 assert.deepEqual(Array.from(rows(),r=>r.minutes),[30,10,30]);
 assert.ok(rows().every(r=>r.planned&&!r.completed));
 assert.equal(p.taskSync.stats(task).seconds,0);
 await p.onunload();
});

historical('heading IDs survive a concurrent note edit and failed daily commit without duplication',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();await p.onload();
 const date='2099-12-19',vault=p.app.vault;
 const a=await vault.create('HeadingA.md','# Mattina\n- [ ] A ⌚️1x30m!\n- [ ] B ⌚️1x30m!');
 const b=a;
 const day=await vault.create(date+'.md','~~~TEMPVS\n@Studio = 1h\n+09:00 1h\n~~~');
 await p.daily.syncFile(day.path);
 const first=p.state.sessions.find(s=>s.date===date&&s.start==='09:00'),key=first.noteBlockId;
 const ids=Array.from(p.state.history.filter(r=>r.registerDay===date),r=>r.sessionId);
 const source=p.daily.bindings[key].source;
 day.text=day.text.replace('+09:00 1h','+09:00 1h [[HeadingA#Mattina]]');
 const edited=day.text,process=vault.process;
 let concurrent=true,armed=false;
 vault.process=async(file,edit)=>{
  if(concurrent&&file.path===b.path&&file.text.includes(' ^tv-')){concurrent=false;b.text+=' changed';}
  await process(file,edit);
  if(armed&&file.path===day.path&&file.text.includes('tempvs-tasks:')){
   armed=false;Object.assign(p.state.sessions.find(s=>s.id===first.id),{actualSeconds:420,paused:true});
  }
 };
 await assert.rejects(p.daily.syncFile(day.path,{candidateGrammar:true}),/nota sta cambiando/);
 const taskA=p.taskSync.index(a.path,a.text)[0],textA=a.text;
 assert.ok(taskA.id);
 assert.match(b.text,/B ⌚️1x30m! changed/);
 assert.equal(day.text,edited);assert.equal(p.daily.bindings[key].source,source);
 assert.deepEqual(Array.from(p.state.history.filter(r=>r.registerDay===date),r=>r.sessionId),ids);
 armed=true;
 await assert.rejects(p.daily.syncFile(day.path,{candidateGrammar:true}),/sessione TEMPVS è in corso|sessioni sono cambiate/);
 assert.equal(armed,false);
 const taskB=p.taskSync.index(b.path,b.text)[1],textB=b.text;
 assert.ok(taskB.id);assert.equal(p.taskSync.index(a.path,a.text)[0].id,taskA.id);assert.match(b.text,/changed/);
 assert.equal(day.text,edited);assert.equal(p.daily.bindings[key].source,source);
 const live=p.state.sessions.find(s=>s.id===first.id);
 assert.equal(live.actualSeconds,420);assert.equal(live.paused,true);
 assert.deepEqual(Array.from(p.state.history.filter(r=>r.registerDay===date),r=>r.sessionId),ids);
 Object.assign(live,{actualSeconds:0,paused:false});
 await p.daily.syncFile(day.path,{candidateGrammar:true});
 const rows=p.state.history.filter(r=>r.registerDay===date);
 assert.deepEqual(Array.from(rows,r=>r.sessionId),ids);
 assert.deepEqual(Array.from(rows,r=>Array.from(r.members,m=>[m.path,m.seconds])),[
  [['HeadingA.md#^'+taskA.id,1800]],[['HeadingA.md#^'+taskB.id,1800]]]);
 assert.equal(a.text,textB);assert.equal(b.text,textB);
 assert.ok(rows.every(r=>r.planned&&!r.completed));
 assert.ok(!p.state.syncDeleted.sessions.includes(first.id));assert.ok(!p.state.syncDeleted.history.includes(first.id));
 await p.onunload();
});

historical('candidate immediate start consumes the remaining slot after real completion and retains exact time and task',async()=>{
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass();
 const date='2099-12-20',realDate=Date;let now=+new Date(date+'T14:00:00');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};
 await p.onload();
 const vault=p.app.vault,day=await vault.create(date+'.md','~~~TEMPVS\n@Studio = 2h\n~~~');
 await p.daily.syncFile(day.path);
 const note=await vault.create('StartResidual.md','- [ ] Lettura ⌚️40m @Studio ^residual');
 p.taskSync.candidateTaskGrammar=true;
 const [task]=p.taskSync.index(note.path,note.text);
 await p.taskSync.scheduleManual(task,date,'Studio','15:00',1);
 const first=p.state.sessions.find(s=>s.date===date&&s.start==='15:00'),id=first.id;
 now=+new Date(date+'T18:00:12.345');
 Object.assign(first,{finished:true,actualSeconds:1500,actualSource:'timer'});
 await p.daily.completeSessions(new Map([[id,1800]]));
 const completed=p.state.history.find(r=>r.sessionId===id);
 assert.equal(completed.completed,true);assert.equal(completed.completedSeconds,1800);
 assert.equal(p.taskSync.stats(task).seconds,1800);
 await p.taskSync.startManual(task,'Studio');
 const second=p.state.sessions.find(s=>s.date===date&&s.start==='18:00');
 assert.ok(second);
 assert.equal(second.end,'18:10');
 assert.equal(+new Date(second.timerStartedAt),now);
 assert.equal(+new Date(second.timerEndsAt),now+600000);
 const record=p.state.history.find(r=>r.sessionId===second.id);
 assert.equal(record.minutes,10);
 assert.equal(record.linkedNotes[0].path,'StartResidual.md#^residual');
 assert.ok(record.planned&&!record.completed);
 assert.equal(p.state.sessions.find(s=>s.id===id).actualSeconds,1500);
 assert.equal(p.taskSync.stats(task).scheduled,1);
 assert.match(day.text,/tempvs-start:12345/);
 assert.match(note.text,/^- \[ \]/);
 const before=day.text,archive=JSON.stringify(p.state);
 await assert.rejects(p.taskSync.startManual(task,'Studio'),/superiore a quelle residue/);
 assert.equal(day.text,before);assert.equal(JSON.stringify(p.state),archive);
 await p.onunload();
});

historical('Q08 candidate partial recorded credit produces an exact residual without changing historical credit',async()=>{
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass();
 const date='2099-12-21',realDate=Date;let now=+new Date(date+'T14:00:00');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};
 await p.onload();
 const vault=p.app.vault,day=await vault.create(date+'.md','~~~TEMPVS\n@Studio = 2h\n~~~');
 await p.daily.syncFile(day.path);
 const note=await vault.create('PartialResidual.md','- [ ] Lettura ⌚️40m @Studio ^partial');
 p.taskSync.candidateTaskGrammar=true;
 const [task]=p.taskSync.index(note.path,note.text);
 await p.taskSync.scheduleManual(task,date,'Studio','15:00',1);
 const first=p.state.sessions.find(s=>s.date===date&&s.start==='15:00'),id=first.id;
 now=+new Date(date+'T15:12:34.567');
 Object.assign(first,{finished:true,actualSeconds:600,actualSource:'timer'});
 await p.daily.completeSessions(new Map([[id,750]]));
 const completed=p.state.history.find(r=>r.sessionId===id);
 assert.equal(completed.completed,true);assert.equal(completed.completedSeconds,750);
 assert.equal(p.taskSync.stats(task).seconds,750);
 assert.equal(p.state.sessions.find(s=>s.id===id).actualSeconds,600);
 assert.match(day.text,/done=750s/);
 const oldCredit=JSON.stringify(completed),taskText=note.text;
 // Use a non-overlapping start; never move or recalculate the historical row.
 now=+new Date(date+'T18:00:12.345');
 await p.taskSync.startManual(task,'Studio');
 const second=p.state.history.find(r=>r.registerDay===date&&r.sessionId!==id);
 assert.ok(second);assert.equal(second.minutes*60,1650);
 const timer=p.state.sessions.find(s=>s.id===second.sessionId);
 assert.equal(+new Date(timer.timerStartedAt),now);
 assert.equal(+new Date(timer.timerEndsAt),now+1650000);
 assert.equal(JSON.stringify(p.state.history.find(r=>r.sessionId===id)),oldCredit);
 assert.equal(p.state.sessions.find(s=>s.id===id).actualSeconds,600);
 assert.equal(p.taskSync.stats(task).seconds,750);
 assert.equal(p.taskSync.stats(task).scheduled,1);
 assert.match(day.text,/1650s/);assert.match(day.text,/tempvs-start:12345/);
 const written=day.text,archive=JSON.stringify(p.state);
 await assert.rejects(p.taskSync.scheduleManual(task,date,'Studio','20:00',1),/superiore a quelle residue/);
 assert.equal(day.text,written);assert.equal(JSON.stringify(p.state),archive);
 await p.daily.syncFile(day.path,{force:true});
 assert.equal(day.text,written);assert.equal(p.state.history.find(r=>r.sessionId===second.sessionId).minutes*60,1650);
 assert.equal(p.state.sessions.find(s=>s.id===id).actualSeconds,600);
 assert.match(taskText,/^- \[ \]/);assert.match(note.text,/^- \[ \]/);
 await p.onunload();
});


historical('Q07 abbreviated noBreak survives scheduling and precise immediate start in the actual bundle',async()=>{
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass();
 const date='2099-12-22',realDate=Date;let now=+new Date(date+'T14:00:12.345');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};
 await p.onload();
 const vault=p.app.vault,day=await vault.create(date+'.md','~~~TEMPVS\n@Studio = 3h\n~~~');
 await p.daily.syncFile(day.path);
 const note=await vault.create('NoBreakCandidate.md','- [ ] Lettura ⌚️40m! @Studio ^nb\n- [ ] Ripasso ⌚️40m! @Studio ^start');
 p.taskSync.candidateTaskGrammar=true;
 const [task,immediate]=p.taskSync.index(note.path,note.text);
 assert.deepEqual(Array.from(task.slotMinutes),[30,10]);
 await p.taskSync.scheduleManual(task,date,'Studio','15:00',2);
 const rows=()=>p.state.history.filter(r=>r.registerDay===date);
 const scheduled=rows().filter(r=>r.members?.some(m=>m.path==='NoBreakCandidate.md#^nb'));
 assert.deepEqual(Array.from(scheduled,r=>[r.start,r.minutes]),[['15:00',30],['15:30',10]]);
 assert.ok(scheduled.every(r=>r.members[0].noBreak&&p.state.sessions.find(s=>s.id===r.sessionId).breakEnabled===false));
 assert.ok(scheduled.every(r=>r.planned&&!r.completed));
 await p.taskSync.startManual(immediate,'Studio');
 const live=rows().find(r=>r.members?.some(m=>m.path==='NoBreakCandidate.md#^start'));
 assert.ok(live);assert.equal(live.minutes,30);
 const timer=p.state.sessions.find(s=>s.id===live.sessionId);
 assert.equal(timer.breakEnabled,false);assert.equal(+new Date(timer.timerStartedAt),now);
 assert.equal(+new Date(timer.timerEndsAt),now+1800000);
 assert.equal(p.taskSync.stats(immediate).seconds,0);
 const ids=Array.from(rows(),r=>r.sessionId),written=day.text;
 await p.daily.syncFile(day.path,{force:true});
 assert.equal(day.text,written);assert.deepEqual(Array.from(rows(),r=>r.sessionId),ids);
 assert.ok(rows().every(r=>p.state.sessions.find(s=>s.id===r.sessionId).breakEnabled===false));
 assert.match(note.text,/^- \[ \] Lettura/m);assert.match(note.text,/^- \[ \] Ripasso/m);
 await p.onunload();
});

historical('Q06 ordinary daily sync skips only the historical import heading and keeps credit and ordinary associations',async()=>{
 const {PluginClass,notices}=mockPlugin(false),p=new PluginClass();await p.onload();
 const date='2099-12-23',vault=p.app.vault;
 const routine=await vault.create('OrdinaryQ06.md','# Mattina\n- [ ] A ⌚️1x20m ^a');
 const historic='+09:00 1h [[HistoricalQ06#Mattina|Storico]] <!-- tempvs-allocation:group-q06 -->';
 const credit='+12:00 30m done=750s [[CreditQ06]] <!-- tempvs-allocation:slot-q06-credit -->';
 const day=await vault.create(date+'.md','~~~TEMPVS\n@Studio = 2h\n'+historic+'\n+11:00 30m [[OrdinaryQ06#Mattina]]\n'+credit+'\n~~~');
 await p.daily.syncFile(day.path,{force:true});
 const rows=()=>p.state.history.filter(r=>r.registerDay===date);
 assert.equal(rows().length,3);assert.equal(rows().reduce((n,r)=>n+r.minutes*60,0),7200);
 assert.ok(day.text.includes(historic));assert.ok(day.text.includes(credit));
 assert.equal(rows().find(r=>r.start==='11:00').members,undefined);
 assert.equal(rows().find(r=>r.start==='11:00').linkedNotes[0].path,'OrdinaryQ06#Mattina');
 assert.equal(rows().find(r=>r.sessionId==='q06-credit').completedSeconds,750);
 assert.ok(notices.some(n=>/marker di assegnazione storico/.test(n)));
 const written=day.text,ids=Array.from(rows(),r=>r.sessionId);
 await p.daily.syncFile(day.path,{force:true});
 assert.equal(day.text,written);assert.deepEqual(Array.from(rows(),r=>r.sessionId),ids);
 assert.match(routine.text,/^- \[ \] A/m);
 await p.onunload();
});


test('production entry point excludes individual task planning',async()=>{
 const {build}=await import('esbuild');
 const result=await build({entryPoints:['obsidian/main.js'],bundle:true,platform:'browser',format:'cjs',target:'es2020',external:['obsidian','electron','@codemirror/*','@lezer/*'],write:false,metafile:true,logLevel:'silent'});
 const inputs=Object.keys(result.metafile.inputs);
 assert.ok(!result.outputFiles[0].text.includes('obsidian-tasks-plugin'));
 assert.ok(!inputs.includes('obsidian/task-ui.js'));
});

historical('Q10 historical non-register rejects precise task start without identifying the task',async()=>{
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass();
 const date='2099-12-24',realDate=Date,now=+new Date(date+'T14:00:12.345');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};
 await p.onload();
 const vault=p.app.vault,source='Studio +16:00-17:00 -30m';
 const day=await vault.create(date+'.md','~~~TEMPVS\n'+source+'\n~~~');
 await p.daily.syncFile(day.path);
 const {isRegister}=await import('../obsidian/daily-register.js');
 assert.equal(isRegister(source,p.config.areas),false);
 const note=await vault.create('NonRegisterCandidate.md','- [ ] Lettura ⌚️40m @Studio');
 p.taskSync.candidateTaskGrammar=true;
 const [task]=p.taskSync.index(note.path,note.text);
 const before=day.text,archive=JSON.stringify(p.state),taskText=note.text;
 await assert.rejects(p.taskSync.startManual(task,'Studio'),/avvio preciso di una task richiede un blocco giornaliero per aree/);
 await assert.rejects(p.taskSync.scheduleManual(task,date,'Studio','15:00',1),/blocco giornaliero per aree/);
 assert.equal(day.text,before);assert.equal(note.text,taskText);assert.equal(JSON.stringify(p.state),archive);
 await p.onunload();
});


historical('Q08 exact manual residual can be scheduled in a legacy register without converting it',async()=>{
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass();
 const date='2099-12-25',next='2099-12-26',realDate=Date;let now=+new Date(date+'T14:00:00');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};
 await p.onload();
 const vault=p.app.vault,day=await vault.create(date+'.md','~~~TEMPVS\n@Studio = 2h\n~~~');
 const tomorrow=await vault.create(next+'.md','~~~TEMPVS\nStudio = 2h\n~~~');
 await p.daily.syncFile(day.path);await p.daily.syncFile(tomorrow.path);
 const note=await vault.create('LegacyResidual.md','- [ ] Lettura ⌚️40m @Studio ^partial');
 p.taskSync.candidateTaskGrammar=true;
 const [task]=p.taskSync.index(note.path,note.text);
 await p.taskSync.scheduleManual(task,date,'Studio','15:00',1);
 const first=p.state.sessions.find(s=>s.date===date&&s.start==='15:00'),id=first.id;
 now=+new Date(date+'T15:12:34.567');
 Object.assign(first,{finished:true,actualSeconds:600,actualSource:'timer'});
 await p.daily.completeSessions(new Map([[id,750]]));
 const history=day.text;
 await p.taskSync.scheduleManual(task,next,'Studio','18:00',1);
 const r=p.state.history.find(r=>r.registerDay===next);
 assert.equal(r.minutes*60,1650);assert.equal(r.members[0].seconds,1650);
 assert.equal(r.members[0].path,'LegacyResidual.md#^partial');
 assert.match(tomorrow.text,/Studio = 2h/);assert.match(tomorrow.text,/@1650s/);
 assert.equal(day.text,history);assert.equal(p.taskSync.stats(task).seconds,750);
 assert.equal(p.taskSync.stats(task).scheduled,1);
 const timer=p.state.sessions.find(s=>s.id===r.sessionId);
 now=+new Date(next+'T18:27:30');
 Object.assign(timer,{finished:true,actualSeconds:1300,actualSource:'timer'});
 await p.daily.completeSessions(new Map([[r.sessionId,1650]]));
 assert.equal(p.taskSync.stats(task).seconds,2400);
 assert.equal(p.state.sessions.find(s=>s.id===id).actualSeconds,600);
 assert.equal(p.state.sessions.find(s=>s.id===r.sessionId).actualSeconds,1300);
 assert.match(note.text,/^- \[ \]/);
 assert.match(tomorrow.text,/done/);assert.equal(day.text,history);
 await p.onunload();
});

historical('Q08 one-second residual starts in a previously empty daily without rounding',async()=>{
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass();
 const date='2099-12-27',next='2099-12-28',realDate=Date;let now=+new Date(date+'T14:00:00');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};
 await p.onload();
 const vault=p.app.vault,day=await vault.create(date+'.md','~~~TEMPVS\n@Studio = 2h\n~~~');
 await p.daily.syncFile(day.path);
 const note=await vault.create('OneSecondResidual.md','- [ ] Lettura ⌚️40m @Studio ^one-second');
 p.taskSync.candidateTaskGrammar=true;
 const [task]=p.taskSync.index(note.path,note.text);
 await p.taskSync.scheduleManual(task,date,'Studio','15:00',2);
 const first=p.state.sessions.find(s=>s.date===date&&s.start==='15:00'),second=p.state.sessions.find(s=>s.date===date&&s.start==='15:30');
 const ids=[first.id,second.id];
 now=+new Date(date+'T16:00:00');
 Object.assign(first,{finished:true,actualSeconds:1500,actualSource:'timer'});
 Object.assign(second,{finished:true,actualSeconds:499,actualSource:'timer'});
 await p.daily.completeSessions(new Map([[ids[0],1800],[ids[1],599]]));
 const history=day.text;
 assert.equal(Math.round(p.taskSync.stats(task).seconds),2399);
 const tomorrow=await vault.create(next+'.md','~~~TEMPVS\n~~~');
 now=+new Date(next+'T18:00:12.345');
 await p.taskSync.startManual(task,'Studio');
 const row=p.state.history.find(r=>r.registerDay===next);
 assert.ok(row);
 assert.equal(Math.round(row.minutes*60),1);
 const timer=p.state.sessions.find(s=>s.id===row.sessionId);
 assert.equal(+new Date(timer.timerStartedAt),now);
 assert.equal(+new Date(timer.timerEndsAt)-now,1000);
 assert.equal(p.active()?.id,timer.id);
 assert.equal((row.members||row.linkedNotes)[0].path,'OneSecondResidual.md#^one-second');
 assert.equal(Math.round(p.taskSync.stats(task).seconds),2399);
 assert.equal(day.text,history);assert.match(note.text,/^- \[ \]/);
 assert.match(tomorrow.text,/@1s/);
 const {getPhase}=await import('../core/tempo-core.js');
 const phase=getPhase(timer,new realDate(now));
 assert.equal(phase.kind,'work');assert.equal(phase.remaining,1);
 assert.equal(+phase.end-now,1000);
 now+=1000;
 Object.assign(timer,{finished:true,actualSeconds:1,actualSource:'timer'});
 await p.daily.completeSessions(new Map([[timer.id,1]]));
 assert.equal(Math.round(p.taskSync.stats(task).seconds),2400);
 assert.equal(p.state.sessions.find(s=>s.id===timer.id).actualSeconds,1);
 assert.equal(day.text,history);assert.match(note.text,/^- \[ \]/);
 assert.match(tomorrow.text,/done/);
 await p.onunload();
});

historical('Q10 historical template rejects before creating daily or identifying task',async()=>{
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass();
 const date='2099-12-29',realDate=Date,now=+new Date(date+'T14:00:12.345');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};
 await p.onload();
 const vault=p.app.vault;
 const template=await vault.create('HistoricalTemplate.md','~~~TEMPVS\nStudio +16:00-17:00 -30m\n~~~');
 p.app.internalPlugins={getPluginById:()=>({instance:{options:{template:template.path}}})};
 const note=await vault.create('NoIdTemplate.md','- [ ] Lettura ⌚️40m @Studio');
 p.taskSync.candidateTaskGrammar=true;
 const [task]=p.taskSync.index(note.path,note.text),before=note.text,archive=JSON.stringify(p.state);
 await assert.rejects(p.taskSync.startManual(task,'Studio'),/blocco giornaliero per aree/);
 assert.equal(note.text,before);assert.equal(vault.getAbstractFileByPath(date+'.md'),undefined);
 assert.equal(JSON.stringify(p.state),archive);
 await p.onunload();
});

test('Q09 exact canonical residual can move and replan without changing duration or ID',async()=>{
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass();
 const date='2099-12-30',realDate=Date,now=+new Date(date+'T14:00:00');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};
 await p.onload();
 const vault=p.app.vault,day=await vault.create(date+'.md','~~~TEMPVS\n@Studio = 2h\n+16:00 1650s (1650s) [[A|A]] <!-- tempvs-start:12345 --> <!-- tempvs-allocation:slot-exact-move -->\n~~~');
 await p.daily.syncFile(day.path);
 const initial=p.state.history.find(r=>r.sessionId==='exact-move'),id=initial.sessionId,block=initial.registerBlock;
 const target=+new realDate(date+'T17:00:23.456');
 await p.daily.moveTimes(new Map([[id,target]]));
 const moved=p.state.sessions.find(s=>s.id===id);
 assert.equal(+new realDate(moved.timerStartedAt),target);
 assert.equal(+new realDate(moved.timerEndsAt)-target,1650000);
 const {replanSession}=await import('../obsidian/session-edit.js');
 const next=+new realDate(date+'T18:00:45.678');
 await replanSession(p.daily,block,p.daily.bindings[block].source,id,{start:next});
 const replanned=p.state.sessions.find(s=>s.id===id),row=p.state.history.find(r=>r.sessionId===id);
 assert.equal(+new realDate(replanned.timerStartedAt),next);
 assert.equal(+new realDate(replanned.timerEndsAt)-next,1650000);
 assert.equal(Math.round(row.minutes*60),1650);
 assert.equal(row.linkedNotes[0].path,'A');
 assert.equal(p.state.history.filter(r=>r.registerBlock===block).length,1);
 assert.match(day.text,/1650s/);assert.match(day.text,/tempvs-start:45678/);
 const saved=day.text,archive=JSON.stringify(p.state);
 await assert.rejects(replanSession(p.daily,block,p.daily.bindings[block].source,id,{start:next,minutes:1.234}),/durata esatta/);
 assert.equal(day.text,saved);assert.equal(JSON.stringify(p.state),archive);
 await p.onunload();
});

test('Q09 split preserves exact whole seconds and original ID',async()=>{
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass();
 const date='2099-12-31',realDate=Date,now=+new Date(date+'T14:00:00');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};
 await p.onload();
 const vault=p.app.vault,day=await vault.create(date+'.md','~~~TEMPVS\n@Studio = 2h\n+16:00 1650s (1650s) [[A|A]] <!-- tempvs-start:12345 --> <!-- tempvs-allocation:slot-exact-split -->\n~~~');
 await p.daily.syncFile(day.path);
 const id='exact-split',original=p.state.sessions.find(s=>s.id===id),start=+new realDate(original.timerStartedAt),end=+new realDate(original.timerEndsAt),block=original.noteBlockId;
 await p.daily.splitSession(id,'16:10',p.daily.bindings[block].source);
 const rows=p.state.history.filter(r=>r.registerBlock===block);
 assert.equal(rows.length,2);
 assert.equal(Math.round(rows.reduce((sum,r)=>sum+r.minutes*60,0)),1650);
 const parts=p.state.sessions.filter(s=>s.noteBlockId===block).sort((a,b)=>+new realDate(a.timerStartedAt)-+new realDate(b.timerStartedAt));
 assert.equal(parts[0].id,id);
 assert.equal(+new realDate(parts[0].timerStartedAt),start);
 assert.equal(+new realDate(parts[0].timerEndsAt),+new realDate(parts[1].timerStartedAt));
 assert.equal(+new realDate(parts[1].timerEndsAt),end);
 assert.equal(rows.find(r=>r.sessionId===id).linkedNotes[0].path,'A');
 assert.ok(!p.state.syncDeleted.sessions.includes(id));
 assert.ok(!p.state.syncDeleted.history.includes(id));
 const written=day.text;
 await p.daily.syncFile(day.path);
 assert.equal(day.text,written);
 assert.equal(p.state.history.filter(r=>r.registerBlock===block).length,2);
 await p.onunload();
});

historical('explicit task starts associated with grammar flag disabled',async()=>{
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass();
 const date='2099-12-22',realDate=Date,now=+new Date(date+'T14:00:12.345');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};
 await p.onload();
 const vault=p.app.vault,day=await vault.create(date+'.md','~~~TEMPVS\n@Studio = 2h\n~~~');
 await p.daily.syncFile(day.path);
 const note=await vault.create('ExplicitStart.md','- [ ] Lettura ⌚️2x30m @Studio');
 const [task]=p.taskSync.index(note.path,note.text);
 assert.equal(p.taskSync.candidateTaskGrammar,false);
 await p.taskSync.startManual(task,'Studio');
 const row=p.state.history.find(r=>r.registerDay===date);
 assert.equal(row.minutes,30);
 assert.match(row.linkedNotes[0].path,/^ExplicitStart\.md#\^/);
 assert.equal(+new realDate(p.active().timerStartedAt),now);
 assert.match(note.text,/^- \[ \]/);
 await p.onunload();
});


legacyPilot('pilot opens an existing ordinary vault on desktop and mobile', async()=>{
 for(const mobile of [false,true]){
  const {PluginClass}=mockPlugin(mobile),p=new PluginClass();
  const vault=dailyVault(p,'@Studio = 2h\n+09:00 30m done=1500s\n+10:00 30m');
  p.app.vault.getName=()=> 'Production';
  p.loadData=async()=>({format:2,calendarSince:'2026-01-01',ui:{compact:true}});
  await p.onload();
  await p.daily.syncFile(vault.file.path);
  assert.equal(p.taskSync.candidateTaskGrammar,true);
  assert.equal(p.calendar.since,'2026-01-01');
  assert.equal(p.compact,true);
  assert.equal(p.state.history.length,2);
  assert.equal(p.state.history[0].completedSeconds,1500);
  assert.ok(vault.text().includes('done=1500s'));
  assert.ok(p.commands.some(c=>c.id==='open-tempvs'));
  await p.onunload();
 }
});
legacyPilot('pilot activates both readers through ordinary entry points', async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=dailyVault(p,'@Studio = 2h\n+09:00 1h [[Nota]]');
 p.app.vault.getName=()=> 'Production';await p.onload();
 assert.equal(p.taskSync.candidateTaskGrammar,true);
 const plan=await p.daily.preview(vault.child());
 assert.equal(plan.candidateGrammar,true);assert.equal(plan.records.map(r=>r.minutes).join(','),'30,30');
 await p.daily.syncFile(vault.file.path);
 assert.equal(p.state.history.map(r=>r.minutes).join(','),'30,30');
 assert.equal(p.taskSync.index('Task.md','- [ ] Routine ⌚️40m! @Studio')[0].slotMinutes.join(','),'30,10');
 await p.onunload();
});

test('pilot opens beta.3 daily without shadow archive, removes only old markers, and replays retroactive edits and deletion',async()=>{
 for(const mobile of [false,true]){
  const {PluginClass}=mockPlugin(mobile),p=new PluginClass();
  const marker=' <!-- tempvs-group:1f1522a7-b46b-48b3-ab98-e4bd343092fb -->';
  const vault=dailyVault(p,'<!-- tempvs-block:old-r011 -->\n@Studio = 8h\n+08:00 2h (30m) [[A]]'+marker+'\n@Personale = 8h');
  vault.file.path='Daily/2000-01-02.md';vault.file.basename='2000-01-02';
  p.app.loadLocalStorage=k=>k==='tempo-pomodoro:r011-pilot-v1'?{checkpoint:'old beta.3 data not used'}:undefined;
  await p.onload();
  assert.ok(!p.commands.some(c=>c.id==='r011-activate'));
  await p.daily.syncFile(vault.file.path,{force:true});
  assert.equal(p.state.history.length,4);assert.ok(p.state.history.every(r=>r.completed));
  assert.equal(p.state.history.reduce((n,r)=>n+r.completedSeconds,0),7200);
  assert.ok(!vault.text().includes('tempvs-group:'));assert.ok(!vault.text().includes('tempvs-block:'));
  assert.ok(vault.text().endsWith('Altre note.\n'));
  const corrected=vault.text().replace('+08:00 2h (30m) [[A]]','+08:00 1h (30m) [[B]]');
  vault.edit(corrected);await p.daily.syncFile(vault.file.path,{force:true});
  assert.equal(vault.text(),corrected);assert.equal(p.state.history.length,2);
  assert.ok(p.state.history.every(r=>r.linkedNotes[0].path==='B'&&r.completed));
  assert.equal(p.state.history.reduce((n,r)=>n+r.completedSeconds,0),3600);
  const deleted=corrected.replace('+08:00 1h (30m) [[B]]\n','');vault.edit(deleted);
  await p.daily.syncFile(vault.file.path,{force:true});assert.equal(vault.text(),deleted);
  assert.equal(p.state.history.length,0);assert.equal(p.state.sessions.length,0);
  await p.onunload();
 }
});

test('R008 pilot: timer-only daily and edits coexist with canonical work, with no writes to the source',async()=>{
 for(const mobile of [false,true]){
  const {PluginClass}=mockPlugin(mobile),p=new PluginClass();
  const vault=dailyVault(p,'~20:00 16h Digiuno\n@Studio = 8h\n+20:00 1h (30m) [[A]]');
  vault.file.path='Daily/2000-01-02.md';vault.file.basename='2000-01-02';
  await p.onload();await p.daily.syncFile(vault.file.path,{force:true});
  assert.equal(p.state.history.length,2);assert.equal(p.state.history.reduce((n,r)=>n+r.completedSeconds,0),3600);
  assert.ok(vault.text().includes('~20:00 16h Digiuno'));
  const corrected=vault.text().replace('~20:00 16h Digiuno','~21:00 18h Digiuno');
  vault.edit(corrected);await p.daily.syncFile(vault.file.path,{force:true});assert.equal(vault.text(),corrected);
  assert.equal(p.state.history.reduce((n,r)=>n+r.completedSeconds,0),3600);
  const only=corrected.replace('@Studio = 8h\n+20:00 1h (30m) [[A]]\n','');
  vault.edit(only);await p.daily.syncFile(vault.file.path,{force:true});assert.equal(vault.text(),only);
  assert.equal(p.state.history.length,0);assert.equal(p.state.sessions.length,0);
  assert.ok(Object.values(p.dailyNotes).some(b=>b.source.includes('~21:00 18h Digiuno')));
  await p.onunload();
 }
});

// Actual bundled writer, not a pure preview: extend focus before the break and
// shift the next canonical slot while preserving live observations.
test('elastic task timer commits an extension and cascade in the actual daily writer',async()=>{
 const {p,vault,live}=await sequenceSplitFixture('09:49:58','\n+10:00 30m (30m)');
 const s=p.state.sessions.find(s=>s.id===live.id),next=p.state.sessions.find(s=>s.start==='10:00');
 assert.ok(next);assert.equal(p.taskClock(s,{kind:'work',remaining:2}),'08:20');
 const snapshot=JSON.parse(JSON.stringify(s.sequenceState));
 p.maybeExtend(s,+new Date('2099-11-06T09:49:58'));assert.ok(p.elasticWrite);
 await p.elasticWrite;
 const extended=p.state.sessions.find(s=>s.id===live.id),shifted=p.state.sessions.find(s=>s.id===next.id);
 assert.equal(extended.end,'10:01');assert.equal(shifted.start,'10:01');assert.equal(shifted.end,'10:31');
 assert.equal(extended.actualSeconds,700);assert.deepEqual(JSON.parse(JSON.stringify(extended.sequenceState)),snapshot);
 assert.match(vault.text(),/\+09:00 1h1m/);assert.match(vault.text(),/\+10:01 30m/);
 await p.onunload();
});

legacyPilot('UI-I007 automatic routine acquires latest occurrences at start and retains snapshot', async()=>{
 const {PluginClass,context,notices}=mockPlugin(false),p=new PluginClass();
 const realDate=Date;let time=+new Date('2099-12-27T08:55:00');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}};
 await p.onload();
 const vault=p.app.vault;
 const note=await vault.create('RoutineStart.md','- [ ] A ⌚️5m! ^a\n- [ ] B ⌚️10m! ^b');
 p.app.metadataCache={getFileCache:()=>({headings:[],listItems:[]}),getFirstLinkpathDest:raw=>vault.getAbstractFileByPath(raw.replace(/\.md$/,'')+'.md')};
 p.app.plugins={plugins:{'obsidian-tasks-plugin':{apiV1:{queryTasks(query){
  const entries=note.text.split('\n').flatMap((line,index)=>/^- \[ \]/.test(line)?[{path:note.path,lineNumber:index,originalMarkdown:line,status:{type:'TODO'},id:'',dependsOn:[]}]:[]);
  return query.endsWith('sort by priority')||query.endsWith('not done')?entries:[];
 }}}}};
 const day=await vault.create('2099-12-27.md','~~~TEMPVS\n@Personale = 1h\n+09:00 15m [[RoutineStart]]\n~~~');
 await p.daily.syncFile(day.path);
 let row=p.state.history.find(r=>r.registerDay==='2099-12-27');
 assert.equal(row.members,undefined);assert.doesNotMatch(day.text,/tempvs-tasks:/);
 note.text=note.text.replace('5m!','6m!');p.taskSync.index(note.path,note.text);
 time=+new Date('2099-12-27T09:00:00');p.record();
 assert.ok(p.routineWrite);assert.equal(await p.routineWrite,true,notices.join(' | '));
 row=p.state.history.find(r=>r.registerDay==='2099-12-27');
 assert.deepEqual(Array.from(row.members,m=>[m.path,m.seconds]),[['RoutineStart.md#^a',360],['RoutineStart.md#^b',600]]);
 assert.equal(row.minutes,15);assert.equal(row.continuous,true);assert.equal(p.state.sessions.find(s=>s.id===row.sessionId).breakEnabled,false);
 assert.match(day.text,/tempvs-tasks: seq pause=off/);
 note.text+='\n- [ ] New ⌚️5m! ^new';p.taskSync.index(note.path,note.text);
 await p.daily.syncFile(day.path,{force:true});
 assert.equal(p.state.history.find(r=>r.sessionId===row.sessionId).members.length,2);
 await p.onunload();
});

test('UI-I007 protected break resource picker assigns future resource without modifying task source', async()=>{
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass();
 const realDate=Date;let time=+new Date('2099-12-28T08:55:00');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}};
 await p.onload();
 const vault=p.app.vault,note=await vault.create('BreakResource.md','# Lettura\n- [ ] A ⌚️5m');
 p.app.metadataCache={getFileCache:()=>({frontmatter:{title:'Lettura'},headings:[{heading:'Lettura'}]}),getFirstLinkpathDest:raw=>vault.getAbstractFileByPath(raw.replace(/\.md$/,'')+'.md')};
 const day=await vault.create('2099-12-28.md','~~~TEMPVS\n@Studio = 1h\n+09:00 30m\n+09:30 30m\n~~~');
 await p.daily.syncFile(day.path);
 time=+new Date('2099-12-28T09:26:00');
 const active=p.active(),phase={kind:'break',end:new realDate('2099-12-28T09:30:00')};
 const target=p.breakResourceOptions(active,phase).find(o=>o.row.start==='09:30');
 assert.ok(target);
 const before=note.text;
 await p.confirmBreakResource(active,phase,target,{path:note.path,heading:'Lettura'});
 assert.equal(note.text,before);
 const row=p.state.history.find(r=>r.sessionId===target.key);
 assert.equal(row.linkedNotes[0].path,'BreakResource.md#Lettura');
 assert.equal(row.members.length,0);
 assert.equal(row.minutes,30);
 assert.match(day.text,/BreakResource.md#Lettura/);
 await assert.rejects(p.confirmBreakResource(active,phase,target,{path:note.path,heading:'Lettura'},()=>false),/pausa/);
 await p.onunload();
});

legacyPilot('ordinary resource edits refresh the Timer after reindexing',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();
 await p.onload();
 const file=await p.app.vault.create('Prova.md','- [ ] Leggere ⌚️1x30m');
 await p.daily.syncFile(file.path);
 let refreshed=false;
 p.refresh=full=>{if(full&&p.taskSync.files.get(file.path)?.[0]?.done)refreshed=true;};
 file.text='- [x] Leggere ⌚️1x30m';
 await p.daily.syncFile(file.path);
 assert.equal(p.taskSync.files.get(file.path)[0].done,true);
 assert.equal(refreshed,true);
 await p.onunload();
});

legacyPilot('heading timer runtime resumes a suspended overrun past the original end and writes one measured daily record',
 async()=>{
 const {PluginClass,context,notices}=mockPlugin(false);
 const start=+new Date('2099-12-29T09:00:00');
 let now=start-10000;
 context.Date=class extends Date {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};
 let plugin=new PluginClass();
 const vault=plugin.app.vault;
 const content='# Capitolo\n- [ ] Lettura ⌚️1m ^let\n- [ ] Sintesi ⌚️1m ^sin';
 const note=await vault.create('Storia.md',content);
 const daily=await vault.create('2099-12-29.md','~~~TEMPVS\n@Studio = 1h\n+09:00 2m! (2m) [[Storia#Capitolo]]\n+09:02 5m\n~~~');
 const cache={getFileCache:()=>({headings:[{heading:'Capitolo',level:1,position:{start:{line:0}}}],listItems:[]}),
  getFirstLinkpathDest:raw=>vault.getAbstractFileByPath(raw.replace(/\.md$/,'')+'.md')};
 async function load(){
  plugin.app.metadataCache=cache;
  await plugin.onload();await plugin.daily.initialize();
 }
 await load();
 try{
  now=start;plugin.record();await plugin.headingWrite;
  assert.equal(plugin.active()?.headingTimer?.current.path,'Storia.md#^let',notices.join(' | '));
  for(let second=1;second<=60;second++){now+=1000;plugin.record(false);}
  assert.equal(plugin.headingTimerView(plugin.active()).awaiting,true);
  await plugin.headingTimerAction('continue','Storia.md#^let');
  now+=7000;plugin.record(false);
  await plugin.togglePause();
  await plugin.onunload();
  now+=75000;
  plugin=new PluginClass();await load();
  const restored=plugin.active();
  assert.ok(restored?.paused);
  assert.equal(restored.headingTimer.current.path,'Storia.md#^let');
  await plugin.togglePause();
  assert.equal(plugin.active().actualSeconds,67);
  await plugin.headingTimerAction('next','Storia.md#^let');
  assert.equal(plugin.active().headingTimer.current.path,'Storia.md#^sin');
  assert.equal(plugin.active().headingTimer.current.seconds,60);
  now+=9000;plugin.record(false);
  await plugin.finish();
  assert.match(daily.text,/done=76s/);
  assert.match(daily.text,/\+09:02 5m/);
  assert.equal(note.text,content);
  const completed=plugin.state.history.filter(r=>r.actualWorkSeconds!==undefined);
  assert.equal(completed.length,1);
  assert.equal(completed[0].actualWorkSeconds,76);
  assert.equal(completed[0].cycleAttributions[0].headingTiming.suspendedMs,75000);

  // Heading observations credit the resource, not individual tasks.
  const tasks=plugin.taskSync.index(note.path,note.text);
  assert.equal(tasks.length,2);
  for(const task of tasks){
   assert.equal(plugin.taskSync.stats(task).seconds,0);
   assert.equal(plugin.taskSync.stats(task).scheduled,0);
  }
  assert.equal(plugin.taskSync.totals(note.path,'Studio','2099-12-29'),76);
  assert.equal(note.text,content);
 }finally{await plugin.onunload();}
});

legacyPilot('heading routine retains individual credits after suspension, completion and reload',
 async()=>{
 const {PluginClass,context,notices}=mockPlugin(false);
 const start=+new Date('2099-12-29T09:00:00');
 let now=start-10000;
 context.Date=class extends Date {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};
 let plugin=new PluginClass();
 const vault=plugin.app.vault;
 const content='# Capitolo\n- [ ] Lettura ⌚️1m! ^let\n- [ ] Sintesi ⌚️1m! ^sin';
 const note=await vault.create('Storia.md',content);
 const daily=await vault.create('2099-12-29.md','~~~TEMPVS\n@Studio = 1h\n+09:00 2m! (2m) [[Storia#Capitolo]]\n+09:02 5m\n~~~');
 const cache={getFileCache:()=>({headings:[{heading:'Capitolo',level:1,position:{start:{line:0}}}],listItems:[]}),
  getFirstLinkpathDest:raw=>vault.getAbstractFileByPath(raw.replace(/\.md$/,'')+'.md')};
 async function load(){
  plugin.app.metadataCache=cache;
  await plugin.onload();await plugin.daily.initialize();
 }
 await load();
 try{
  now=start;plugin.record();await plugin.headingWrite;
  assert.equal(plugin.active()?.headingTimer?.current.path,'Storia.md#^let',notices.join(' | '));
  for(let second=1;second<=60;second++){now+=1000;plugin.record(false);}
  assert.equal(plugin.headingTimerView(plugin.active()).awaiting,true);
  await plugin.headingTimerAction('continue','Storia.md#^let');
  now+=7000;plugin.record(false);
  await plugin.togglePause();
  await plugin.onunload();
  now+=75000;
  plugin=new PluginClass();await load();
  const restored=plugin.active();
  assert.ok(restored?.paused);
  assert.equal(restored.headingTimer.current.mode,'routine');
  assert.equal(restored.headingTimer.current.path,'Storia.md#^let');
  await plugin.togglePause();
  assert.equal(plugin.active().actualSeconds,67);
  await plugin.headingTimerAction('next','Storia.md#^let');
  assert.equal(plugin.active().headingTimer.current.path,'Storia.md#^sin');
  assert.equal(plugin.active().headingTimer.current.seconds,60);
  now+=9000;plugin.record(false);
  await plugin.finish();
  assert.match(daily.text,/done=76s/);
  assert.match(daily.text,/\+09:02 5m/);
  assert.equal(note.text,content);
  const completed=plugin.state.history.filter(r=>r.actualWorkSeconds!==undefined);
  assert.equal(completed.length,1);
  assert.equal(completed[0].actualWorkSeconds,76);
  assert.equal(completed[0].cycleAttributions[0].headingTiming.suspendedMs,75000);

  // Routine observations retain individual credits.
  const tasks=plugin.taskSync.index(note.path,note.text);
  assert.equal(tasks.length,2);
  assert.deepEqual(
   Array.from(tasks,t=>Math.round(plugin.taskSync.stats(t).seconds)),
   [67,9]
  );
  for(const task of tasks)
   assert.equal(plugin.taskSync.stats(task).scheduled,0);
  assert.ok(completed[0].cycleAttributions[0].headingTiming.segments
   .every(s=>s.mode==='routine'));
  assert.equal(plugin.taskSync.totals(note.path,'Studio','2099-12-29'),76);
  assert.equal(note.text,content);

  const saved=daily.text;
  await plugin.onunload();
  plugin=new PluginClass();
  await load();

  const reloaded=plugin.taskSync.index(note.path,note.text);
  assert.deepEqual(
   Array.from(reloaded,t=>Math.round(plugin.taskSync.stats(t).seconds)),
   [67,9]
  );
  assert.equal(plugin.taskSync.totals(note.path,'Studio','2099-12-29'),76);
  assert.equal(daily.text,saved);
  assert.equal(note.text,content);
 }finally{await plugin.onunload();}
});

test('resource sequence runtime preserves measured time through transitions and restart',async()=>{
 const {PluginClass,context,getSaved}=mockPlugin(false),p=new PluginClass(),vault=p.app.vault;
 const realDate=Date;let time=+new Date('2098-01-03T08:59:59');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}};
 const day=await vault.create('2098-01-03.md','~~~TEMPVS\n@Studio = 1h\n+09:00 1h (1h)\n~~~');
 await p.onload();await p.daily.initialize();
 const row=p.state.history[0],id=row.sessionId,block=row.registerBlock;
 await p.daily.editResourceSequence(block,id,{note:{path:'A.md',label:'A'}});
 time+=3000;p.record();
 await p.daily.editResourceSequence(block,id,{complete:true});
 assert.match(day.text,/\[\[A.md\|A\]\] rdone=2s/);
 const savedBudget=p.active().resourceClock.remainingMs;
 time+=3000;p.record();
 assert.equal(p.active().resourceClock.remainingMs,savedBudget);
 await p.daily.editResourceSequence(block,id,{note:{path:'B.md',label:'B'}});
 time+=2000;p.record();await p.persist();
 assert.equal(p.active().actualSeconds,4,JSON.stringify(p.active()));
 assert.equal(Object.values(getSaved().timerFlags)[0].actualSeconds,4);
 await p.onunload();
 const next=new PluginClass();await next.onload();await next.daily.initialize();
 assert.equal(next.active().id,id);
 assert.equal(next.active().actualSeconds,4);
 await next.daily.editResourceSequence(block,id,{complete:true});
 await next.finish();
 assert.match(day.text,/rdone=2s \[\[B.md\|B\]\] rdone=2s done=4s/);
 assert.equal(next.state.history[0].completedSeconds,4);
 await next.onunload();
});

test('resource task cursor starts, pauses, resumes and moves to the next task from the bundle',async()=>{
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass(),vault=p.app.vault;
 const realDate=Date;let time=+new Date('2098-01-03T08:59:59');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}};
 const day=await vault.create('2098-01-03.md','~~~TEMPVS\n@Studio = 1h\n+09:00 1h (1h)\n~~~');
 await p.onload();await p.daily.initialize();
 const row=p.state.history[0];
 await p.daily.editResourceSequence(row.registerBlock,row.sessionId,{note:{path:'R.md',label:'Routine'}});
 const tasks=['prima','seconda'].map((id,index)=>({id,index,path:'R.md',title:id,availability:'ready',done:false}));
 // Inject a legacy cursor to verify that existing measured time can still
 // be read without indexing a real vault or loading the removed provider.
 p.taskSync={files:new Map(),index:()=>[],resourceTasks:()=>({mode:'routine',units:tasks.map(task=>({task,seconds:3})),issues:[]})};
 p.taskSync.resolve=note=>({path:'R.md',id:note.path.split('#^')[1]});
 p.taskSync.files.set('R.md',tasks);
 p.taskSync.completeResource=async task=>{task.done=true;};
 time+=3000;p.record();
 assert.equal(p.active().resourceClock.task.path,'R.md#^prima');
 await p.togglePause();
 time+=5000;p.record();
 assert.equal(p.active().resourceClock.task.elapsedMs,2000);
 await p.togglePause();
 time+=1000;p.record();
 assert.equal(p.active().resourceClock.task.elapsedMs,3000);
 await p.resourceTaskAction('complete','R.md#^prima');
 time+=2000;p.record();
 assert.equal(p.active().resourceClock.task.path,'R.md#^seconda');
 assert.equal(p.active().resourceClock.cadenceMs,0);
 await p.finish();
 assert.match(day.text,/rdone=5s/);
 const observations=Array.from(p.state.history[0].resourceSequence.observations);
 assert.equal(observations.filter(o=>o.task==='R.md#^prima').reduce((n,o)=>n+o.ms,0),3000);
 assert.equal(observations.filter(o=>o.task==='R.md#^seconda').reduce((n,o)=>n+o.ms,0),2000);
 assert.equal(tasks[0].done,true);
 await p.onunload();
});

for(const cut of ['before-journal','journal','daily','archive','clear','completion-daily','conflict'])test('resource journal recovers runtime interruption after '+cut,async()=>{
 const {PluginClass,context,getSaved}=mockPlugin(false),p=new PluginClass(),vault=p.app.vault;
 const realDate=Date;let time=+new Date('2098-01-03T08:59:59');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}};
 const day=await vault.create('2098-01-03.md','~~~TEMPVS\n@Studio = 1h\n+09:00 1h (1h)\n~~~');
 await p.onload();await p.daily.initialize();
 const {registerBlock,sessionId}=p.state.history[0];
 await p.daily.editResourceSequence(registerBlock,sessionId,{note:{path:'R.md',label:'R'}});
 const task={id:'recupero',path:'R.md',index:0,title:'Recupero',availability:'ready',done:false};
 // Recovery uses a historical resource fixture, isolated from production
 // indexing. Install only the model that the simulated interruption needs.
 p.taskSync={index:()=>[],resourceTasks:()=>({mode:'routine',units:[{task,seconds:60}],issues:[]})};
 time+=3000;p.record();await p.persist();
 if(['daily','completion-daily','conflict'].includes(cut)){
  const write=p.daily.writeSource.bind(p.daily);
  p.daily.writeSource=async(...args)=>{await write(...args);throw Error('interruzione simulata');};
 }else if(cut==='archive'){
  const commit=p.daily.commit.bind(p.daily);
  p.daily.commit=async(...args)=>{await commit(...args);throw Error('interruzione simulata');};
 }else{
  const save=p.saveData.bind(p);
  p.saveData=async data=>{
   if(cut==='before-journal'&&data.resourceJournal)throw Error('interruzione simulata');
   await save(data);
   if(Boolean(data.resourceJournal)===(cut==='journal'))throw Error('interruzione simulata');
  };
 }
 await assert.rejects(cut==='completion-daily'?p.finish():p.daily.editResourceSequence(registerBlock,sessionId,{complete:true}),/interruzione simulata/);
 p.clockStopped=true;p.daily.destroy();
 const next=new PluginClass();await next.onload();
 if(cut==='conflict'){
  const changed=day.text.replace('@Studio = 1h','@Studio = 2h');
  day.text=changed;
  await assert.rejects(next.daily.initialize(),/Daily modificata/);
  assert.equal(day.text,changed);
  assert.ok(getSaved().resourceJournal);
  await next.onunload();
  return;
 }
 await next.daily.initialize();
 if(cut==='before-journal'){
  assert.doesNotMatch(day.text,/rdone=/);
  assert.equal(next.active().actualSeconds,2);
  await next.daily.editResourceSequence(registerBlock,sessionId,{complete:true});
 }
 assert.match(day.text,/rdone=2s/);
 assert.equal(next.state.history.filter(r=>r.sessionId===sessionId).length,1);
 const credits=Array.from(next.state.history.find(r=>r.sessionId===sessionId).resourceSequence.observations);
 assert.equal(credits.filter(o=>o.task==='R.md#^recupero').reduce((n,o)=>n+o.ms,0),2000);
 if(cut==='completion-daily')assert.equal(next.state.history[0].completedSeconds,2);
 else assert.equal(next.active().actualSeconds,2);
 assert.equal(getSaved().resourceJournal,null);
 const snapshot=day.text;
 await next.daily.initialize();
 assert.equal(day.text,snapshot);
 assert.equal(next.state.history.filter(r=>r.sessionId===sessionId).length,1);
 if(cut==='completion-daily')assert.equal(next.state.history[0].completedSeconds,2);
 else assert.equal(next.active().actualSeconds,2);
 await next.onunload();
});

test('explicit legacy adaptation keeps the existing timer ID and credits and rejects ambiguous work',async()=>{
 const {PluginClass,context}=mockPlugin(false),p=new PluginClass(),vault=p.app.vault;
 const realDate=Date;let time=+new Date('2098-01-03T08:59:59');
 context.Date=class extends realDate {constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}};
 const day=await vault.create('2098-01-03.md','~~~TEMPVS\n@Studio = 2h\n+09:00 1h (1h) [[A.md#Lettura|A]]\n+10:00 1h (1h) [[B.md]] [[C.md]]\n~~~');
 await p.onload();await p.daily.initialize();
 const [first,second]=p.state.history;
 time+=3000;
 const legacy=p.state.sessions.find(s=>s.id===first.sessionId);
 legacy.actualSeconds=2;
 legacy.observedCycles={[time+3000000]:{work:2,tasks:{}}};
 legacy.headingTimer={cursor:time,lastAt:time,history:[],current:null,breakMs:0,suspendedMs:0};
 p.lastTick=time;
 await p.daily.editResourceSequence(first.registerBlock,first.sessionId,{note:first.linkedNotes[0],adapt:true});
 assert.equal(p.active().id,first.sessionId);
 assert.equal(p.active().actualSeconds,2);
 await p.finish();
 assert.match(day.text,/rdone=2s done=2s/);
 const secondLegacy=p.state.sessions.find(s=>s.id===second.sessionId);
 secondLegacy.actualSeconds=2;
 secondLegacy.observedCycles={[time+3600000]:{work:2,tasks:{}}};
 const before=day.text;
 await assert.rejects(p.daily.editResourceSequence(second.registerBlock,second.sessionId,{note:second.linkedNotes[0],adapt:true}),/attribuzione ambigua/);
 assert.equal(day.text,before);
 assert.equal(secondLegacy.actualSeconds,2);
 await p.onunload();
});

for(const cut of ['journal','daily','refused','expired'])test('pending legacy adaptation protects newer paused observations '+cut,async()=>{
 const {PluginClass,context,getSaved}=mockPlugin(false),p=new PluginClass();
 let time=+new Date('2098-01-03T08:59:59');
 context.Date=class extends Date {constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}};
 const day=await p.app.vault.create('2098-01-03.md','~~~TEMPVS\n@Studio = 30m\n+09:00 30m! (30m) [[A]] [[B]]\n~~~');
 await p.onload();await p.daily.initialize();
 const row=p.state.history[0],source=day.text;
 time+=3000;
 const live=p.active();
 live.actualSeconds=185.063;
 time+=185063;
 live.observedCycles={[+new Date('2098-01-03T09:30:00')]:{work:185.063,tasks:{}}};
 p.lastTick=time;
 const write=p.daily.writeSource.bind(p.daily);
 p.daily.writeSource=async(...args)=>{
  if(cut==='daily')await write(...args);
  throw Error('interruzione simulata');
 };
 if(cut==='journal'||cut==='expired'){
  const save=p.saveData.bind(p);
  p.saveData=async data=>{await save(data);if(data.resourceJournal)throw Error('interruzione simulata');};
 }
 await assert.rejects(p.daily.editResourceSequence(row.registerBlock,row.sessionId,{
  note:row.linkedNotes[0],adapt:true,reason:'Destinazione di prova'
 }),/interruzione simulata/);
 const journal=getSaved().resourceJournal;
 if(cut==='refused'){
  assert.equal(journal,null);
  assert.equal(day.text,source);
  assert.equal(live.actualSeconds,185.063);
  await p.onunload();
  return;
 }
 assert.ok(journal);
 // Emulate the older bundle continuing to measure after the journal snapshot.
 const flags=Object.values(getSaved().timerFlags)[0];
 flags.actualSeconds=233.357;
 flags.observedCycles[Object.keys(flags.observedCycles)[0]].work=233.357;
 flags.paused=true;
 flags.observedAt=time+=48294;
 p.clockStopped=true;p.daily.destroy();
 const next=new PluginClass();await next.onload();
 if(cut==='daily'||cut==='expired'){
  if(cut==='expired')time+=3600000;
  const before=day.text;
  await assert.rejects(next.daily.initialize(),/osservazioni legacy/);
  assert.equal(day.text,before);
  await assert.rejects(next.persist(),/Recupero bloccato/);
  assert.deepEqual(getSaved().resourceJournal,journal);
  assert.equal(flags.actualSeconds,233.357);
  return;
 }
 await next.daily.initialize();
 assert.equal(day.text,source);
 assert.equal(next.active().actualSeconds,233.357);
 assert.equal(next.active().paused,true);
 assert.equal(getSaved().resourceJournal,null);
 await next.daily.initialize();
 assert.equal(day.text,source);
 assert.equal(next.active().actualSeconds,233.357);
 const current=next.state.history[0];
 await next.daily.editResourceSequence(current.registerBlock,current.sessionId,{
  note:current.linkedNotes[0],adapt:true,reason:'Nuova scelta documentata'
 });
 assert.equal(next.active().resourceSequence.observations[0].ms,233357);
 assert.equal(next.active().resourceSequence.observations.length,1);
 assert.equal(next.active().paused,true);
 await next.onunload();
});

async function nativeFixture(input='+09:00 [[Studio#Lettura]]',body='1m Uno\n2m Due\n3m Tre'){
 const {PluginClass,context,notices,getSaved}=mockPlugin(false);
 let time=+new Date('2099-11-06T08:59:59');
 context.Date=class extends Date {constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}};
 const p=new PluginClass(),v=dailyVault(p,'@Studio = 1h\n'+input);
 const file={path:'Studio.md',extension:'md',text:'## Madre\n### Lettura\n~~~tempvs-routine\n'+body+'\n~~~\n- [ ] Non eseguire'};
 const vault=p.app.vault,read=vault.read,get=vault.getAbstractFileByPath;
 vault.getAbstractFileByPath=path=>path===file.path?file:get(path);
 vault.read=async f=>f===file?file.text:read(f);
 vault.getMarkdownFiles=()=>[v.file,file];
 await p.onload();
 await p.daily.syncFile(v.file.path,{force:true});
 return {p,v,file,notices,PluginClass,getSaved,context,async advance(ms){time+=ms;p.record();await p.routines.pending;
  if(notices.length)throw Error(notices.join('; '));}};
}
test('native routine: daily link, timer and real register writes without Tasks',async()=>{
 const {p,v,file,advance,notices}=await nativeFixture('+09:00 [[Studio#Lettura]]\n+09:06 10m! (10m)\n+09:18 5m! (5m)\n+09:25 5m! (5m)');
 assert.equal(p.taskSync,undefined);
 assert.match(v.text(),/\+09:00 6m! \(6m\)/);
 await advance(1000);
 assert.equal(p.routines.view(p.active()).task.label,'Uno');
 await advance(40000);
 await p.togglePause();
 assert.ok(p.active().paused);
 await advance(180000);
 await p.togglePause();
 if(notices.length)throw Error(notices.join("; "));
 assert.equal(p.routines.view(p.active()).remaining,20);
 assert.match(v.text(),/\+09:09 10m!/);
 assert.match(v.text(),/\+09:19 5m!/);
 assert.match(v.text(),/\+09:25 5m!/);
 await advance(20000);
 assert.equal(p.routines.view(p.active()).task.label,'Due');
 await advance(10000);
 await p.routines.perform(p.active(),'next');
 await advance(5000);
 await p.routines.perform(p.active(),'complete');
 assert.equal(p.active(),null);
 assert.match(v.text(),/\+09:09 10m!/);
 const row=p.state.history.find(r=>r.nativeRoutine);
 assert.equal(row.completedSeconds,75);
 assert.deepEqual(Array.from(row.nativeRoutine.results,r=>r.ms),[60000,10000,5000]);
 assert.equal(row.nativeRoutine.pause,180000);
 assert.match(v.text(),/done=75s/);
 assert.match(file.text,/- \[ \] Non eseguire/);
 await p.onunload();
});
test('native routine: unscheduled link, immediate planning and heading changes',async()=>{
 const {p,v,file,advance,notices}=await nativeFixture('[[Studio#Lettura]]');
 const row=p.state.history.find(x=>x.nativeRoutine);
 assert.equal(row.minutes,6);
 assert.equal(p.state.sessions.length,0);
 const b=p.daily.bindings[row.registerBlock],before=v.text();
 file.text=file.text.replace('2m Due','4m Due');
 await p.daily.syncFile(file.path,{force:true});
 assert.equal(v.text(),before);
 assert.match(notices.join(' '),/2 min/);
 await p.onunload();
});
test('native routine: ordinary heading ignores children and checkboxes',async()=>{
 const {p,v,advance}=await nativeFixture('+09:00 6m! (6m) [[Studio#Madre]]');
 const source=v.text();
 await advance(1000);await advance(4000);
 assert.equal(p.active().nativeRoutine,undefined);
 assert.equal(p.active().headingTimer,undefined);
 assert.equal(v.text(),source);
 await p.onunload();
});
test('native routine: next starts automatically and only once after expiry',async()=>{
 const {p,v,advance}=await nativeFixture();
 await advance(1000);
 await advance(60000);
 assert.equal(p.routines.view(p.active()).task.label,'Due');
 await advance(300000);
 assert.equal(p.active(),null);
 assert.match(v.text(),/done=360s/);
 const source=v.text();
 await p.daily.initialize();
 assert.equal(v.text(),source);
 assert.equal(p.state.history.find(r=>r.nativeRoutine).nativeRoutine.results.length,3);
 await p.onunload();
});
test('native routine: reload paused and apply a single exact cascade',async()=>{
 const {p,advance,v,PluginClass,context,getSaved,notices}=await nativeFixture('+09:00 [[Studio#Lettura]]\n+09:06 10m! (10m)');
 await advance(1000);
 await advance(8555);
 await p.togglePause();
 await p.onunload();
 const q=new PluginClass();
 q.app=p.app;
 await q.onload();
 await q.daily.initialize();
 q.record();await q.routines.pending;
 if(notices.length)throw Error(notices.join('; '));
 assert.equal(q.active().paused,true);
 assert.equal(q.routines.view(q.active()).remaining,52);
 assert.equal(q.active().actualSeconds,8.555);
 const real=context.Date;
 context.Date=class extends real {static now(){return real.now()+35000;}};
 await q.togglePause();
 if(notices.length)throw Error(notices.join('; '));
 assert.equal(q.active().paused,false);
 assert.equal(q.active().nativeRoutine.pause,35000);
 assert.equal(q.active().actualSeconds,8.555);
 assert.match(v.text(),/tempvs-start:35000/);
 assert.equal(getSaved().resourceJournal,null);
 await q.onunload();
});
test('native routine: file block estimates are sufficient with no checkbox indexing',async()=>{
 const {p,v,file}=await nativeFixture();
 file.text='~~~tempvs\n@Studio 15m\n~~~\n- [ ] ABC';
 v.edit(v.text().replace(/^\+09:00 .*$/m,'+10:00 [[Studio]]'));
 await p.daily.syncFile(v.file.path,{force:true});
 assert.match(v.text(),/\+10:00 15m \(15m\) \[\[Studio\]\]/);
 assert.equal(p.state.sessions[0].nativeRoutine,undefined);
 await p.onunload();
});
test('native routine: writes protect a concurrent manual edit',async()=>{
 const {p,v,advance,notices}=await nativeFixture();
 await advance(1000);
 await advance(5000);
 const edited=v.text().replace('Altre note.', 'Testo personale.').replace('@Studio = 1h','@Studio = 2h');
 v.edit(edited);
 await p.routines.perform(p.active(),'complete');
 assert.equal(v.text(),edited);
 assert.equal(p.active().paused,true);
 assert.equal(notices.length,1);
 await p.onunload();
});
test('native routine: multiple blocks and invalid durations keep the daily intact',async()=>{
 const {p,v,file}=await nativeFixture();
 const before=v.text().replace(/^\+09:00 .*$/m,'+09:00 [[Studio#Lettura]]');
 v.edit(before);
 const source=file.text;
 file.text=source+'\n~~~tempvs-routine\n3m Ancora\n~~~';
 await assert.rejects(p.daily.syncFile(v.file.path,{force:true}),/routine/);
 assert.equal(v.text(),before);
 file.text=source.replace('2m Due','-2m Due');
 await assert.rejects(p.daily.syncFile(v.file.path,{force:true}),/durata/);
 assert.equal(v.text(),before);
 await p.onunload();
});
test('native routine: interrupted and completed statuses remain distinct after reload',async()=>{
 const {p,v,advance}=await nativeFixture();
 await advance(1000);
 await advance(40000);
 const token=p.routines.view(p.active()).token;
 await p.routines.perform(p.active(),'next',undefined,token);
 await p.routines.perform(p.active(),'next',undefined,token);
 assert.equal(p.routines.view(p.active()).task.label,'Due');
 await advance(120000);
 await advance(20000);
 await p.routines.perform(p.active(),'complete');
 const history=()=>p.state.history.find(r=>r.nativeRoutine).nativeRoutine.results;
 assert.deepEqual(Array.from(history(),r=>r.outcome),['interrotta','completata','completata in anticipo']);
 assert.equal(history().reduce((n,r)=>n+r.ms,0),180000);
 const snapshot=v.text();
 await p.daily.initialize();
 assert.equal(v.text(),snapshot);
 assert.equal(history().length,3);
 await p.onunload();
});
test('native routine: duration edit reports the impact and does not move scheduled rows',async()=>{
 const {p,v,file,notices}=await nativeFixture('+09:00 [[Studio#Lettura]]\n+09:08 10m! (10m)');
 const before=v.text();
 file.text=file.text.replace('2m Due','5m Due');
 await p.daily.syncFile(file.path,{force:true});
 assert.equal(v.text(),before);
 assert.match(notices.join(' '),/09:09/);
 assert.match(notices.join(' '),/09:08/);
 await p.onunload();
});
test('native routine: resumed after early completion without moving following rows',async()=>{
 const {p,v,advance}=await nativeFixture('+09:00 [[Studio#Lettura]]\n+09:06 10m! (10m)');
 await advance(1000);
 await advance(8000);
 await p.routines.perform(p.active(),'complete');
 await advance(4000);
 await p.togglePause();
 await advance(5200);
 await p.togglePause();
 await advance(17000);
 await p.finish();
 assert.match(v.text(),/done=29s/);
 const slot=p.state.sessions.find(t=>t.start==='09:06');
 assert.equal(new Date(slot.timerStartedAt).getSeconds(),6);
 assert.equal(slot.actualSeconds,0);
 assert.equal(p.active(),null);
 await p.onunload();
});
test('native routine: no implicit child lookup, duplicate headings or integration commands',async()=>{
 const {p,v,file,advance}=await nativeFixture('+09:00 6m! (6m) [[Studio#Madre]]');
 assert.ok(!p.commands.some(c=>c.id==='plan-task-at-cursor'));
 file.text+='\n### Lettura\n';
 const before=v.text().replace(/^\+09:00 .*$/m,'+09:00 [[Studio#Lettura]]');
 v.edit(before);
 await assert.rejects(p.daily.syncFile(v.file.path,{force:true}),/ambiguo/);
 assert.equal(v.text(),before);
 await p.onunload();
});
test('native routine: heading missing a routine remains free when duration supplied',async()=>{
 const {p,v,advance}=await nativeFixture('+09:00 10m! (10m) [[Studio#Madre]]');
 await advance(1000);
 assert.equal(p.active().nativeRoutine,undefined);
 assert.ok(!p.active().headingTimer);
 assert.ok(!p.active().resourceSequence);
 await p.onunload();
});
test('native routine: planned duration is reduced only by explicit daily changes',async()=>{
 const {p,v,file,notices}=await nativeFixture('+09:00 [[Studio#Lettura]]\n+09:08 10m! (10m)');
 const before=v.text();
 file.text=file.text.replace('2m Due','1m Due');
 await p.daily.syncFile(file.path,{force:true});
 assert.equal(v.text(),before);
 assert.match(notices.join(' '),/09:05/);
 assert.match(notices.join(' '),/Nessun posticipo/);
 v.edit(v.text().replace('6m! (6m)','5m! (5m)'));
 await p.daily.syncFile(v.file.path,{force:true});
 assert.match(v.text(),/09:00 5m! \(5m\)/);
 assert.match(v.text(),/09:08 10m/);
 await p.onunload();
});
test('native routine: late tick cannot apply a stale click to the following step',async()=>{
 const {p,advance,context,notices}=await nativeFixture();
 await advance(1000);
 const token=p.routines.view(p.active()).token;
 await p.routines.perform(p.active(),'next',context.Date.now()+63000,token);
 assert.equal(p.active().nativeRoutine.results.length,1);
 assert.equal(p.active().nativeRoutine.results[0].ms,60000);
 assert.equal(p.active().nativeRoutine.elapsed,3000);
 assert.equal(notices.length,0);
 await p.onunload();
});
test('native routine: time on the daily wins after a future manual reschedule',async()=>{
 const {p,v,file,advance}=await nativeFixture();
 v.edit(v.text().replace('+09:00','+10:10'));
 await p.daily.syncFile(v.file.path,{force:true});
 await advance(1000);
 assert.equal(p.active(),null);
 assert.equal(p.state.sessions[0].start,'10:10');
 assert.equal(p.state.sessions[0].nativeRoutine.path,'Studio#Lettura');
 await p.onunload();
});
test('native routine: a second occurrence has its own credits and the same source',async()=>{
 const {p,v,advance,file}=await nativeFixture('+09:00 [[Studio#Lettura]]\n+09:08 [[Studio#Lettura]]');
 const reference=file.text;
 await advance(1000);
 await advance(360000);
 await advance(120000);
 await advance(28000);
 assert.equal(p.active().start,'09:08');
 assert.equal(p.routines.view(p.active()).task.label,'Uno');
 await p.routines.perform(p.active(),'complete');
 assert.equal(p.active().nativeRoutine.results[0].ms,28000);
 assert.equal(p.state.history.find(r=>r.completed).nativeRoutine.results.length,3);
 assert.equal(file.text,reference);
 await p.onunload();
});
test('native routine: daily replay after completion preserves all outcomes and never consults Tasks',async()=>{
 const {p,v,advance,file,PluginClass}=await nativeFixture();
 await advance(1000);
 await advance(10000);
 await p.routines.perform(p.active(),'complete');
 await advance(120000);
 await advance(180000);
 const snapshot=v.text(),reference=file.text;
 await p.onunload();
 const q=new PluginClass();
 q.app=p.app;
 q.app.plugins=new Proxy({},{get(){throw Error('No external task provider expected');}});
 file.text=file.text.replace('2m Due','4m Due');
 await q.onload();
 await q.daily.initialize();
 assert.equal(q.state.history.filter(r=>r.nativeRoutine).length,1);
 assert.equal(q.state.history.find(r=>r.nativeRoutine).completedSeconds,310);
 assert.equal(v.text(),snapshot);
 assert.equal(q.state.history.find(r=>r.nativeRoutine).nativeRoutine.results[1].seconds,120);
 assert.equal(file.text,reference.replace('2m Due','4m Due'));
 await q.onunload();
});
test('native routine: markdown labels may contain spaces, punctuation and comment delimiters',async()=>{
 const {p,v,advance}=await nativeFixture('+09:00 [[Studio#Lettura]]','1m Nota --> con % e à');
 await advance(1000);
 await advance(60000);
 const row=p.state.history.find(r=>r.nativeRoutine);
 assert.equal(row.nativeRoutine.results[0].label,'Nota --> con % e à');
 assert.match(v.text(),/done=60s/);
 assert.equal(row.completedSeconds,60);
 await p.onunload();
});
test('native routine: a second routine keeps its metadata after cascading changes',async()=>{
 const {p,v,advance}=await nativeFixture('+09:00 [[Studio#Lettura]]\n+09:06 [[Studio#Lettura]]');
 await advance(1000);
 await advance(10000);
 await p.togglePause();
 await advance(19000);
 await p.togglePause();
 assert.match(v.text(),/\+09:06 .*start:19000/);
 assert.equal(p.state.history.filter(r=>r.nativeRoutine).length,2);
 await advance(350000);
 await advance(1000);
 assert.equal(p.routines.view(p.active()).remaining,59);
 await p.onunload();
});
test('native routine: daily link without clock accepts a schedule through the ordinary planner',async()=>{
 const {p,v,advance}=await nativeFixture('[[Studio#Lettura]]');
 const row=p.state.history.find(r=>r.nativeRoutine),b=p.daily.bindings[row.registerBlock];
 await p.daily.syncFile(v.file.path,{force:true});
 assert.equal(p.state.sessions.length,0);
 const updated=p.state.history.find(r=>r.nativeRoutine);
 await replanSession(p.daily,updated.registerBlock,b.source,updated.sessionId,{start:new Date("2099-11-06T09:00:00")});
 await advance(1000);
 assert.equal(p.active().nativeRoutine.seconds,360);
 await advance(10000);
 await p.togglePause();
 await advance(15000);
 await p.togglePause();
 await advance(350000);
 assert.ok(p.state.history.some(r=>r.nativeRoutine&&r.completed&&r.completedSeconds===360));
 await p.onunload();
});
test('native routine: interrupted on last step with no advance of the next slot',async()=>{
 const {p,advance,v}=await nativeFixture('+09:00 [[Studio#Lettura]]\n+09:06 10m! (10m)');
 await advance(1000);
 await advance(180000);
 await advance(40000);
 await p.routines.perform(p.active(),'next');
 const row=p.state.history.find(r=>r.nativeRoutine);
 assert.equal(row.nativeRoutine.results.length,3);
 assert.equal(row.nativeRoutine.results.at(-1).outcome,'interrotta');
 assert.equal(row.completedSeconds,220);
 assert.match(v.text(),/\+09:06 10m!/);
 await p.onunload();
});
test('native routine: scheduled timer remains attached when next planned row is edited manually',async()=>{
 const {p,advance,v}=await nativeFixture('+09:00 [[Studio#Lettura]]\n+09:06 10m! (10m)');
 await advance(1000);
 await advance(30000);
 const token=p.routines.view(p.active()).token;
 v.edit(v.text().replace('+09:06','+09:11'));
 await p.daily.syncFile(v.file.path,{force:true});
 assert.equal(p.routines.view(p.active()).token,token);
 await advance(30000);
 assert.equal(p.routines.view(p.active()).task.label,'Due');
 assert.match(v.text(),/\+09:11 10m!/);
 await p.onunload();
});

test('native routine: a bare parent heading uses the note estimate even with a child routine',async()=>{
 const {p,v,file,advance}=await nativeFixture();
 file.text='~~~tempvs\n@Studio 15m\n~~~\n'+file.text;
 v.edit(v.text().replace(/^\+09:00 .*$/m,'+09:00 [[Studio#Madre]]'));
 await p.daily.syncFile(v.file.path,{force:true});
 assert.match(v.text(),/\+09:00 15m \(15m\) \[\[Studio#Madre\]\]/);
 assert.equal(p.state.sessions[0].nativeRoutine,undefined);
 await advance(1000);
 assert.equal(p.active().headingTimer,undefined);
 await p.onunload();
});

test('native routine: an abandoned historical run releases the timer without inventing credits or shifting the next slot',async()=>{
 const {p,v,advance,file,PluginClass,context,notices}=await nativeFixture('+09:00 [[Studio#Lettura]]\n+09:06 10m! (10m)');
 await advance(1000);
 await advance(60000);
 await advance(770);
 // Save an active (not paused) checkpoint with the first step finished and
 // a fraction of the second observed; then reopen several days later.
 await p.persist();
 const original=file.text;
 await p.onunload();
 const RealDate=context.Date,future=RealDate.now()+5*86400000;
 context.Date=class extends RealDate {constructor(...args){super(...(args.length?args:[future]));}static now(){return future;}};
 const q=new PluginClass();q.app=p.app;
 await q.onload();await q.daily.initialize();q.record();await q.routines.pending;
 assert.equal(notices.length,0);
 const run=q.state.history.find(r=>r.nativeRoutine).nativeRoutine;
 assert.ok(run.end<future);
 assert.equal(run.results.length,2);
 assert.equal(run.results[0].outcome,'completata');
 assert.equal(run.results[1].outcome,'interrotta');
 assert.equal(run.results[1].ms,770);
 assert.deepEqual(Array.from(run.pendingSteps,s=>s.label),['Tre']);
 assert.match(v.text(),/done=61s/);
 assert.match(v.text(),/\+09:06 10m!/);
 assert.equal(file.text,original);
 assert.equal(q.active(),null);
 const saved=v.text();await q.daily.initialize();q.record();await q.routines.pending;
 assert.equal(v.text(),saved);
 await q.onunload();
});
test('native routine: the Finish command closes a paused run beyond its planned end without extending the daily',async()=>{
 const {p,v,advance,notices}=await nativeFixture('+09:00 [[Studio#Lettura]]\n+09:06 10m! (10m)');
 await advance(1000);await advance(40123);await p.togglePause();
 await advance(400000);
 assert.ok(p.active().paused);
 assert.match(v.text(),/\+09:06 10m!/);
 await p.finish();
 assert.equal(notices.length,0);
 assert.equal(p.active()?.nativeRoutine,undefined);
 const run=p.state.history.find(r=>r.nativeRoutine).nativeRoutine;
 assert.equal(run.results[0].ms,40123);
 assert.equal(run.results[0].outcome,'interrotta');
 assert.equal(run.pendingSteps.length,2);
 assert.match(v.text(),/done=40s/);
 assert.match(v.text(),/\+09:06 10m!/);
 await p.onunload();
});

test('native routine: a live checkpoint from a different daily is never adopted on reindex',async()=>{
 const {p,v,advance,PluginClass,context,notices,getSaved}=await nativeFixture();
 await advance(1000);await advance(60000);await advance(770);
 await p.persist();await p.onunload();
 const flag=Object.values(getSaved().timerFlags).find(f=>f.native);
 assert.equal(flag.native.run.elapsed,770);
 flag.native.path='Daily/another-day.md';
 const RealDate=context.Date,future=RealDate.now()+5*86400000;
 context.Date=class extends RealDate {constructor(...args){super(...(args.length?args:[future]));}static now(){return future;}};
 const q=new PluginClass();q.app=p.app;
 await q.onload();await q.daily.initialize();q.record();await q.routines.pending;
 assert.equal(notices.length,0);
 const run=q.state.history.find(r=>r.nativeRoutine).nativeRoutine;
 assert.equal(run.results[0].ms,60000);
 assert.equal(run.results[1].ms,0);
 assert.equal(run.results[1].outcome,'interrotta');
 assert.match(v.text(),/done=60s/);
 assert.equal(q.active(),null);await q.onunload();
});

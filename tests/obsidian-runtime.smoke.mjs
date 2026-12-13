import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {webcrypto} from "node:crypto";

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
  const code=readFileSync("obsidian/dist/main.js","utf8");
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
  await p.start("Studio",30,25,5);
  assert.equal(p.state.sessions.length,1);
  assert.equal(p.state.sessions[0].customBreakMinutes,5);
  await p.togglePause();
  assert.equal(p.state.sessions[0].paused,true);
  await p.finish();
  assert.equal(p.state.sessions[0].finished,true);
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
test('unlinking a daily note preserves all sessions and removes only the local association',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=dailyVault(p);await p.onload();
 await p.daily.apply(await p.daily.preview(vault.child()));const ids=p.state.sessions.map(s=>s.id),text=vault.text();
 await p.daily.detach(vault.file.path);
 assert.deepEqual(p.state.sessions.map(s=>s.id),ids);assert(p.state.sessions.every(s=>!s.noteBlockId));assert.equal(Object.keys(p.dailyNotes).length,0);assert.equal(vault.text(),text);await p.onunload();
});


test('starting from an estimate writes the daily and derives gross minutes once',async()=>{
 const {PluginClass}=mockPlugin(true),p=new PluginClass();await p.onload();
 const area=p.config.areas.find(a=>a.name==='Studio');
 await p.estimates.start({path:'Tacito.md',title:'Tacito'},{area:'Studio',areaId:area.id,minutes:30});
 const file=p.app.vault.getMarkdownFiles()[0];
 assert.match(file.text,/Tacito.md/);
 await p.daily.syncFile(file.path);assert.equal(p.state.sessions.length,1);
 assert.equal(p.estimates.totals().get('Tacito.md'),1800);
 await p.onunload();
});
test('assigned study time is editable in the daily note and becomes one linked timer session',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();
 const date='2099-11-08',note={path:'Letture/Libro.md',label:'Libro'},files=new Map();
 const vault={
  getAbstractFileByPath:path=>files.get(path),
  read:async file=>file.text,
  process:async(file,edit)=>{file.text=edit(file.text);},
  create:async(path,text)=>{
   const file={path,text,basename:date,extension:'md'};
   files.set(path,file);
   return file;
  }
 };
 p.app.vault=vault;
 await p.onload();
 await p.assignTime({area:'Studio',minutes:30},date,note);
 const file=files.get(date+'.md');
 assert.match(file.text,/- \[\[Letture\/Libro.md\|Libro\]\] @30m @Studio/);
 file.text=file.text.replace('```TEMPVS\n','```TEMPVS\nStudio = 8h\n').replace(' @Studio','');
 assert.equal(p.state.sessions.length,0);
 assert.equal(p.active(),null);
 await p.onunload();
 file.text=file.text.replace('@30m','@40m');
 const next=new PluginClass();next.app.vault=vault;await next.onload();
 await next.daily.syncFile(file.path);
 const [allocation]=next.allocatedOn(date);
 assert.equal(allocation.minutes,40);
 assert.equal(allocation.note.path,note.path);
 const save=next.saveData.bind(next);
 next.saveData=()=>Promise.reject(Error('disk full'));
 await assert.rejects(next.scheduleAllocation(allocation,'13:00'),/disk full/);
 assert.match(file.text,/@40m/);
 assert.equal(next.state.sessions.length,0);
 next.saveData=save;
 await next.schedule('Studio @30m +15:00',date);
 await assert.rejects(next.scheduleAllocation(allocation,'15:15'),/sovrappongono/);
 assert.match(file.text,/@40m/);
 await next.scheduleAllocation(allocation,'13:00');
 assert.equal(next.allocatedOn(date).length,0);
 assert.match(file.text,/Studio = 8h\n- .* @40m \+13:00/);
 const session=next.state.sessions.find(item=>item.start==='13:00');
 assert.equal(session.date,date);
 assert.equal(session.end,'13:40');
 assert.equal(session.linkedNotes[0].path,note.path);
 await assert.rejects(next.scheduleAllocation(allocation,'14:00'),/cambiata/);
 await next.onunload();
});

test('migration adds each previous allocation once and preserves the existing daily block',async()=>{
 const {PluginClass,getSaved}=mockPlugin(false),p=new PluginClass();
 const date='2099-11-08',path='Daily/'+date+'.md';
 const original='# Sabato\n\n```TEMPVS\nStudio +16:00-17:00 -60m\n```\n';
 const file={path,basename:date,extension:'md',text:original};
 p.app.internalPlugins={getPluginById:()=>({instance:{options:{folder:'Daily'}}})};
 p.app.vault={
  getAbstractFileByPath:p=>p===path?file:null,
  read:async()=>file.text,
  process:async(_file,edit)=>{file.text=edit(file.text);}
 };
 await p.onload();
 file.text+='\n```tempvs-assegnazioni\nStudio @25m [[Lettura]]\n```\n';
 await p.daily.migrateAllocationBlock(file);
 await p.daily.syncFile(file.path);
 assert.doesNotMatch(file.text,/tempvs-assegnazioni/);
 assert.match(file.text,/- \[\[Lettura\]\] @25m @Studio/);
 assert.equal(p.allocatedOn(date).length,1);
 assert.equal(getSaved().allocations,undefined);
 await p.onunload();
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

test('daily authority survives interrupted edits, ignores orphan history, and supersedes stored ledgers',async()=>{
 const {PluginClass,getSaved}=mockPlugin(false),p=new PluginClass();await p.onload();
 const vault=p.app.vault,day=await vault.create('2099-12-01.md','```TEMPVS\nStudio = 2h\n14:00 30m Studio [[Libro]]\n```');
 const book=await vault.create('Libro.md','```TEMPVS\nT: 9h @Studio\n```');
 await p.daily.syncFile(day.path);
 const session=p.state.sessions[0];session.finished=true;session.actualSeconds=720;
 const valid=day.text;day.text=valid.slice(0,-1);
 await assert.rejects(p.daily.syncFile(day.path),/Chiudi il blocco/);
 assert.equal(p.state.sessions[0].actualSeconds,720);
 day.text=valid.replace('[[Libro]]','[[Libro]]\n[[Promemoria]]');await p.daily.syncFile(day.path);
 assert.equal(p.state.sessions[0].finished,true);
 day.text=day.text.replace('30m Studio','30m @Studio');await p.daily.syncFile(day.path);
 assert.equal(p.estimates.totals().get(book.path),1800);
 assert.equal(Object.values(p.dailyNotes)[0].budgets[0].assigned,1800);
 assert.match(book.text,/T: 30m @Studio/);
 p.state.history.push({sessionId:'orphan',area:'Studio',minutes:60,linkedNotes:[{path:'Libro'}]});
 assert.equal(p.estimates.totals().get(book.path),1800);
 day.text='# Daily';await p.daily.syncFile(day.path);assert.match(book.text,/T: 0h @Studio/);
 await p.onunload();
 book.text=book.text.replace('0h','7h');
 const next=new PluginClass();await next.onload();await next.daily.initialize();
 assert.match(book.text,/T: 0h @Studio/);assert.equal(next.state.sessions.length,0);
 assert.equal(getSaved().archive,undefined);await next.onunload();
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
 assert.match(book.text,/T: 0h @Studio/);
 assert.equal(getSaved().archive,undefined);assert.equal(getSaved().cloudData,undefined);assert.equal(recovery.size,1);
 await p.onunload();
});

test('a dated project note outside the configured daily location cannot contribute time',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();await p.onload();
 p.app.internalPlugins={getPluginById:()=>({instance:{options:{folder:'Daily',format:'YYYY-MM-DD'}}})};
 const vault=p.app.vault,source='```TEMPVS\n30m @Studio [[Libro]]\n```';
 const daily=await vault.create('Daily/2099-12-01.md',source);
 const outside=await vault.create('Daily/Progetti/2099-12-02.md',source);
 await assert.rejects(p.daily.syncFile(outside.path),/nota quotidiana/);await p.daily.syncFile(daily.path);
 assert.equal(p.estimates.totals().get('Libro.md'),1800);
 await p.onunload();
});

test('a malformed daily row does not block valid credits in the same or other days',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=p.app.vault;
 const book=await vault.create('Libro.md','```TEMPVS\n@Studio 4 -30m\n```\n\n```TEMPVS\nT: 8h @Studio\n```');
 const bad=await vault.create('2099-12-01.md','```TEMPVS\nStudio = 4h\n- [[Altra]] @1h = +08:00\n- [[Libro#Capitolo|Leggi]] @1h = 2 +14:00\n```');
 await vault.create('2099-12-02.md','```TEMPVS\nStudio = 1h\n- [[Libro]] @30m = 2 +21:00-21:30\n```');
 await p.onload();await p.daily.initialize();
 assert.match(book.text,/T: 90m @Studio/);
 assert.equal(p.estimates.totals().get(book.path),5400);
 assert.ok(p.daily.errors.has(bad.path));
 bad.text=bad.text.replace('= +08:00','= 1 +08:00');
 await p.daily.syncFile(bad.path);
 assert.match(book.text,/T: 90m @Studio/);
 assert.equal(p.daily.errors.has(bad.path),false);
 await p.onunload();
});


test('a unique bibliographic title or alias credits the existing reading note',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass(),vault=p.app.vault;
 const book=await vault.create('letture/capitolo.md','Testo');
 const title='Manuale (2024): capitolo 1';
 p.app.metadataCache={getFileCache:file=>file===book?{frontmatter:{title,aliases:[title,'Capitolo primo']}}:null};
 await vault.create('2099-12-01.md','```TEMPVS\nStudio = 2h\n- [['+title+']] @90m = 3\n- [[Capitolo primo#Pagina]] @30m = 1\n```');
 await p.onload();await p.daily.initialize();
 assert.match(book.text,/T: 2h @Studio/);
 assert.equal(p.estimates.totals().get(book.path),7200);
 await p.onunload();
});

test('task ↔ daily: anchored dates, persistent task links, totals, rename, restart and history',async()=>{
 const {PluginClass,context}=mockPlugin(false);
 // Simulate crossing midnight between two Obsidian launches.
 let clock='2090-10-10T08:00:00';
 context.Date=class extends Date{constructor(...args){super(...(args.length?args:[clock]));}static now(){return +new Date(clock);}};
 const p=new PluginClass();await p.onload();
 const vault=p.app.vault,source='~~~TEMPVS\n- [ ] @Studio 2h\n~~~\n';
 const file=await vault.create('Libro.md',source+'- [ ] Prima ⌚️3x30m +12:09 🔼 ^lettura');
 await p.daily.syncFile(file.path);await p.taskSync.reconcile(file.path);
 const daily=vault.getAbstractFileByPath('2090-10-10.md');
 assert.ok(daily,p.taskSync.errors.get(file.path));
 const times=()=>Array.from(p.state.sessions,s=>s.start).sort();
 assert.deepEqual(times(),['12:09','12:39','13:09']);assert.equal(p.taskSync.stats({path:file.path,id:'lettura'}).done,0);
 assert.equal(p.estimates.totals().get(file.path),5400);
 assert.equal(p.taskSync.totals(file.path),0);assert.equal(p.taskSync.totals(null,'Studio','2090-10-10'),0);
 assert.match(daily.text,/Libro.md#\^lettura\|⌚ Prima/);
 file.text=file.text.replace('- [ ] Prima','\n\n- [ ] Titolo cambiato');
 await p.taskSync.reconcile(file.path);assert.equal(p.state.sessions.length,3);
 const second=p.state.sessions.find(s=>s.start==='12:39');
 await p.daily.moveTimes(new Map([[second.id,+new Date('2090-10-10T15:00:00')]]));
 await p.taskSync.reconcile(file.path);
 assert.match(file.text,/3x30m \+12:09 \+13:09 \+15:00/);
 await p.daily.undoOrder();await p.taskSync.reconcile(file.path);
 assert.deepEqual(times(),['12:09','12:39','13:09']);
 file.text=file.text.replace(/⌚️3x30m(?: \+[\d:]+)+/,'⌚️3x30m +10:00');
 await p.taskSync.reconcile(file.path);assert.deepEqual(times(),['10:00','10:30','11:00']);
 const other=await vault.create('Cartella/Nuovo.md',file.text);file.text='';
 await p.daily.moveReferences('Libro.md',other.path);
 assert.ok(daily.text.includes('Cartella/Nuovo.md#^lettura'));
 await p.onunload();clock='2090-10-11T08:00:00';
 const next=new PluginClass();await next.onload();await next.daily.initialize();await next.taskSync.reconcile(other.path);
 assert.equal(vault.getAbstractFileByPath('2090-10-11.md'),undefined);
 assert.equal(next.state.sessions.length,3);assert.equal(next.taskSync.stats({path:other.path,id:'lettura'}).seconds,5400);
 assert.equal(next.taskSync.totals(other.path),5400);assert.equal(next.taskSync.totals(null,'Studio','2090-10-10'),5400);
 other.text=other.text.replace('- [ ] Titolo','- [x] Titolo');
 await next.taskSync.reconcile(other.path);assert.match(other.text,/- \[x\] Titolo/);
 other.text=source;await next.taskSync.reconcile(other.path);assert.equal(next.state.sessions.length,3);
 assert.ok(daily.text.includes('⌚ '));await next.onunload();
});

test('multi-day and partial assignments keep estimate and daily ownership',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();await p.onload();
 const file=await p.app.vault.create('Note.md','- [ ] Task ⌚2x30m ^id');
 const note={path:'Note.md#^id',label:'⌚ Task'};
 await p.daily.writeAllocation({date:'2090-10-10',area:'Studio',minutes:30,start:'08:00',note});
 await p.daily.writeAllocation({date:'2090-10-11',area:'Studio',minutes:30,start:'10:00',note});
 await p.taskSync.reconcile(file.path);
 assert.match(file.text,/⌚2x30m \^id/);assert.equal(p.taskSync.stats({path:file.path,id:'id'}).scheduled,2);
 await p.onunload();
});

test('legacy timed ranges retain duration and can be reordered without converting their register',async()=>{
 const {PluginClass}=mockPlugin(false),p=new PluginClass();await p.onload();
 const v=p.app.vault;
 const f=await v.create('2090-10-10.md','~~~TEMPVS\nStudio +09:00-10:00 -30m [[Libro.md#^t|⌚ Lettura]]\nLavoro +10:00-10:30 -30m\n~~~');
 await p.daily.syncFile(f.path);
 const [a,b,c]=p.state.sessions;
 await p.daily.moveTimes(new Map([[a.id,+new Date('2090-10-10T10:00')],[c.id,+new Date('2090-10-10T09:00')]]));
 assert.equal(p.taskSync.stats({path:'Libro.md',id:'t'}).scheduled,2);
 assert.equal(p.state.history.filter(r=>r.registerBlock).length,0);
 assert.equal(p.state.sessions.find(s=>s.area==='Lavoro').start,'09:00');
 await p.daily.undoOrder();assert.match(f.text,/Lavoro \+10:00-10:30 -30m/);
 await p.onunload();
});

test('shared task estimates follow future daily rows, preserve elapsed shares, rename and reload',async()=>{
 const {PluginClass,context}=mockPlugin(false);
 let clock='2090-10-10T08:00:00';
 context.Date=class extends Date{constructor(...args){super(...(args.length?args:[clock]));}static now(){return +new Date(clock);}};
 const plugin=new PluginClass();await plugin.onload();
 const v=plugin.app.vault,note=await v.create('Libro.md','- [ ] Breve ⌚2x30m=5m +12:00 @Studio ^a');
 await plugin.taskSync.reconcile(note.path);
 const daily=v.getAbstractFileByPath('2090-10-10.md');
 assert.ok(daily,plugin.taskSync.errors.get(note.path));
 assert.equal(plugin.estimates.totals().get(note.path),600);
 const other=await v.create('Commento.md','- [ ] Collegamenti ⌚1x30m @Studio ^b');
 plugin.taskSync.index(other.path,other.text);
 const ids=plugin.state.sessions.map(s=>s.id);
 await plugin.setSessionNote([ids[0]],'[[Commento.md#^b|⌚ Collegamenti]]');
 assert.equal(plugin.estimates.totals().get(other.path),1500);
 clock='2090-10-10T12:31:00';note.text=note.text.replace('=5m','=7m');
 await plugin.taskSync.reconcile(note.path);
 // The second session is already running. Neither reservation can change.
 assert.equal(plugin.estimates.totals().get(note.path),600);
 assert.equal(plugin.taskSync.totals(note.path),300);
 assert.equal(plugin.taskSync.totals(null,'Studio','2090-10-10'),1800);
 other.text=other.text.replace('[ ]','[x]');await plugin.taskSync.reconcile(other.path);
 assert.ok(!plugin.state.sessions[0].finished);
 const renamed=await v.create('Rinominata.md',other.text);other.text='';
 await plugin.daily.moveReferences(other.path,renamed.path);
 assert.ok(daily.text.includes('Rinominata.md#^b'));
 await plugin.onunload();clock='2090-10-11T08:00:00';
 const next=new PluginClass();await next.onload();await next.daily.initialize();
 assert.deepEqual(Array.from(next.state.sessions,s=>s.id),Array.from(ids));
 assert.equal(next.taskSync.totals(renamed.path),1500);assert.equal(next.taskSync.totals(note.path),600);
 assert.equal(next.taskSync.totals(null,'Studio','2090-10-10'),3600);
 await next.onunload();
});

test('retrospective runtime 1.0: daily expansion, editing, reload and deletion',async()=>{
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

test('retrospective runtime 1.0: timer boundary, unobserved slots, rename and rebuild',async()=>{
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

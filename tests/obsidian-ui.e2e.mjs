// Run after npm run build:obsidian. Exercises the real bundle with an Obsidian DOM/API shim.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true});
try {
  const page=await browser.newPage({hasTouch:true,viewport:{width:390,height:844}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.setContent(`<style>
    :root{--font-ui-small:14px;--font-ui-smaller:12px;--background-primary:#fff;--background-secondary:#f5f5f8;--background-modifier-border:#dddde5;--background-modifier-hover:#eaeaf1;--text-normal:#252532;--text-muted:#6c6c80;--text-faint:#9494a3;--text-accent:#6c51cf;--interactive-accent:#7656d9;--text-error:#c03939;--text-warning:#9b6500;--text-success:#258252}
    body{margin:0;font-family:system-ui;color:var(--text-normal);background:var(--background-primary)}
    #view{height:100vh}button,input,select,textarea{font:inherit;border:1px solid var(--background-modifier-border);border-radius:7px;padding:8px;background:var(--background-primary);color:var(--text-normal)}button.mod-cta{background:var(--interactive-accent);color:#fff}label{font-weight:500}svg{width:20px;height:20px}p{line-height:1.5}
  </style><div id="view"></div>`);
  await page.addStyleTag({content:readFileSync('obsidian/styles.css','utf8')});
  await page.evaluate(()=>{
    const ep=HTMLElement.prototype;
    ep.createEl=function(tag,opts={}){
      const el=document.createElement(tag);
      if(opts.cls)el.className=opts.cls;
      if(opts.text)el.textContent=opts.text;
      for(const prop of ['value','type','href'])if(opts[prop]!==undefined)el.setAttribute(prop,opts[prop]);
      for(const [key,value]of Object.entries(opts.attr||{}))el.setAttribute(key,value);
      this.append(el);return el;
    };
    ep.createDiv=function(opts){return this.createEl('div',opts)};
    ep.createSpan=function(opts){return this.createEl('span',opts)};
    ep.empty=function(){this.replaceChildren()};
    ep.addClass=function(...names){this.classList.add(...names)};
    ep.hasClass=function(name){return this.classList.contains(name)};
    ep.toggleClass=function(name,yes){this.classList.toggle(name,yes)};
    const leaves=[];
    class Plugin{
      constructor(){this.app={workspace:{getLeavesOfType:()=>leaves,getActiveFile:()=>null,on:(name,handler)=>{(window.workspaceEvents??={})[name]=handler;return {};}}}}
      async loadData(){return null} async saveData(data){this.saved=structuredClone(data)}
      registerMarkdownCodeBlockProcessor(language,processor){(this.processors??={})[language]=processor} registerEvent(){}
      registerView(type,factory){this.factory=factory}
      addSettingTab(){} addCommand(command){(this.commands??={})[command.id]=command;} addRibbonIcon(){} registerInterval(){} registerDomEvent(){}
    }
    class ItemView{constructor(){this.containerEl=document.querySelector('#view');this.containerEl.createDiv();this.containerEl.createDiv()}}
    const setIcon=(el,name)=>{el.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8 12h8M12 8v8"/></svg>';el.dataset.icon=name};
    window.notices=[];
    window.require=()=>({moment:(text,fmt)=>({
      isValid:()=>fmt==='D MMMM YYYY'&&text==='15 novembre 2026',
      format:pattern=>pattern==='D MMMM YYYY'&&text==='2026-11-15'?'15 novembre 2026':text==='15 novembre 2026'?'2026-11-15':text
    }),Plugin,ItemView,MarkdownRenderChild:class{constructor(el){this.containerEl=el}},Modal:class{constructor(app){this.app=app;this.contentEl=document.createElement("div")}open(){document.body.append(this.contentEl);this.onOpen()}close(){this.onClose();this.contentEl.remove()}},PluginSettingTab:class{},Setting:class{},Platform:{isMobile:true},setIcon,Notice:class{constructor(message){window.notices.push(message)}}});
    window.module={exports:{}};
    window.mount=async()=>{const plugin=new module.exports.default();
      const files=new Map();
      plugin.app.vault={getName:()=>'Test ordinario',getAbstractFileByPath:path=>files.get(path),read:async f=>f.text,
        process:async(f,edit)=>{f.text=edit(f.text);},create:async(path,text)=>{
          const f={path,basename:path.split('/').at(-1).slice(0,-3),extension:'md',text}; files.set(path,f); return f;}};
      await plugin.onload();const view=plugin.factory({});leaves.push({view});await view.onOpen();window.plugin=plugin;window.view=view;};
  });
  const pilot=process.env.TEMPVS_PILOT_TEST==='1';
  const legacy=process.env.TEMPVS_LEGACY_UI==='1';
  const code=legacy?await (await import('./historical-build.mjs')).historicalCode(pilot):readFileSync('obsidian/dist/main.js','utf8');
  await page.addScriptTag({content:code});
  await page.evaluate(value=>{window.tempvsPilotTest=value;},pilot);
  await page.evaluate(()=>window.mount());
  await page.evaluate(()=>{
    plugin.breakSettings.enabled=false;
    const files=new Map();
    const vault=plugin.app.vault;
    const create=vault.create;
    vault.create=async(path,text)=>{const file=await create(path,text);files.set(path,file);return file;};
    vault.getMarkdownFiles=()=>[...files.values()];
    plugin.app.metadataCache={getFileCache:()=>({headings:[],listItems:[]}),getFirstLinkpathDest:target=>vault.getAbstractFileByPath(target.replace(/\.md$/,'')+'.md')};
    plugin.app.workspace.openLinkText=async(...args)=>{window.openedResource=args;};
  });

  if(process.env.TEMPVS_ROUTINE_TEST==='1'){
    await page.evaluate(async()=>{
      const RealDate=Date;
      let time=+new RealDate('2099-11-06T08:59:59');
      window.Date=class extends RealDate{
        constructor(...args){super(...(args.length?args:[time]));}
        static now(){return time;}
      };
      plugin.app.internalPlugins={getPluginById:()=>({instance:{options:{folder:'Daily'}}})};
      const vault=plugin.app.vault;
      await vault.create('Studio.md','## Prova\n~~~tempvs-routine\n2m Lettura\n1m Elaborazione\n3m Ripasso a voce\n~~~\n- [ ] Checkbox');
      const file=await vault.create('Daily/2099-11-06.md','~~~TEMPVS\n@Studio = 1h\n+09:00 [[Studio#Prova]]\n+09:06 10m! (10m)\n~~~');
      window.dailyNote=file;
      window.tickRoutine=async ms=>{
        time+=ms;
        plugin.record();
        await plugin.routines.pending;
        plugin.refresh(true);
      };
      await plugin.daily.syncFile(file.path,{force:true});
      view.selectDay('2099-11-06');
      plugin.refresh(true);
    });
    const card=page.locator('.tempvs-routine-checklist').first();
    const check=async expected=>{
      await page.waitForFunction(states=>{
        const list=document.querySelector('.tempvs-routine-checklist');
        const items=Array.from(list?.children??[],el=>el.dataset.state);
        return JSON.stringify(items)===JSON.stringify(states);
      },expected,{timeout:2500});
      assert.deepEqual(await card.locator('.tempvs-routine-label').allTextContents(),['Lettura','Elaborazione','Ripasso a voce']);
    };
    const source=()=>page.evaluate(()=>plugin.app.vault.getAbstractFileByPath('Studio.md').text);
    const original=await source();
    await check(['pending','pending','pending']);
    await page.evaluate(()=>tickRoutine(1000));
    const sequence=page.locator('.tempvs-task-sequence');
    await sequence.getByText('Lettura',{exact:true}).waitFor({timeout:3000});
    await check(['active','pending','pending']);
    await page.evaluate(()=>tickRoutine(40000));
    assert.equal(await page.locator('.tempvs-clock').first().textContent(),'01:20');
    await page.locator('.tempvs-pause-button').first().click();
    await page.evaluate(async()=>{await plugin.routines.pending;await tickRoutine(180000);});
    await check(['paused','pending','pending']);
    assert.equal(await page.locator('.tempvs-clock').first().textContent(),'01:20');
    await page.locator('.tempvs-pause-button').first().click();
    await page.evaluate(async()=>{await plugin.routines.pending;await tickRoutine(5000);});
    await sequence.getByRole('button',{name:'Completa',exact:true}).click();
    await sequence.getByText('Elaborazione',{exact:true}).waitFor({timeout:3000});
    await check(['done','active','pending']);
    await page.evaluate(()=>tickRoutine(3000));
    await sequence.getByRole('button',{name:'Avanti',exact:true}).click();
    await sequence.getByText('Ripasso a voce',{exact:true}).waitFor({timeout:3000});
    await check(['done','interrupted','active']);
    await page.evaluate(()=>tickRoutine(180000));
    await check(['done','interrupted','done']);
    // TEMPVS can append a separate estimate ledger to this note.
    assert.equal((await source()).split('\n\n')[0],original);
    assert.deepEqual(await card.locator('small').allTextContents().then(lines=>lines.map(l=>l.split(' · ')[0])),
      ['completata in anticipo','interrotta','completata']);
    await page.evaluate(async()=>{await plugin.daily.syncFile(dailyNote.path,{force:true});plugin.refresh(true);});
    await check(['done','interrupted','done']);
    const result=await page.evaluate(()=>({time:dailyNote.text,alerts:window.notices,steps:plugin.state.history.find(r=>r.nativeRoutine).nativeRoutine.results}));
    assert.deepEqual(result.steps.map(r=>r.ms),[45000,3000,180000]);
    assert.match(result.time,/done=228s/);
    assert.match(result.time,/\+09:09 10m!/);
    assert.deepEqual(errors,[]);
    console.log('Routine DOM and protected daily writes passed',result.alerts);

  }else if(pilot&&legacy){
    await page.evaluate(async()=>{
      if(plugin.taskSync.candidateTaskGrammar!==true)throw Error('Pilot task reader inactive');
      const vault=plugin.app.vault;
      await vault.create('Nota.md','# Nota');
      window.pilotDaily=await vault.create('2099-11-06.md','~~~TEMPVS\n@Studio = 3h\n+09:00 1h [[Nota]]\n~~~');
      await plugin.daily.syncFile(pilotDaily.path);
      const root=document.body.createDiv({cls:'pilot-daily'});
      plugin.processors.TEMPVS('',root,{sourcePath:pilotDaily.path,getSectionInfo:()=>({lineStart:0}),addChild:child=>child.onload()});
    });
    await page.waitForFunction(()=>plugin.state.history.filter(r=>r.registerDay==='2099-11-06').length===2);
    assert.deepEqual(await page.evaluate(()=>plugin.state.history.filter(r=>r.registerDay==='2099-11-06').map(r=>r.minutes)),[30,30]);
    const daily=page.locator('.pilot-daily');
    await daily.getByRole('button',{name:'Prova sintassi TEMPVS'}).click();
    const modal=page.locator('.tempvs-text-preview');
    await modal.getByRole('textbox',{name:'Testo TEMPVS di prova'}).fill('@Studio = 1h\n+09:00 1h (30m) [[Nota]]');
    await modal.getByRole('button',{name:'Verifica sintassi'}).click();
    assert.match(await modal.locator('summary').textContent(),/2 sessioni/);
    await modal.getByRole('button',{name:'Chiudi anteprima'}).click();
    await page.evaluate(async()=>{
      window.pilotNote=await plugin.app.vault.create('PilotTask.md','- [ ] Routine ⌚️40m! @Studio 🔁 every day ^pilot-task');
      await plugin.commands['plan-task-at-cursor'].editorCallback({getValue:()=>pilotNote.text,getCursor:()=>({line:0,ch:0})},{file:pilotNote});
    });
    await page.getByLabel('Giorno',{exact:true}).fill('2099-11-06');
    await page.getByLabel('Inizio',{exact:true}).fill('15:00');
    await page.getByRole('spinbutton',{name:'Sessioni',exact:true}).fill('2');
    await page.getByRole('button',{name:'Programma nella daily',exact:true}).click();
    await page.waitForFunction(()=>plugin.state.history.filter(r=>r.registerDay==='2099-11-06').length===4);
    assert.deepEqual(await page.evaluate(()=>plugin.state.history.filter(r=>r.registerDay==='2099-11-06').map(r=>r.minutes)),[30,30,30,10]);
    assert.ok(await page.evaluate(()=>pilotNote.text.startsWith('- [ ]')&&plugin.taskSync.candidateTaskGrammar));
    await page.evaluate(()=>{
      plugin.taskSync.index(pilotNote.path,pilotNote.text);
      view.selectDay('2099-11-06');plugin.refresh(true);
      plugin.app.plugins={plugins:{'obsidian-tasks-plugin':{apiV1:{
        executeToggleTaskDoneCommand:(line,path)=>{
          if(path!==pilotNote.path)throw Error('wrong task file');
          return line.replace(/\s+\^pilot-task$/,'')+'\n'+line.replace('[ ]','[x]');
        }
      }}}};
    });
    const taskRows=page.locator('.tempvs-agenda-task');
    await taskRows.first().waitFor();
    assert.equal(await taskRows.count(),2);
    const beforeTaskDone=await page.evaluate(()=>({daily:pilotDaily.text,history:JSON.stringify(plugin.state.history)}));
    await taskRows.first().getByRole('checkbox').click();
    await page.waitForFunction(()=>document.querySelectorAll('.tempvs-agenda-task').length===0&&pilotNote.text.includes('[x]'));
    assert.equal(await page.evaluate(()=>pilotNote.text.split('\n').filter(l=>l.includes('[ ]')).length),1);
    assert.doesNotMatch(await page.evaluate(()=>pilotNote.text.split('\n').find(l=>l.includes('[ ]'))),/tempvs:|\+\d\d:\d\d|\^pilot-task/);
    assert.deepEqual(await page.evaluate(()=>({daily:pilotDaily.text,history:JSON.stringify(plugin.state.history)})),beforeTaskDone);
    assert.deepEqual(errors,[]);
    await page.evaluate(async()=>{
      const v=plugin.app.vault;
      window.resourceNote=await v.create('Risorsa.md','- [ ] Lettura ⌚️30m\n- [ ] Plain');
      plugin.taskSync.index(resourceNote.path,resourceNote.text);
      plugin.app.plugins.plugins['obsidian-tasks-plugin'].apiV1.queryTasks=query=>{
        const entry={path:resourceNote.path,lineNumber:0,originalMarkdown:resourceNote.text.split('\n')[0],status:{type:'TODO'},id:'',dependsOn:[]};
        return query.endsWith('sort by priority')||query.endsWith('not done')?[entry]:[];
      };
      window.resourceDaily=await v.create('2099-11-07.md','~~~TEMPVS\n@Studio = 1h\n+18:00 30m [[Risorsa]]\n~~~');
      await plugin.daily.syncFile(resourceDaily.path);view.selectDay('2099-11-07');plugin.refresh(true);
    });
    const panel=page.locator('.tempvs-resource-task-panel');
    await panel.waitFor();await panel.locator('summary').first().click();
    await panel.getByText('Lettura',{exact:true}).waitFor();
    assert.equal(await panel.getByText('Plain',{exact:true}).count(),0);
    assert.equal(await page.locator('.tempvs-agenda-task').count(),0);
    assert.match(await panel.textContent(),/Stima residua/);
    assert.doesNotMatch(await page.evaluate(()=>resourceDaily.text),/tempvs-tasks:|#\^/);
    // UI-CP-N17: external completion and reopening refresh the visible card.
    await page.evaluate(()=>{
      // Reindexing can swap days. Preserve order within each day and every credit.
      const byDay=(a,b)=>a.date.localeCompare(b.date);
      window.resourceSnapshot=()=>({
        daily:resourceDaily.text,
        history:JSON.stringify([...plugin.state.history].sort(byDay)),
        sessions:JSON.stringify([...plugin.state.sessions].sort(byDay).map(
          ({id,start,end,minutes,continuous,breakEnabled,actualSeconds})=>
            ({id,start,end,minutes,continuous,breakEnabled,actualSeconds})
        ))
      });
    });
    const beforeResourceRoundTrip=await page.evaluate(()=>resourceSnapshot());
    await page.evaluate(async()=>{
      plugin.app.plugins.plugins['obsidian-tasks-plugin'].apiV1.queryTasks=query=>{
        const line=resourceNote.text.split('\n')[0],done=line.includes('[x]');
        const entry={path:resourceNote.path,lineNumber:0,originalMarkdown:line,status:{type:done?'DONE':'TODO'},id:'',dependsOn:[]};
        return query.endsWith('sort by priority')||query.endsWith('not done')&&!done?[entry]:[];
      };
      resourceNote.text=resourceNote.text.replace('[ ]','[x]');
      await plugin.daily.syncFile(resourceNote.path);
    });
    const summary=page.locator('.tempvs-timer-task-summary');
    await summary.getByText(/Lettura.*completata/).waitFor();
    await page.evaluate(async()=>{
      resourceNote.text=resourceNote.text.replace('[x]','[ ]').replace('Lettura','Lettura '+('titolo molto lungo '.repeat(18)).trim());
      await plugin.daily.syncFile(resourceNote.path);
    });
    await summary.getByText(/Lettura.*titolo molto lungo/).waitFor();
    assert.doesNotMatch(await summary.textContent(),/completata/);
    await page.setViewportSize({width:320,height:750});
    assert.ok(await summary.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Long task title must wrap');
    // UI-CP-N18: task display changes leave the daily, schedule and ledger intact.
    assert.deepEqual(await page.evaluate(()=>resourceSnapshot()),beforeResourceRoundTrip);
    assert.deepEqual(errors,[]);
    // Exercise the heading controls in the actual Timer view on a narrow e-ink screen.
    await page.evaluate(()=>{
      const now=Date.now();
      window.headingFixture={id:'ui-heading',area:'Studio',linkedNotes:[{path:'Storia#Rivoluzione'}],
        timerStartedAt:now-600000,timerEndsAt:now+3000000};
      window.observation={phase:{kind:'work',label:'Concentrazione'},current:{path:'Storia#^a',label:'Lettura',seconds:600},
        next:[{path:'Storia#^b',label:'Elaborazione',seconds:1200}],elapsed:600,remaining:0,overrun:0,awaiting:true,
        elapsedSeconds:600,plannedSeconds:3600,forecastEnd:now+3000000,plannedEnd:now+3000000};
      plugin.active=()=>headingFixture;
      plugin.headingTimerView=()=>observation;
      plugin.taskClock=()=>observation.awaiting?'00:00':'+00:01';
      plugin.headingTimerAction=(action,id)=>{
        (window.clickedHeadingActions??=[]).push([action,id]);
        if(action==='continue'){observation.awaiting=false;observation.hold=true;observation.elapsed++;}
        view.update();
      };
      Object.defineProperty(plugin,'eink',{value:true,configurable:true});
      view.update();
    });
    const timer=page.locator('.tempvs-timer');
    assert.equal(await timer.getAttribute('data-style'),'digits');
    assert.match(await timer.textContent(),/Storia › Rivoluzione/);
    assert.match(await timer.textContent(),/Tempo trascorso 10:00/);
    assert.match(await timer.textContent(),/Elaborazione \(20 min\)/);
    assert.equal(await timer.getByRole('button',{name:'Completa',exact:true}).isVisible(),false);
    assert.equal(await timer.getByRole('button',{name:'Avanti'}).isVisible(),true);
    await timer.getByRole('button',{name:'Prosegui'}).click();
    assert.equal(await timer.locator('.tempvs-clock').textContent(),'+00:01');
    await timer.getByRole('button',{name:'Avanti'}).click();
    assert.deepEqual(await page.evaluate(()=>clickedHeadingActions),[['continue','Storia#^a'],['next','Storia#^a']]);
    assert.ok(await page.getByRole('button',{name:'Sospendi',exact:true}).isVisible());
    assert.deepEqual(errors,[]);
    console.log('Pilot bundle: default daily sync, D004 text preview, D005/Q07 task command passed.');
  }else{
  await page.getByRole('button',{name:'+ Nuova sessione',exact:true}).click();
  await page.getByRole('button',{name:'15 min',exact:true}).click();
  assert.equal(await page.getByLabel('Durata totale in minuti').inputValue(),'15');
  await page.getByRole('button',{name:'Avvia',exact:true}).click();
  await page.waitForFunction(()=>plugin.state.sessions.length===1);
  for(const style of ['digits','ring','bar']){
    await page.evaluate(style=>{plugin.timerStyle=style;view.update();},style);
    assert.equal(await page.locator('.tempvs-timer').getAttribute('data-style'),style);
  }
  await page.getByRole('button',{name:'Pausa',exact:true}).click();
  await page.waitForFunction(()=>plugin.active()?.paused);
  await page.getByRole('button',{name:'Riprendi',exact:true}).click();
  await page.waitForFunction(()=>!plugin.active()?.paused);
  await page.getByRole('button',{name:'Concludi',exact:true}).click();
  await page.waitForFunction(()=>plugin.state.sessions.some(s=>s.completed));
  assert.ok(await page.evaluate(()=>plugin.app.vault.getMarkdownFiles().some(f=>f.text.includes('done'))));
  await page.evaluate(async()=>{
    const vault=plugin.app.vault;
    const daily=await vault.create('2099-11-06.md','~~~TEMPVS\n@Studio = 3h\n+10:00 1h\n+ 30m\n@Lavoro = 1h\n+14:00 30m\n~~~');
    window.testDaily=daily;
    window.testNote=await vault.create('Lettura.md','~~~TEMPVS\nT: 7h @Studio\n~~~');
    const render=(file,cls)=>{
      const root=document.body.createDiv({cls});
      plugin.processors.TEMPVS('',root,{sourcePath:file.path,getSectionInfo:()=>({lineStart:0}),addChild:child=>child.onload()});
    };
    await plugin.daily.syncFile(daily.path);render(daily,'daily-container');render(testNote,'estimate-container');
    view.selectDay('2099-11-06');plugin.refresh(true);
  });
  await page.waitForFunction(()=>plugin.state.history.filter(r=>r.registerDay==='2099-11-06').length===4);
  const daily=page.locator('.daily-container');
  await daily.locator('.tempvs-area-summary').first().waitFor();
  assert.equal(await daily.locator('.tempvs-area-summary[open]').count(),0);
  assert.match(await daily.locator('.tempvs-area-summary').first().textContent(),/Budget 3 h.*Programmato 1 h 30 min.*3 sessioni.*Residuo 1 h 30 min/s);
  const dailyBefore=await page.evaluate(()=>({text:testDaily.text,history:JSON.stringify(plugin.state.history)}));
  await daily.locator('.tempvs-area-summary').first().locator('summary').click();
  assert.equal(await daily.locator('.tempvs-area-summary[open]').count(),1);
  assert.ok(await daily.locator('.tempvs-summary-slot').first().isVisible());
  await daily.locator('.tempvs-area-summary').first().locator('summary').click();
  assert.deepEqual(await page.evaluate(()=>({text:testDaily.text,history:JSON.stringify(plugin.state.history)})),dailyBefore);
  await daily.locator('.tempvs-register-source > summary').click();
  await daily.locator('code').waitFor();
  assert.match(await daily.textContent(),/Pianificata/);
  assert.ok(await daily.locator('.tempvs-syntax-time').count()>0);
  assert.match(await page.locator('.estimate-container').textContent(),/Stima 7 h/);
  await page.evaluate(async()=>{
    const first=plugin.state.history.find(r=>r.registerDay==='2099-11-06'&&r.start==='10:00');
    await plugin.daily.completeSessions(new Map([[first.sessionId,1800]]));
    testDaily.text=testDaily.text.replace('done','done [[Lettura|Leggi]]');
    await plugin.daily.syncFile(testDaily.path);plugin.refresh(true);
  });
  await daily.locator('.tempvs-register-source').getByRole('link',{name:'Leggi'}).waitFor();
  await daily.locator('.tempvs-register-source').getByRole('link',{name:'Leggi'}).click();
  assert.deepEqual(await page.evaluate(()=>openedResource),['Lettura','2099-11-06.md',false]);
  await page.waitForFunction(()=>document.querySelector('.estimate-container')?.textContent.includes('Consuntivo automatico'));
  assert.match(await page.locator('.estimate-container').textContent(),/30 min/);
  assert.match(await page.evaluate(()=>testNote.text),/T: 7h @Studio\nC: 30m @Studio/);
  assert.match(await page.locator('.tempvs-sessions').textContent(),/Leggi/);
  for(const width of [280,390,768]){
    await page.setViewportSize({width,height:900});
    assert(await page.evaluate(()=>document.querySelector('.tempvs-root').scrollWidth<=document.querySelector('.tempvs-root').clientWidth),'panel overflow '+width);
    assert(await daily.evaluate(el=>el.scrollWidth<=el.clientWidth),'daily overflow '+width);
  }
  await page.evaluate(async()=>{
    const root=document.body.createDiv({cls:'invalid-daily-container'});
    const file=await plugin.app.vault.create('2099-11-08.md','~~~TEMPVS\n@Studio = 5h\n+25:75 2h\n+\n+09:0030m\n~~~');
    try{await plugin.daily.syncFile(file.path);}catch{}
    plugin.processors.TEMPVS('',root,{sourcePath:file.path,getSectionInfo:()=>({lineStart:0}),addChild:child=>child.onload()});
  });
  const invalidDaily=page.locator('.invalid-daily-container');
  await invalidDaily.locator('[role=alert]').waitFor();
  const diagnostics=await invalidDaily.locator('[role=alert]').textContent();
  assert.match(diagnostics,/Riga 2, colonna 1 · DAILY_ROW/);
  assert.match(diagnostics,/Riga 3, colonna 1 · DAILY_ROW · Incompleta/);
  assert.equal(await invalidDaily.locator('.tempvs-area-summary').count(),0);
  assert.equal(await invalidDaily.locator('.tempvs-register-source[open]').count(),0);
  const suggested=invalidDaily.locator('.tempvs-diagnostic-suggestion');
  assert.equal(await suggested.locator('code').textContent(),'+09:00 30m');
  const beforeCopy=await page.evaluate(()=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{globalThis.copiedTempvsRow=text;}}});
    const file=plugin.app.vault.getAbstractFileByPath('2099-11-08.md');
    return {text:file.text,history:JSON.stringify(plugin.state.history),sessions:JSON.stringify(plugin.state.sessions)};
  });
  await suggested.getByRole('button',{name:'Copia riga corretta'}).click();
  assert.equal(await page.evaluate(()=>globalThis.copiedTempvsRow),'+09:00 30m');
  assert.deepEqual(await page.evaluate(()=>{
    const file=plugin.app.vault.getAbstractFileByPath('2099-11-08.md');
    return {text:file.text,history:JSON.stringify(plugin.state.history),sessions:JSON.stringify(plugin.state.sessions)};
  }),beforeCopy);
  await page.evaluate(()=>{delete navigator.clipboard;delete globalThis.copiedTempvsRow;});
  console.log('Canonical whitespace suggestion: explicit copy, daily and archive unchanged.');

  await invalidDaily.getByRole('button',{name:'Prova sintassi TEMPVS'}).click();
  const textPreview=page.locator('.tempvs-text-preview');
  assert.match(await textPreview.locator('[role=alert]').textContent(),/DAILY_ROW/);
  const draft=textPreview.getByRole('textbox',{name:'Testo TEMPVS di prova'});
  await draft.fill('@Studio = 2h\n+23:30 1h30m (40m)\n+09:00 30m done=1799s');
  assert.equal(await textPreview.locator('.tempvs-text-preview-result').textContent(),'');
  await textPreview.getByRole('button',{name:'Verifica sintassi'}).click();
  assert.match(await textPreview.locator('summary').textContent(),/4 sessioni.*Programmato 1 h 30 min.*Consuntivo dichiarato 29 min 59 s.*Residuo 0 min/);
  await textPreview.locator('summary').click();
  assert.match(await textPreview.textContent(),/00:10 \(\+1g\).*40 min/);
  await draft.fill('@Studio = 1h\n+99:00 30m\n+');
  await textPreview.getByRole('button',{name:'Verifica sintassi'}).click();
  assert.equal(await textPreview.locator('summary').count(),0);
  assert.match(await textPreview.locator('[role=alert]').textContent(),/Riga 3, colonna 1 · DAILY_ROW · Incompleta/);
  await textPreview.getByRole('button',{name:'Chiudi anteprima'}).click();
  assert.equal(await textPreview.count(),0);
  assert.deepEqual(await page.evaluate(()=>{
    const file=plugin.app.vault.getAbstractFileByPath('2099-11-08.md');
    return {text:file.text,history:JSON.stringify(plugin.state.history),sessions:JSON.stringify(plugin.state.sessions)};
  }),beforeCopy);
  console.log('Canonical draft preview: totals, midnight, diagnostics, stale results and archive unchanged.');

  console.log('D007 daily summary: closed areas, exact totals, read-only disclosure and visible invalid row passed.');
  await page.evaluate(()=>plugin.commands['parser-guide'].callback());
  await page.locator('.tempvs-parser-guide').getByText('Sessione conclusa',{exact:true}).click();
  assert.match(await page.locator('.tempvs-parser-guide details[open]').textContent(),/done/);
  const guide=page.locator('.tempvs-parser-guide');
  if(!legacy){
    await guide.getByRole('heading',{name:'File e routine native',exact:true}).waitFor({timeout:3000});
    assert.match(await guide.textContent(),/tempvs-routine/);
    assert.match(await guide.textContent(),/Studio#Lettura/);
    assert.match(await guide.textContent(),/Avanti interrompe, Completa chiude in anticipo/);
    assert.doesNotMatch(code,/obsidian-tasks-plugin|plan-task-at-cursor/);
    assert.equal(await page.evaluate(()=>Boolean(plugin.taskSync||plugin.commands['plan-task-at-cursor'])),false);
    console.log('Native guide, daily and timer without individual task commands passed.');
  }else{
  for(const heading of ['Daily · sintassi ordinaria','Task Markdown · sintassi ordinaria','Grammatica candidata · non ancora attivata','Precisione · aggiornamento coordinato necessario'])assert.equal(await guide.getByRole('heading',{name:heading,exact:true}).count(),1);
  await guide.getByText('Riferimenti · lettura ordinaria',{exact:true}).click();
  assert.match(await guide.locator('details[open]').filter({hasText:'Riferimenti · lettura ordinaria'}).textContent(),/una sola sessione/);
  await guide.getByText('Riferimenti · candidato D004/D006',{exact:true}).click();
  assert.match(await guide.locator('details[open]').filter({hasText:'Riferimenti · candidato D004/D006'}).textContent(),/Solo profilo candidato/);
  await guide.getByText('Sessione precisa · Q09',{exact:true}).click();
  assert.match(await guide.locator('details[open]').filter({hasText:'Sessione precisa · Q09'}).textContent(),/1\.2\.0 non supporta/);
  console.log('Parser guide: ordinary, candidate and coordinated examples remain distinct.');

  // Exercise the command registered by the real plugin bundle, without a second bundle.
  assert.ok(code.includes('Programma nella daily'));
  await page.evaluate(async()=>{
    const RealDate=Date;window.fixtureClock=+new RealDate('2099-11-05T14:00:00');
    window.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[window.fixtureClock]));}static now(){return window.fixtureClock;}};
    const vault=plugin.app.vault;
    window.candidateDaily=await vault.create('2099-11-05.md','~~~TEMPVS\n@Studio = 2h\n~~~');
    await plugin.daily.syncFile(candidateDaily.path);
    window.candidateNote=await vault.create('ClickCandidate.md','- [ ] Lettura ⌚️40m @Studio ^click-test');
    plugin.taskSync.candidateTaskGrammar=true;
    window.openCursorTask=(file,line=0,text=file.text)=>plugin.commands['plan-task-at-cursor'].editorCallback({getValue:()=>text,getCursor:()=>({line,ch:0})},{file});
    const invalid=await vault.create('InvalidCursorTask.md','~~~md\n- [ ] Esempio ⌚️1x30m @Studio\n~~~\n- [x] Conclusa ⌚️1x30m @Studio\n- [ ] Senza stima');
    await openCursorTask(invalid,1);
    await openCursorTask(invalid,3);
    await openCursorTask(invalid,4);
    await openCursorTask(candidateNote,0,'- [ ] testo non salvato');
    if(invalid.text.includes(' ^'))throw Error('Invalid command mutated a task');
  });
  assert.equal(await page.getByRole('button',{name:'Programma nella daily',exact:true}).count(),0);
  await page.evaluate(()=>openCursorTask(candidateNote));
  await page.getByRole('button',{name:'Programma nella daily',exact:true}).waitFor();
  await page.getByLabel('Giorno',{exact:true}).fill('2099-11-05');
  await page.getByLabel('Inizio',{exact:true}).fill('15:00');
  await page.getByRole('button',{name:'Programma nella daily',exact:true}).click();
  await page.waitForFunction(()=>plugin.state.history.some(r=>r.registerDay==='2099-11-05'&&r.start==='15:00'&&r.minutes===30));
  await page.getByRole('button',{name:'Programma nella daily',exact:true}).waitFor({state:'detached'});
  await page.evaluate(async()=>{
    const first=plugin.state.sessions.find(s=>s.date==='2099-11-05'&&s.start==='15:00');
    window.firstCandidateId=first.id;window.fixtureClock=+new Date('2099-11-05T18:00:12.345');
    plugin.record=()=>{};
    Object.assign(first,{finished:true,actualSeconds:1500,actualSource:'timer'});
    await plugin.daily.completeSessions(new Map([[first.id,1800]]));
  });
  await page.evaluate(()=>openCursorTask(candidateNote));
  await page.getByRole('button',{name:'Avvia timer adesso',exact:true}).click();
  try{
    await page.waitForFunction(()=>plugin.state.history.some(r=>r.registerDay==='2099-11-05'&&r.start==='18:00:12'&&r.minutes===10),undefined,{timeout:6000});
  }catch(error){
    console.log('Ordinary task command failure context:',JSON.stringify(await page.evaluate(()=>({
      notices:window.notices.slice(-12),clock:new Date().toISOString(),task:candidateNote.text,daily:candidateDaily.text,
      rows:plugin.state.history.filter(r=>r.registerDay==='2099-11-05'),
      sessions:plugin.state.sessions.filter(s=>s.date==='2099-11-05'),
      taskStats:plugin.taskSync.stats(plugin.taskSync.index(candidateNote.path,candidateNote.text)[0]),
      button:[...document.querySelectorAll('button')].find(b=>b.textContent==='Avvia timer adesso')?.outerHTML
    }))));
    throw error;
  }
  await page.getByRole('button',{name:'Avvia timer adesso',exact:true}).waitFor({state:'detached'});
  assert.deepEqual(await page.evaluate(()=>{
    const r=plugin.state.history.find(r=>r.registerDay==='2099-11-05'&&r.start==='18:00:12');
    const s=plugin.state.sessions.find(s=>s.id===r.sessionId);
    return {duration:r.minutes,link:r.linkedNotes[0].path,precise:+new Date(s.timerStartedAt)===window.fixtureClock,prior:plugin.state.sessions.find(s=>s.id===firstCandidateId).actualSeconds,open:candidateNote.text.startsWith('- [ ]'),written:candidateDaily.text.includes('tempvs-start:12345')};
  }),{duration:10,link:'ClickCandidate.md#^click-test',precise:true,prior:1500,open:true,written:true});
  console.log('Ordinary task command: real browser clicks schedule and start the remaining slot.');

  // Explicit syntax with candidate flag off. The modal itself must not
  // identify a task before a valid action, and a visible break must block
  // the command even when invoked directly via the command API.
  await page.evaluate(async()=>{
    plugin.taskSync.candidateTaskGrammar=false;
    window.fixtureClock=+new Date('2099-11-07T14:00:12.345');
    window.oldDaily=await plugin.app.vault.create('2099-11-07.md','~~~TEMPVS\nStudio +16:00-17:00 -30m\n~~~');
    await plugin.daily.syncFile(oldDaily.path);
    window.explicitNote=await plugin.app.vault.create('ExplicitCursor.md','- [ ] Lettura ⌚️2x30m @Studio');
    window.oldSnapshot={note:explicitNote.text,daily:oldDaily.text,history:JSON.stringify(plugin.state.history)};
    Object.defineProperty(plugin.breakOverlay,'visible',{configurable:true,get:()=>true});
    try{await openCursorTask(explicitNote);}finally{delete plugin.breakOverlay.visible;}
  });
  assert.equal(await page.getByRole('button',{name:'Programma nella daily',exact:true}).count(),0);
  assert.ok(await page.evaluate(()=>window.notices.some(n=>/pausa immersiva/.test(n))));
  await page.evaluate(()=>openCursorTask(explicitNote));
  await page.getByRole('button',{name:'Avvia timer adesso',exact:true}).waitFor();
  assert.ok(await page.evaluate(()=>explicitNote.text===oldSnapshot.note));
  await page.getByRole('button',{name:'Avvia timer adesso',exact:true}).click();
  await page.waitForFunction(()=>window.notices.some(n=>/blocco giornaliero per aree/.test(n)));
  assert.ok(await page.evaluate(()=>explicitNote.text===oldSnapshot.note&&oldDaily.text===oldSnapshot.daily&&JSON.stringify(plugin.state.history)===oldSnapshot.history));
  console.log('Q10 contextual command: explicit task, immersive visibility guard and historical source rejection without writes passed.');

  }
  assert.deepEqual(errors,[]);
  console.log('Obsidian 1.1 actual bundle UI: timer, controls, daily, retrospective links, independent ledger, guide and responsive layout passed.');
  }
} finally { await browser.close(); }

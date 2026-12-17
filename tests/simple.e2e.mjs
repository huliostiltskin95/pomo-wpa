import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true});
// A fresh context can be claimed by the service worker after the UI becomes
// interactive. simple.js deliberately reloads on controllerchange. Start UI
// assertions only in a document that was controlled from its initial script;
// waiting for controller alone can race the ensuing navigation.
async function openControlledApp(page){
  await page.addInitScript(()=>{window.__tempoControlledAtDocumentStart=Boolean(navigator.serviceWorker?.controller);});
  await page.goto('http://127.0.0.1:8123/');
  await page.waitForFunction(()=>window.__tempoControlledAtDocumentStart===true&&typeof document.querySelector('[data-page="sessions"]')?.onclick==='function',null,{timeout:30000});
}
try {
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await openControlledApp(page);
  await page.getByRole('button',{name:'Pianifica',exact:true}).click();
  await page.getByRole('button',{name:/Nuova sessione/}).click();
  await page.locator('.planner-open-quick').click();
  await page.locator('#quick-date').fill('2099-11-06');
  await page.locator('#quick').fill('Studio @45m +08:30\nStudio @2h +14:00 -60m');
  await page.locator('#planner-import').click();
  // An untouched initial row is replaced by the imported batch.
  assert.equal(await page.locator('#planner-rows tr').count(),2);
  assert.equal(await page.locator('[data-field="mode"]').last().inputValue(),'cycle');
  assert.equal(await page.locator('[data-field="cycle"]').last().inputValue(),'60');
  await page.locator('#prepare-plan').click();
  assert.match(await page.locator('#proposal-list').innerText(),/Studio/);
  // Invalid imports cannot change the existing rows, preview or saved archive.
  const beforeImport=await page.evaluate(()=>localStorage.getItem('tempo-pomodoro-v2'));
  const invalidBatch='Studio @30m +11:00\nStudio @0m\nStudio @1h +09:00 +10:00';
  await page.locator('#quick').fill(invalidBatch);
  await page.locator('#planner-import').click();
  assert.equal(await page.locator('#planner-rows tr').count(),2);
  assert.equal(await page.locator('#quick').inputValue(),invalidBatch);
  assert.match(await page.locator('#toast').textContent(),/Riga 2:.*Riga 3:/);
  assert.equal(await page.locator('#proposal').isVisible(),true);
  assert.equal(await page.evaluate(()=>localStorage.getItem('tempo-pomodoro-v2')),beforeImport);
  // A real table edit must invalidate the preview before saving.
  await page.locator('[data-field="minutes"]').first().fill('46');
  assert.equal(await page.locator('#proposal').isVisible(),false);
  await page.locator('[data-field="minutes"]').first().fill('45');
  await page.locator('#prepare-plan').click();
  assert.equal(await page.locator('#proposal').isVisible(),true);
  await page.locator('#confirm-plan').click();
  await page.locator('#session-date').fill('2099-11-06');
  assert.match(await page.locator('#session-list').innerText(),/Studio/);
  await page.getByRole('button',{name:'Timer',exact:true}).click();
  await page.locator('#instant-minutes').fill('45');
  assert.match(await page.locator('#instant-end-time').innerText(),/\d{2}:\d{2}/);
  await page.getByRole('button',{name:'Inizia ora',exact:true}).click();
  assert.equal(await page.locator('#session-deadline').isVisible(),true);
  assert.equal(await page.getByRole('button',{name:'Pausa',exact:true}).isVisible(),true);
  await page.getByRole('button',{name:'Pausa',exact:true}).click();
  await page.getByRole('button',{name:'Riprendi',exact:true}).click();
  await page.getByRole('button',{name:'Concludi',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Inizia ora',exact:true}).isVisible(),true);
  await page.reload();
  const archive=await page.evaluate(()=>JSON.parse(localStorage.getItem('tempo-pomodoro-v2')));
  assert.ok(archive.sessions.some(s=>s.date==='2099-11-06'));
  assert.ok(archive.sessions.some(s=>s.finished));
  assert.ok(archive.sessions.some(s=>s.start==='14:00'&&s.end==='16:00'&&s.workMinutes===50&&s.cycleMinutes===60));
  // Switching a gross-cycle session to a custom final pause must remain loadable.
  await page.getByRole('button',{name:'Pianifica',exact:true}).click();
  await page.locator('#session-date').fill('2099-11-06');
  await page.locator('[data-edit-pause]').last().click();
  await page.getByRole('checkbox',{name:'Usa i cicli automatici'}).uncheck();
  await page.getByLabel('Pausa finale (minuti)').fill('5');
  await page.locator('.edit-dialog').getByRole('button',{name:'Conferma',exact:true}).click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('tempo-pomodoro-v2')).sessions.some(s=>s.start==='14:00'&&s.customBreakMinutes===5));
  await page.reload();
  const edited=await page.evaluate(()=>JSON.parse(localStorage.getItem('tempo-pomodoro-v2')).sessions.find(s=>s.start==='14:00'));
  assert.equal(edited.cycleMinutes,undefined);assert.equal(edited.customBreakMinutes,5);
  await page.waitForFunction(()=>typeof document.querySelector('[data-page="timer"]').onclick==='function');
  await page.getByRole('button',{name:'Timer',exact:true}).click();
  // A cloud metadata quota error must not undo an already committed local archive.
  await page.evaluate(()=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){if(key==='tempo-dropbox-sync-v1')throw Error('simulated sync quota');return original.call(this,key,value);};
  });
  await page.getByRole('button',{name:'Inizia ora',exact:true}).click();
  await page.getByRole('button',{name:'Pausa',exact:true}).click();
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('tempo-pomodoro-v2')));
  assert.ok(saved.sessions.some(s=>s.paused&&!s.finished));
  assert.equal(await page.getByRole('button',{name:'Riprendi',exact:true}).isVisible(),true);
  assert.deepEqual(errors,[]);
  const ratioPage=await browser.newPage();
  await openControlledApp(ratioPage);
  await ratioPage.getByRole('button',{name:'Pianifica',exact:true}).click();
  await ratioPage.getByRole('button',{name:/Nuova sessione/}).click();
  await ratioPage.locator('.planner-open-quick').click();
  await ratioPage.locator('#quick-date').fill('2099-11-07');
  await ratioPage.locator('#quick').fill('Personale +15:00-16:00 -60m\nPersonale +16:00-17:00 -30m\nPersonale +17:00-17:45 -45m');
  await ratioPage.locator('#planner-import').click();
  assert.equal(await ratioPage.locator('#planner-rows tr').count(),4);
  await ratioPage.locator('#prepare-plan').click();
  await ratioPage.locator('#confirm-plan').click();
  const ratios=await ratioPage.evaluate(()=>JSON.parse(localStorage.getItem('tempo-pomodoro-v2')).sessions.filter(s=>s.date==='2099-11-07').map(s=>[s.workMinutes,s.cycleMinutes]));
  assert.deepEqual(ratios,[[50,60],[25,30],[25,30],[37.5,45]]);
  await ratioPage.evaluate(()=>{
    const s=JSON.parse(localStorage.getItem('tempo-pomodoro-v2'));
    const area=s.defaults.simple.areas.find(a=>a.name==='Personale');
    s.defaults.simple.noteEstimates={'note-test':{id:'note-test',path:'Progetto.md',title:'Progetto',vault:'Test',entries:[{areaId:area.id,area:area.name,count:20,minutes:30},{areaId:area.id,area:area.name,count:10,minutes:60}]}};
    localStorage.setItem('tempo-pomodoro-v2',JSON.stringify(s));
  });
  await ratioPage.reload();
  await ratioPage.waitForFunction(()=>document.querySelector('#note-estimates summary'));
  await ratioPage.getByRole('button',{name:'Pianifica',exact:true}).click();
  await ratioPage.locator('#session-date').fill('2099-11-07');
  await ratioPage.locator('#note-estimates summary').click();
  assert.match(await ratioPage.locator('#note-estimates').textContent(),/20 h/);
  await ratioPage.locator('#note-estimates').getByRole('button',{name:'Assegna alle sessioni libere del giorno',exact:true}).click();
  assert.equal(await ratioPage.evaluate(()=>JSON.parse(localStorage.getItem('tempo-pomodoro-v2')).sessions.filter(s=>s.noteEstimateId==='note-test').length),4);
  await ratioPage.getByLabel('Nota della sessione 15:00').selectOption('');
  assert.equal(await ratioPage.evaluate(()=>JSON.parse(localStorage.getItem('tempo-pomodoro-v2')).sessions.filter(s=>s.noteEstimateId==='note-test').length),3);
  await ratioPage.close();
  const noAudio=await browser.newPage();
  await noAudio.addInitScript(()=>{window.AudioContext=undefined;window.webkitAudioContext=undefined;});
  await openControlledApp(noAudio);
  await noAudio.waitForFunction(()=>typeof document.querySelector('#settings-open').onclick==='function');
  await noAudio.locator('#settings-open').click();
  await noAudio.locator('#chime-preview').click();
  assert.match(await noAudio.locator('#chime-status').textContent(),/Audio non disponibile/);
  await noAudio.close();
} finally { await browser.close(); }

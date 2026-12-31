import {mountBreakResourcePicker,confirmBreakResource,breakSessionOptions} from './break-task-picker.js';
import {RoutineControl} from './routine-control.js';
import {routineSteps,measuredMs,routinePreview} from './native-routine.js';
import {orderedResourceNodes} from './resource-task-order.js';
import {activeResource,resourceSequenceTotals,resourceSessionIdentity,resourceSessionSignature,resourceTasksComplete} from './resource-sequence.js';
import {createResourceClock,advanceResourceClock,resourceClockPhase} from './resource-sequence-clock.js';
import {advanceHeadingClock,createHeadingClock,headingClockView,remainingHeadingBudget,selectHeadingSegment} from './heading-clock.js';
import {headingTaskCandidate,planHeadingTasks,identifyHeadingSegment} from './heading-task-plan.js';
const clockPhase=(s,now=new Date())=>s.resourceSequence?resourceClockPhase(s,now):s.headingTimer?headingClockView(s,+now).phase:getPhase(s,now);
const clockKind=s=>clockPhase(s).kind;
import {timerSessionSummary,headingTimerSummary} from './timer-session-summary.js';
import {activateResourceRoutine,routineCandidate} from './resource-routine.js';
import {isResourceSession} from './resource-task-ui.js';
import {DAILY_AUTHORITY} from './pilot-profile.js';
import {intervalsForDay,continuousDuration,continuousDateTime} from './continuous-intervals.js';
import {observeCycleWork} from './cycle-attribution.js';
import {advanceSequence,sequenceView,sequenceHold,sequenceNext,skipCompletedSequence} from './task-sequence.js';
import {extensionNeeded,calendarConflict} from './elastic-timer.js';
import {taskWindows} from './task-agenda.js';
import {membersOf} from './shared-sessions.js';
import {ImmersiveBreak,normalizeBreakSettings} from './immersive-break.js';
import {alternateModal,installAlternate,undoAlternate} from './shared-ui.js';
import {dayRecords,memberEdit,editable,replanSession,liveTask,extendTaskSession} from './session-edit.js';
import {orderControls} from './order-ui.js';
import {ParserGuide} from './parser-guide.js';
import {SplitSessionModal} from './split-modal.js';
import {CalendarImport,calendarRows,calendarAddress} from './google-calendar.js';
import {agendaTotals} from './agenda-totals.js';
import {requestUrl} from 'obsidian';
import {validDay} from './daily-plan.js';
import {syntaxExtension} from './syntax-editor.js';
import {expandRange,preciseClock} from './plain-syntax.js';
import {freeBudgetSessions,readableDuration} from './area-register.js';
import {groupSessions} from './session-notes.js';
import {NoteEstimates} from './note-estimates.js';
import {DailyBlocks} from './daily-blocks.js';
import { Plugin, ItemView, Notice, Platform, PluginSettingTab, Setting, setIcon, Modal } from "obsidian";
import { getActiveSession, getNextSession, getPhase, sessionBounds, hasSessionOverlaps, localDateString, formatTime, durationLabel, mmss } from "../core/tempo-core.js";
import { normalizeArchive, manualSessionEnd, measuredFocus, parseQuick, planSessions, grossCycle } from "../core/tempo-simple.js";
import { confirmTempvs } from "./cloud-adapter.js";
import { TempoAmbientAudio } from "../core/tempo-audio.js";
import { FocusEndChime } from "../core/tempo-chime.js";
import { getAmbientFocusMode } from "../core/tempo-core.js";

const VIEW_TYPE = "tempvs-timer";
const ZERO = () => normalizeArchive({ sessions: [] });
const uuid = () => globalThis.crypto?.randomUUID?.() || String(Date.now()) + "-" + Math.random().toString(36).slice(2);
const minutes = seconds => Math.round(seconds / 60);
const button = (parent, label, action) => {
  const el = parent.createEl("button", { text: label });
  el.addEventListener("click", () => Promise.resolve().then(action).catch(e => new Notice(e.message)));
  return el;
};


const today = () => localDateString();
const shiftDate = (value, change) => {
  const d = new Date(value + "T12:00:00");
  if (Number.isNaN(d.getTime())) return today();
  d.setDate(d.getDate() + change);
  return localDateString(d);
};
const iconButton = (parent, icon, label, action) => {
  const el = parent.createEl("button", { cls:"tempvs-icon-button", attr:{"aria-label":label,"title":label} });
  setIcon(el, icon);
  el.addEventListener("click", () => Promise.resolve().then(action).catch(e => new Notice(e.message)));
  return el;
};
const setPanel = (el, show) => { el.hidden = !show; };
class TempvsView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf); this.plugin = plugin; this.day = today(); this.panel = null; this.creation = "start"; this.panelId="tempvs-"+uuid(); this.planDay=null;
  }
  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return "TEMPVS"; }
  getIcon() { return "timer"; }
  async onOpen() {
    this.draw(); this.loadAllocations();
    if(typeof IntersectionObserver==="function"){
      this.visibilityObserver=new IntersectionObserver(entries=>{
        this.timerVisible=entries.at(-1).isIntersecting;
        this.plugin.updateClock();
        if(this.plugin.eink && this.timerVisible)this.update(true);
      });
      this.visibilityObserver.observe(this.containerEl);
    }
  }
  loadAllocations() {
    this.plugin.daily.loadAllocations(this.day).catch(error=>new Notice(error.message));
  }
  async onClose() {
    this.visibilityObserver?.disconnect();
    this.timerVisible=false;
    this.plugin.updateClock();
  }
  draw() {
    const plugin = this.plugin;
    const root = this.containerEl.children[1];
    root.empty();
    root.addClass("tempvs-root");
    root.toggleClass("tempvs-wide", plugin.layout === "wide");
    const heading = root.createDiv({cls:"tempvs-header"});
    const brand = heading.createDiv({cls:"tempvs-brand"});
    brand.createEl("h3", {text:"TEMPVS"});

    const actions = heading.createDiv({cls:"tempvs-heading-actions"});
    iconButton(actions,"settings","Impostazioni TEMPVS",()=>plugin.openSettings());
    const timer = root.createDiv({cls:"tempvs-timer"});
    timer.createDiv({cls:"tempvs-phase"});
    const face=timer.createDiv({cls:"tempvs-face"});
    face.createDiv({cls:"tempvs-clock"});
    timer.createDiv({cls:"tempvs-area"});
    const progress=face.createDiv({cls:"tempvs-progress",attr:{role:"progressbar","aria-label":"Avanzamento della fase","aria-valuemin":"0","aria-valuemax":"100"}});
    progress.createDiv({cls:"tempvs-progress-fill"});
    timer.createDiv({cls:"tempvs-timer-hint"});
    const sequence=timer.createDiv({cls:"tempvs-task-sequence"});
    sequence.createDiv({cls:"tempvs-sequence-context"});
    sequence.createDiv({cls:"tempvs-sequence-current"});
    sequence.createDiv({cls:"tempvs-sequence-next"});
    sequence.createDiv({cls:"tempvs-sequence-conflict tempvs-daily-warning",attr:{role:"status"}});
    const sequenceActions=sequence.createDiv({cls:"tempvs-controls"});
    button(sequenceActions,"Completa",()=>sequence.dataset.native?plugin.routines.perform(plugin.active(),"complete",Date.now(),sequence.dataset.native):sequence.dataset.resource==="true"?plugin.resourceTaskAction("complete",sequence.dataset.current):plugin.completeCurrentTask(sequence.dataset.current)).addClass("tempvs-sequence-complete");
    button(sequenceActions,"Skip",()=>sequence.dataset.native?plugin.routines.perform(plugin.active(),"next",Date.now(),sequence.dataset.native):sequence.dataset.resource==="true"?plugin.resourceTaskAction("next",sequence.dataset.current):sequence.dataset.heading==="true"
      ? plugin.headingTimerAction("next",sequence.dataset.current)
      : plugin.stepSequence(false,sequence.dataset.current)).addClass("tempvs-sequence-step");
    button(sequenceActions,"Continua task",()=>sequence.dataset.resource==="true"?plugin.resourceTaskAction("continue",sequence.dataset.current):sequence.dataset.heading==="true"
      ? plugin.headingTimerAction("continue",sequence.dataset.current)
      : plugin.stepSequence(true,sequence.dataset.current)).addClass("tempvs-sequence-hold");
    const controls = root.createDiv({cls:"tempvs-controls tempvs-primary-controls"});
    const pauseButton = button(controls,"Pausa",()=>plugin.togglePause());
    pauseButton.addClass("mod-cta","tempvs-pause-button");
    const finishButton = button(controls,"Concludi",()=>plugin.finish());
    finishButton.addClass("tempvs-finish-button");
    const sessionHeader = root.createDiv({cls:"tempvs-section-heading"});
    sessionHeader.createEl("h4",{text:"La tua agenda"});
    const nav = sessionHeader.createDiv({cls:"tempvs-date-nav"});
    iconButton(nav,"chevron-left","Giorno precedente",()=>this.selectDay(shiftDate(this.day,-1)));
    const dateLabel = nav.createEl("button",{cls:"tempvs-day-label",text:"Oggi",attr:{title:"Torna a oggi","aria-label":"Data selezionata: oggi. Torna a oggi"}});
    dateLabel.onclick=()=>this.selectDay(today());
    iconButton(nav,"chevron-right","Giorno successivo",()=>this.selectDay(shiftDate(this.day,1)));
    const picker=nav.createEl("input",{attr:{type:"date","aria-label":"Vai alla data"}});
    picker.onchange=()=>{if(validDay(picker.value))this.selectDay(picker.value);};
    root.createDiv({cls:"tempvs-daily-status",attr:{role:"status"}});
    root.createDiv({cls:"tempvs-sessions"});
    const add = button(root,"+ Nuova sessione",()=>this.togglePanel("create"));
    add.addClass("mod-cta","tempvs-add-button");
    add.dataset.panel="create";
    const quickActions = root.createDiv({cls:"tempvs-shortcuts"});
    const planShortcut=iconButton(quickActions,"calendar-days","Pianifica",()=>{this.creation="plan";this.togglePanel("create",true);this.showCreation();});
    planShortcut.createSpan({text:"Pianifica"});
    planShortcut.dataset.panel="create";
    const soundShortcut=iconButton(quickActions,"volume-2","Suoni",()=>this.togglePanel("sound"));
    soundShortcut.createSpan({text:"Suoni"});
    soundShortcut.dataset.panel="sound";
    iconButton(quickActions,"book-open","Guida alla sintassi TEMPVS",()=>new ParserGuide(plugin.app).open()).createSpan({text:"Guida"});
    const panels = root.createDiv({cls:"tempvs-panels"});
    const create = panels.createDiv({cls:"tempvs-panel tempvs-create-panel"});
    create.hidden=true;
    create.createEl("h4",{text:"Crea il tuo prossimo momento"});
    const method = create.createEl("select",{cls:"tempvs-method",attr:{"aria-label":"Metodo di inserimento"}});
    method.createEl("option",{text:"Avvia adesso",value:"start"});
    method.createEl("option",{text:"Pianificazione rapida",value:"plan"});
    method.value=this.creation;
    method.onchange=()=>{this.creation=method.value;this.showCreation();};
    const startBox=create.createDiv({cls:"tempvs-method-start"});
    const form=startBox.createEl("form",{cls:"tempvs-form"});
    const field=(parent,label)=>parent.createEl("label",{cls:"tempvs-field",text:label});
    const area=field(form,"A cosa vuoi dedicarti?").createEl("select",{attr:{"aria-label":"Area"}});
    for(const a of plugin.config.areas)area.createEl("option",{text:a.name,attr:{value:a.name}});
    const gross=field(form,"Durata totale · minuti").createEl("input",{attr:{type:"number",min:"1",max:"1439",value:"30","aria-label":"Durata totale in minuti",placeholder:"Minuti totali"}});
    gross.required=true;
    const presets=form.createDiv({cls:"tempvs-presets",attr:{role:"group","aria-label":"Durate rapide"}});
    const updatePresets=()=>{for(const el of presets.children)el.setAttribute("aria-pressed",String(el.dataset.minutes===gross.value));};
    for(const value of [15,30,60]){
      const preset=button(presets,value+" min",()=>{gross.value=String(value);updatePresets();});
      preset.type="button";preset.dataset.minutes=String(value);
    }
    gross.addEventListener("input",updatePresets);updatePresets();
    form.createEl("p",{cls:"tempvs-help",text:"La durata totale comprende focus e pause. Il timer segue l’orario anche quando sospendi il conteggio del focus."});
    const advanced=form.createEl("details");
    advanced.createEl("summary",{text:"Focus e pause (avanzate)"});
    const focus=field(advanced,"Durata di ogni focus · minuti").createEl("input",{attr:{type:"number",min:"1",max:"240",value:String(plugin.state.defaults.workMinutes),"aria-label":"Minuti focus"}});
    focus.required=true;
    const pause=field(advanced,"Pausa finale · minuti (facoltativa)").createEl("input",{attr:{type:"number",min:"0",max:"1438",placeholder:"Pausa personalizzata (facoltativa)","aria-label":"Minuti di pausa"}});
    form.createEl("button",{text:"Avvia",cls:"mod-cta",attr:{type:"submit"}});
    form.addEventListener("submit",e=>{
      e.preventDefault();
      if(form.dataset.busy)return;
      form.dataset.busy="true";
      const submit=form.querySelector('[type="submit"]');submit.disabled=true;
      plugin.start(area.value,Number(gross.value),Number(focus.value),pause.value===""?undefined:Number(pause.value))
        .then(()=>this.togglePanel(null,true)).catch(err=>new Notice(err.message))
        .finally(()=>{delete form.dataset.busy;submit.disabled=false;});
    });
    const planBox=create.createDiv({cls:"tempvs-method-plan"});
    const plan=planBox.createEl("form",{cls:"tempvs-form"});
    this.planDay=null;
    const dateInput=field(plan,"Giorno").createEl("input",{attr:{type:"date","aria-label":"Data",value:this.day}});
    dateInput.required=true;
    const plannedArea=field(plan,"Area").createEl("select",{attr:{"aria-label":"Area da pianificare"}});
    for(const a of plugin.config.areas)plannedArea.createEl("option",{text:a.name,value:a.name});
    const planFields=plan.createDiv({cls:"tempvs-plan-fields"});
    const startTime=field(planFields,"Ora di inizio").createEl("input",{attr:{type:"time"}});
    const duration=field(planFields,"Durata · minuti").createEl("input",{attr:{type:"number",min:"1",max:"1439",value:"30",required:""}});
    plan.createEl("p",{text:"Lascia vuoto l’orario per assegnare la durata e impostare il timer in seguito."});
    const cycleInput=field(plan,"Pomodoro lordo · minuti (facoltativo)").createEl("input",{attr:{type:"number",min:"1",max:"1439",placeholder:"Es. 60 → 50 focus + 10 pausa","aria-label":"Durata lorda del pomodoro"}});
    const cycleHint=plan.createEl("p",{cls:"tempvs-help",text:"Lascia vuoto per usare il focus predefinito. La durata totale della sessione comprende tutte le pause."});
    cycleInput.addEventListener("input",()=>{
      try{const c=grossCycle(Number(cycleInput.value));cycleHint.textContent=`Ogni pomodoro: ${c.focusMinutes} min focus + ${c.breakMinutes} min pausa. L’ultimo ciclo si ferma alla fine della sessione.`;}
      catch{cycleHint.textContent=cycleInput.value?"Inserisci da 2 a 288 minuti interi.":"Lascia vuoto per usare il focus predefinito.";}
    });
    const batch=plan.createEl("details",{cls:"tempvs-batch"});
    batch.createEl("summary",{text:"Inserisci più sessioni con il testo"});
    batch.createEl("p",{cls:"tempvs-help",text:"14:00-16:00 30m Studio crea quattro sessioni da 25 minuti di concentrazione e 5 di pausa. La fascia può superare la mezzanotte."});
    const lines=field(batch,"Sessioni in formato rapido").createEl("textarea",{attr:{"aria-label":"Sessioni",placeholder:"14:00-16:00 30m Studio\n18:00-19:30 45m Lavoro",rows:"3"}});
    const updatePlanMode=()=>{
      const textMode=Boolean(lines.value.trim());
      for(const input of [plannedArea,startTime,duration,cycleInput])input.disabled=textMode;
    };
    lines.addEventListener("input",updatePlanMode);
    plan.createEl("button",{text:"Programma",cls:"mod-cta",attr:{type:"submit"}});
    plan.addEventListener("submit",e=>{
      e.preventDefault();
      if(plan.dataset.busy)return;
      plan.dataset.busy="true";
      const submit=plan.querySelector('[type="submit"]');submit.disabled=true;
      const date=dateInput.value;
      const text=lines.value.trim();
      const area=plugin.config.areas.find(a=>a.name===plannedArea.value);
      const request={area:area?.name,areaId:area?.id,minutes:duration.valueAsNumber};
      if(cycleInput.value)request.cycleMinutes=cycleInput.valueAsNumber;
      const save=text?plugin.schedule(text,date):startTime.value
        ?plugin.scheduleRequests([{...request,start:startTime.value}],date)
        :plugin.assignTime(request,date);
      save.then(()=>{
        lines.value="";startTime.value="";updatePlanMode();this.togglePanel(null,true);this.selectDay(date);
      }).catch(err=>new Notice(err.message))
        .finally(()=>{delete plan.dataset.busy;submit.disabled=false;});
    });
    const sounds=panels.createDiv({cls:"tempvs-panel tempvs-sound-panel"});
    sounds.hidden=true;
    sounds.createEl("h4",{text:"Suoni di sottofondo"});
    sounds.createEl("p",{cls:"tempvs-help",text:"Attiva il sottofondo in anticipo: partirà alla concentrazione, anche come avviso. Resta silenzioso nelle pause. Tieni Obsidian aperto; dopo la riapertura, attivalo di nuovo."});
    const soundChoice=sounds.createEl("select",{cls:"tempvs-sound-choice",attr:{"aria-label":"Rumore ambientale"}});
    for(const [value,label] of [["white","Rumore bianco"],["brown","Rumore marrone"],["rain","Pioggia"],["fire","Caminetto"]])soundChoice.createEl("option",{value,text:label});
    soundChoice.value=plugin.audioKind;
    soundChoice.addEventListener("change",()=>void plugin.selectAmbient(soundChoice.value).catch(e=>new Notice(e.message)));
    const soundVolume=sounds.createDiv({cls:"tempvs-sound-volume"});
    soundVolume.createEl("label",{text:"Volume",attr:{for:"tempvs-volume"}});
    const slider=soundVolume.createEl("input",{cls:"tempvs-volume-slider",attr:{type:"range",id:"tempvs-volume",min:"0",max:"100",step:"1","aria-label":"Volume audio"}});
    slider.value=String(plugin.audioVolume);
    slider.addEventListener("input",()=>plugin.adjustAmbientVolume(Number(slider.value)));
    slider.addEventListener("change",()=>void plugin.persist().catch(e=>new Notice(e.message)));
    const soundToggle=sounds.createEl("button",{cls:"tempvs-sound-toggle mod-cta",text:"Avvia suono"});
    // Preserve iOS user activation: never defer this handler to a microtask.
    soundToggle.addEventListener("click",()=>void plugin.toggleAmbient().catch(e=>new Notice(e.message)));
    sounds.createDiv({cls:"tempvs-sound-status",attr:{role:"status","aria-live":"polite"}});
    const volumeValue=soundVolume.createEl("output",{text:slider.value+"%","attr":{"aria-label":"Volume selezionato"}});
    slider.addEventListener("input",()=>{volumeValue.textContent=slider.value+"%";});
    for(const [name,panel] of [["create",create],["sound",sounds]]){
      const header=panel.createDiv({cls:"tempvs-panel-heading"});
      header.appendChild(panel.querySelector("h4"));
      panel.prepend(header);
      iconButton(header,"x","Chiudi pannello",()=>{this.togglePanel(null,true);root.querySelector(`[data-panel="${name}"]`)?.focus();});
    }
    root.onkeydown=e=>{
      if(e.key==="Escape"&&this.panel){const name=this.panel;this.togglePanel(null,true);root.querySelector(`[data-panel="${name}"]`)?.focus();e.stopPropagation();}
    };
    this.showCreation();
    this.applyPanel();
    this.update(true);
  }
  selectDay(day) {
    this.day=day;
    this.loadAllocations();
    this.showCreation();
    this.update(true);
  }
  showCreation() {
    const root=this.containerEl.children[1];
    const start=root.querySelector(".tempvs-method-start");
    const plan=root.querySelector(".tempvs-method-plan");
    if(start)start.hidden=this.creation!=="start";
    if(plan)plan.hidden=this.creation!=="plan";
    const choice=root.querySelector(".tempvs-method");
    if(choice)choice.value=this.creation;
    if(this.creation==="plan"&&this.planDay!==this.day){
      root.querySelector('.tempvs-method-plan input[type="date"]').value=this.day;
      this.planDay=this.day;
    }
  }
  togglePanel(panel, force=false) {
    this.panel=force?panel:(this.panel===panel?null:panel);
    this.showCreation();
    this.applyPanel();
    if(this.panel){
      const el=this.containerEl.children[1].querySelector(".tempvs-"+this.panel+"-panel");
      el?.scrollIntoView({behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth",block:"nearest"});
      el?.querySelector("select, input, button")?.focus({preventScroll:true});
    }
  }
  applyPanel() {
    const root=this.containerEl.children[1];
    for(const name of ["create","sound"]){
      const el=root.querySelector(".tempvs-"+name+"-panel");
      if(el){el.id=this.panelId+"-"+name;setPanel(el,this.panel===name);}
    }
    for(const trigger of root.querySelectorAll("[data-panel]")){
      trigger.setAttribute("aria-controls",this.panelId+"-"+trigger.dataset.panel);
      trigger.setAttribute("aria-expanded",String(trigger.dataset.panel===this.panel));
      trigger.toggleClass("is-active",trigger.dataset.panel===this.panel);
    }
  }
  updateSoundControls(){
    const root=this.containerEl.children[1], plugin=this.plugin;
    if(!root?.hasClass("tempvs-root"))return;
    const active=plugin.active();
    const eligible=Boolean(active && !active.paused && clockKind(active)==="work");
    const toggle=root.querySelector(".tempvs-sound-toggle");
    if(toggle){toggle.disabled=false;toggle.textContent=plugin.ambient.playing?"Disattiva sottofondo":eligible?"Avvia suono":"Attiva per le sessioni";}
    const status=root.querySelector(".tempvs-sound-status");
    if(status)status.textContent=plugin.ambient.playing
      ? (plugin.ambient.audible?"Suono attivo":"Audio pronto · in attesa della concentrazione")
      : (eligible?"Pronto":"Attiva ora per sentire il sottofondo all’inizio delle sessioni");
  }
  renderSessionControls(parent,row,session,block){
    if(row?.nativeRoutine){
      const plugin=this.plugin;
      const live=plugin.routines.current(session);
      const run=live?.run??row.nativeRoutine;
      const path=plugin.daily.bindings[block]?.path;
      const steps=live?.steps??routinePreview(plugin.daily,path,run.path);
      const recorded=run.results;
      const pending=run.pendingSteps??steps?.slice(recorded.length)??[];
      const list=parent.createEl('ul',{cls:'tempvs-routine-checklist',attr:{'aria-label':'Attività della routine'}});
      const add=(task,state,caption,seconds)=>{
        const item=list.createEl('li',{cls:'tempvs-routine-item'});
        item.dataset.state=state;
        const mark=item.createSpan({attr:{'aria-hidden':'true'}});
        mark.textContent={done:'☑',interrupted:'⊠',pending:'☐',active:'▶',paused:'Ⅱ'}[state];
        item.createSpan({cls:'tempvs-routine-label',text:task.label});
        item.createEl('small',{text:caption+' · '+readableDuration(seconds)});
      };
      for(const result of recorded){
        add(result,result.outcome==='interrotta'?'interrupted':'done',result.outcome,Math.round(result.ms/1000));
      }
      for(const [index,task] of pending.entries()){
        const current=index===0&&!run.end&&(live||run.at);
        const paused=current&&(run.paused||session?.paused);
        add(task,current?(paused?'paused':'active'):'pending',current?(paused?'in pausa':'in corso'):'da svolgere',task.seconds);
      }
      if(!pending.length&&recorded.reduce((n,r)=>n+r.seconds,0)<run.seconds)
        list.createEl('li',{text:'Elenco attività non disponibile. Verifica la nota collegata.'});
      return;
    }

    if(row&&block)this.plugin.legacySessionTasks?.(parent,this.plugin,row,block,session,this);
    if(!DAILY_AUTHORITY&&!isResourceSession(row)&&row?.planned&&!row.locked&&session&&!session.continuous&&!session.paused&&!session.finished&&getPhase(session).kind==='work'&&this.plugin.active()?.id===session.id&&!this.plugin.breakOverlay.visible){
      const {start,end}=sessionBounds(session),now=Date.now();
      const cut=+start+(Math.ceil((now-+start)/60000)+1)*60000;
      if(cut<+end)button(parent,'Modifica task rimanenti',()=>{
        const modal=new Modal(this.plugin.app);modal.onOpen=()=>{
          modal.contentEl.createEl('h3',{text:'Task dal '+formatTime(new Date(cut))});
          mountBreakTaskPicker(this.plugin,modal.contentEl,session,{kind:'work',editBoundary:cut,end:new Date(cut)},this.plugin.breakSettings,()=>modal.contentEl.isConnected);
        };modal.open();
      });
    }
    if(session?.registerPlanned&&!session.nativeRoutine&&!session.resourceSequence&&!session.continuous&&sessionBounds(session).end-sessionBounds(session).start>=120000)
      button(parent,'Dividi qui',()=>new SplitSessionModal(this.plugin,session).open());
  }
  update(full=false) {
    const root=this.containerEl.children[1];
    if(!root?.hasClass("tempvs-root"))return;
    const plugin=this.plugin;
    const active=plugin.active();
    const routine=plugin.routines?.view(active);
    const heading=plugin.taskSync&&active&&plugin.headingTimerView(active);
    const headingSummary=heading && headingTimerSummary(active,heading,plugin.state.sessions);
    const phase=routine?{kind:'work',label:'Routine',remaining:routine.remaining,sessionEnd:sessionBounds(active).end,
      progress:100*(1-routine.remaining/routine.task.seconds)}:heading?.phase || (active?clockPhase(active):null);
    const next=active?null:getNextSession(plugin.state.sessions.filter(s=>!s.finished&&!s.dailyRetired&&!s.manualSuperseded));
    const nextBounds=next&&sessionBounds(next);
    const upcoming=next?getPhase(next,nextBounds.start):null;
    root.querySelector(".tempvs-timer").dataset.state=active?.paused?"paused":phase?.kind||"idle";
    root.querySelector(".tempvs-phase").textContent=active?.paused?"Conteggio focus sospeso":heading?.awaiting?"Stima raggiunta":phase?phase.label:next?"Prossima sessione":"Pronto per concentrarti";
    root.querySelector(".tempvs-clock").textContent=phase?plugin.taskClock(active,phase):upcoming?mmss(upcoming.remaining):String(plugin.state.defaults.workMinutes).padStart(2,"0")+":00";
    root.querySelector(".tempvs-area").textContent=active?(active.area||active.title):next?(next.area||next.title):"Scegli un’area e inizia una sessione";
    const progress=root.querySelector(".tempvs-progress");
    const timer=root.querySelector(".tempvs-timer");
    const area=plugin.config.areas.find(a=>a.name===(active||next)?.area);
    timer.style.setProperty("--tempvs-area-color",area?.color||"var(--interactive-accent)");
    timer.dataset.style=plugin.eink?"digits":plugin.timerStyle;
    timer.dataset.size=plugin.clockSize;
    const taskInfo=!DAILY_AUTHORITY&&active?.continuous&&phase?.kind==='work'?sequenceView(active):null;
    const taskProgress=headingSummary?headingSummary.progress:taskInfo?.current?100*Math.min(1,1-taskInfo.remaining/Math.max(1,taskInfo.current.seconds||0)):phase?.progress||0;
    timer.style.setProperty("--tempvs-progress-angle",taskProgress*3.6+"deg");
    progress.hidden=plugin.eink||!phase||plugin.timerStyle==="digits";
    progress.setAttribute("aria-label",heading?"Avanzamento della sessione":"Avanzamento della fase");
    progress.setAttribute("aria-valuenow",String(Math.round(taskProgress)));
    progress.firstElementChild.style.width=taskProgress+"%";
    root.querySelector(".tempvs-timer-hint").textContent=headingSummary?headingSummary.hint:phase
      ? "Fine sessione alle "+preciseClock(phase.sessionEnd)+(active.paused?" · L’orario continua a scorrere":"")
      : next?"Inizio alle "+preciseClock(nextBounds.start)+(next.date!==today()?" · "+next.date:"")+" · fine alle "+preciseClock(nextBounds.end):"Il tuo prossimo passo: Nuova sessione";
    const sequence=root.querySelector(".tempvs-task-sequence");
    if(sequence){
      sequence.dataset.native=routine?.token||'';
      const info=!DAILY_AUTHORITY&&active?.continuous&&phase?.kind==='work'?sequenceView(active):null;
      const resourceTask=plugin.taskSync&&active?.resourceClock?.task;
      sequence.hidden=!info&&!heading&&!resourceTask;
      sequence.dataset.resource=String(Boolean(resourceTask));
      sequence.dataset.heading=String(Boolean(heading));
      sequence.dataset.current=resourceTask?.path||(heading||info)?.current?.path||'';
      const complete=sequence.querySelector(".tempvs-sequence-complete");
      const step=sequence.querySelector(".tempvs-sequence-step");
      const hold=sequence.querySelector(".tempvs-sequence-hold");
      complete.hidden=Boolean(heading);
      step.textContent=heading?"Avanti":"Skip";
      hold.hidden=Boolean(heading&&!heading.awaiting);
      sequence.querySelector(".tempvs-sequence-context").textContent=headingSummary?.context||"";
      sequence.querySelector(".tempvs-sequence-conflict").textContent=headingSummary?.conflict||"";
      if(routine){
        sequence.hidden=false;
        sequence.querySelector(".tempvs-sequence-current").textContent=routine.task.label;
        sequence.querySelector(".tempvs-sequence-next").textContent=routine.next?'Poi: '+routine.next:'';
        sequence.querySelector(".tempvs-sequence-context").textContent='Attività '+(routine.index+1)+' di '+routine.total;
        hold.hidden=true;
        complete.hidden=step.hidden=false;
        complete.disabled=step.disabled=Boolean(active.paused||plugin.routines.pending);
        step.textContent='Avanti';
      }else if(resourceTask){
        const blocked=active.paused||phase.kind!=='work';
        sequence.querySelector(".tempvs-sequence-current").textContent=resourceTask.label;
        sequence.querySelector(".tempvs-sequence-next").textContent="";
        complete.hidden=!plugin.taskSync?.tasksApi()?.executeToggleTaskDoneCommand;
        complete.disabled=blocked;
        step.hidden=false;step.textContent="Avanti";step.disabled=blocked;
        hold.hidden=resourceTask.hold||resourceTask.elapsedMs<resourceTask.estimateMs;
        hold.textContent="Prosegui";hold.disabled=blocked;
      }else if(heading){
        const working=phase.kind==="work";
        sequence.querySelector(".tempvs-sequence-current").textContent=working?headingSummary.current:"";
        sequence.querySelector(".tempvs-sequence-next").textContent=headingSummary.upcoming?"Successive: "+headingSummary.upcoming:"";
        step.hidden=!working||!heading.current;
        step.disabled=active.paused;
        hold.textContent="Prosegui";
        hold.disabled=active.paused||!working;
      }else if(info){
        step.hidden=false;
        const pending=m=>m&&!liveTask(plugin,m)?.done;
        const label=m=>m.label.replace(/^⌚ /,'');
        const upcomingTasks=info.next.filter(pending);
        sequence.querySelector(".tempvs-sequence-current").textContent=pending(info.current)?label(info.current)+" · "+(info.overrun>0?'+'+mmss(Math.floor(info.overrun))+' oltre stima':mmss(Math.ceil(info.remaining))+" residui")+" / "+mmss(info.current.seconds||0)+" previsti":"Tempo residuo della sessione";
        sequence.querySelector(".tempvs-sequence-next").textContent=upcomingTasks.length?"Successive: "+upcomingTasks.map(m=>label(m)+" ("+mmss(m.seconds||0)+")").join(" · "):"";
        const buttons=sequence.querySelectorAll("button");for(const b of buttons)b.disabled=!info.current||active.paused;
        sequence.querySelector(".tempvs-sequence-complete").disabled=!info.current||!liveTask(plugin,info.current)||Boolean(liveTask(plugin,info.current)?.done)||active.paused;
        sequence.querySelector(".tempvs-sequence-hold").textContent=info.hold?"Ripristina avanzamento":"Continua task";
      }
    }
    const pause=root.querySelector(".tempvs-pause-button");
    const finish=root.querySelector(".tempvs-finish-button");
    if(pause){pause.disabled=!active;pause.textContent=active?.paused?"Riprendi":heading?"Sospendi":"Pausa";}
    if(routine)root.querySelector(".tempvs-timer-hint").textContent=active.paused?'Routine in pausa · orari aggiornati alla ripresa':'Fine prevista alle '+preciseClock(sessionBounds(active).end);
    if(pause)pause.title=routine?'Sospendi la routine e posticipa le sessioni sovrapposte.':heading?"Sospende il timer e il conteggio produttivo.":"Sospende il conteggio del focus; gli orari della sessione continuano a scorrere.";
    if(finish){finish.disabled=!active;finish.textContent=heading?"Concludi sessione":"Concludi";}
    root.querySelector(".tempvs-primary-controls").hidden=!active;
    this.updateSoundControls();

    const dailyStatus=root.querySelector('.tempvs-daily-status');
    if(dailyStatus){
      const path=plugin.app.workspace.getActiveFile?.()?.path;
      const error=plugin.daily?.errors.get(path);
      dailyStatus.textContent=error?'TEMPVS: '+error:'';
      dailyStatus.hidden=!error;
      dailyStatus.toggleClass('tempvs-daily-error',Boolean(error));
    }
    if(!full)return;
    if(this.orderGesture){this.orderRefreshPending=true;return;}
    const dayLabel=root.querySelector(".tempvs-day-label");
    if(dayLabel){
      dayLabel.textContent=this.day===today()?"Oggi":new Intl.DateTimeFormat("it-IT",{day:"numeric",month:"short"}).format(new Date(this.day+"T12:00:00"));
      dayLabel.setAttribute("aria-label","Data selezionata: "+this.day+". Torna a oggi");
    }
    root.querySelector('.tempvs-date-nav input').value=this.day;
    const list=root.querySelector(".tempvs-sessions");
    const pendingTime=new Map([...list.querySelectorAll("[data-allocation]")].map(input=>[input.dataset.allocation,input.value]));
    const focusedTime=list.ownerDocument?.activeElement?.dataset?.allocation;
    list.empty();
    const tint=(element,id,name)=>{
      if(plugin.eink)return;
      const area=plugin.config.areas.find(a=>(id&&a.id===id)||a.name===name);
      if(!area?.color)return;
      element.addClass("tempvs-agenda-tint");
      element.style.setProperty("--tempvs-area-color",area.color);
    };
    const now=new Date();
    const registered=plugin.state.history.filter(h=>h.registerBlock&&h.registerDay===this.day&&!h.planned);
    const binding=Object.values(plugin.dailyNotes||{}).find(b=>b.date===this.day);
    const events=calendarRows(binding?.source);
    const continuous=intervalsForDay(plugin.dailyNotes,this.day);
    if(continuous.intervals.length||continuous.errors.length){
      const section=list.createEl('section',{cls:'tempvs-continuous-intervals'});
      section.createEl('h4',{text:'Timer continui'});
      for(const interval of continuous.intervals){
        const item=section.createDiv({cls:'tempvs-session'});
        item.createEl('strong',{text:interval.label});
        item.createEl('p',{text:'Inizio: '+continuousDateTime(interval.start)+' · '+continuousDuration(interval.minutes)});
        item.createEl('p',{text:'Fine prevista: '+continuousDateTime(interval.end)});
        item.createEl('small',{text:+now<interval.start?'Previsto':+now>=interval.end?'Concluso (orario previsto)':'In corso · '+continuousDuration(Math.ceil((interval.end-+now)/60000))+' rimanenti'});
      }
      for(const error of continuous.errors)section.createEl('p',{cls:'tempvs-daily-error',text:'Timer continuo, riga '+error.line+': '+error.message});
    }
    const budgets=binding?.budgets||[];
    for(const warning of binding?.warnings||[])list.createEl('p',{cls:'tempvs-muted',text:warning,attr:{role:'status'}});
    for(const b of budgets){
      if(b.seconds===null){
        list.createEl('p',{text:b.area+' · '+readableDuration(b.assigned)});
        continue;
      }
      const difference=b.seconds-b.assigned;
      list.createEl('p',{text:b.area+' · '+readableDuration(b.assigned)+' su '+readableDuration(b.seconds)+
        (difference?' · '+readableDuration(Math.abs(difference))+(difference>0?' disponibili':' oltre il budget'):'')});
    }
    const sessions=plugin.state.sessions.filter(s=>{
      if(s.registerMinutes)return false;
      if(s.dailyRetired||s.manualSuperseded)return false;
      return s.date===this.day || (this.day===today()&&sessionBounds(s).start<=now&&sessionBounds(s).end>now);
    }).sort((a,b)=>sessionBounds(a).start-sessionBounds(b).start);
    const block=Object.keys(plugin.dailyNotes||{}).find(id=>plugin.dailyNotes[id]===binding);
    const rows=new Map((block?dayRecords(plugin,block):[]).map(r=>[r.sessionId,r]));
    if(binding&&sessions.length)button(list,'Alterna le sessioni della giornata',()=>alternateModal(plugin,this.day));
    if(plugin.daily.lastAutoOrder?.day===this.day)button(list,'Annulla alternanza',()=>undoAlternate(plugin));
    orderControls(list,this,sessions);
    const expanded=this.expandedGroups??=new Set();
    const timeline=registered.map(record=>({
      record,
      start:record.start ? new Date((record.date||this.day)+'T'+record.start).getTime() : Infinity
    }));
    for(const group of groupSessions(sessions)){
      // Task allocations are chronological individual rows, even in a legacy group.
      if(group.sessions.some(s=>s.nativeRoutine||membersOf(rows.get(s.id)||s).length)){
        for(const s of group.sessions)timeline.push({group:{...group,sessions:[s]},start:+sessionBounds(s).start});
      }else timeline.push({group,start:+sessionBounds(group.sessions[0]).start});
    }
    timeline.sort((a,b)=>a.start-b.start);
    const columns=events.length||timeline.length?list.createDiv({cls:"tempvs-agenda-columns"}):null;
    const tempvs=timeline.length?columns.createEl("section",{cls:"tempvs-agenda-column"}):null;
    if(events.length&&timeline.length)tempvs.createEl("h4",{text:"Sessioni TEMPVS"});
    if(events.length){
      const calendar=columns.createEl("section",{cls:"tempvs-agenda-column"});
      calendar.createEl("h4",{text:"Google Calendar"});
      const ordered=[...events].sort((a,b)=>(a.time==='Tutto il giorno'?'':a.time).localeCompare(b.time==='Tutto il giorno'?'':b.time));
      for(const event of ordered){
        const item=calendar.createDiv({cls:"tempvs-session tempvs-calendar-event"});
        item.createEl("strong",{text:event.time+" · "+event.title});
        if(calendarConflict(event,this.day,sessions))item.createEl("small",{cls:"tempvs-daily-warning",text:"Sovrapposizione con TEMPVS · evento invariato"});
      }
    }
    const renderSummary=(parent,session,record)=>{
      const source=plugin.daily.bindings[block]?.path||'';
      const summary=timerSessionSummary(session,record,note=>plugin.taskSync?.resourceTasks?.(note,source,session.date||this.day));
      const content=parent.createDiv({cls:'tempvs-timer-summary'});
      if(summary.description)content.createDiv({cls:'tempvs-timer-description',text:summary.description});
      for(const ref of summary.references){
        const link=content.createEl('a',{cls:'tempvs-timer-reference',text:ref.label,attr:{href:ref.path}});
        link.onclick=e=>{e.preventDefault();plugin.app.workspace.openLinkText(ref.path,source,false);};
      }
      if(summary.unassigned)content.createEl('small',{text:'Nessuna risorsa associata'});
      if(summary.tasks.length)content.createDiv({cls:'tempvs-timer-task-summary',text:'Task · '+summary.tasks.map(t=>t.title+(t.done?' (completata)':t.availability==='blocked'?' (bloccata)':t.availability==='future'?' (futura)':'')).join(' · ')});
    };
    let body;
    for(const {record,group} of timeline){
      if(record){
        if(!body){
          const table=tempvs.createEl('table'),head=table.createEl('thead').createEl('tr');
          for(const label of ['Area','Orario','Durata','Note'])head.createEl('th',{text:label});
          body=table.createEl('tbody');
        }
        const row=body.createEl('tr');
        tint(row,record.areaId,record.area);
        row.createEl('td',{text:record.area});row.createEl('td',{text:record.end?record.start+'–'+record.end:record.start||'—'});
        row.createEl('td',{text:readableDuration(record.completedSeconds??Math.round(record.minutes*60))});
        const notes=row.createEl('td');
        for(const note of record.linkedNotes||[])button(notes,note.label||note.path,()=>plugin.app.workspace.openLinkText(note.path,plugin.dailyNotes[record.registerBlock]?.path||'',false));
        if(!record.linkedNotes?.length)notes.textContent='—';
        if(record.nativeRoutine)this.renderSessionControls(notes,record,null,record.registerBlock);
        continue;
      }
      body=null;
      const first=group.sessions[0],last=group.sessions.at(-1),ids=group.sessions.map(s=>s.id);
      const item=tempvs.createDiv({cls:"tempvs-session tempvs-session-group"});
      const info=item.createDiv({cls:"tempvs-session-info"});
      const start=sessionBounds(first).start,end=sessionBounds(last).end;
      tint(item,first.areaId,first.area);
      const current=group.sessions.find(s=>s.id===active?.id);
      item.toggleClass("is-current",Boolean(current));
      const taskRecord=rows.get(first.id);
      let tasks=[];
      if(plugin.taskSync&&ids.length===1&&taskRecord){
        try{
          tasks=taskWindows(taskRecord,first,plugin.state.defaults).map(member=>({member,task:liveTask(plugin,member)})).filter(({task})=>task&&!task.done);
        }catch{/* An invalid allocation remains accessible through the original session controls. */}
      }
      if(tasks.length){
        renderSummary(info,first,taskRecord);
        info.createEl("small",{cls:"tempvs-muted",text:(first.area||first.title)+(current?' · '+(current.paused?'Focus sospeso':'In corso'):'')});
        for(const {member,task} of tasks){
          const line=info.createDiv({cls:"tempvs-agenda-task"});
          const times=member.intervals.map(t=>preciseClock(new Date(t.start))+"–"+preciseClock(new Date(t.end))).join(" / ");
          line.createEl("span",{cls:"tempvs-agenda-task-time",text:times||"—"});
          const label=line.createEl("label",{cls:"tempvs-agenda-task-label"});
          const check=label.createEl("input",{attr:{type:"checkbox","aria-label":"Completa "+task.title}});
          label.createSpan({text:task.title});
          check.onchange=async()=>{
            if(!check.checked)return;
            check.disabled=true;
            try{await plugin.taskSync.complete(task);}
            catch(error){check.checked=false;new Notice(error.message);}
            finally{check.disabled=false;}
          };
        }
      }else{
        const heading=info.createDiv({cls:"tempvs-session-heading"});
        heading.createEl("strong",{text:preciseClock(start)+"–"+preciseClock(end)});
        heading.createSpan({text:first.area||first.title});
        if(ids.length===1)renderSummary(info,first,taskRecord);
        else {
          for(const s of group.sessions){
            const entry=info.createDiv({cls:'tempvs-group-summary'});
            entry.createEl('small',{text:preciseClock(sessionBounds(s).start)+'–'+preciseClock(sessionBounds(s).end)});
            renderSummary(entry,s,rows.get(s.id));
          }
        }
        const done=group.sessions.filter(s=>s.finished).length;
        info.createEl("small",{cls:"tempvs-muted",text:`${ids.length} ${ids.length===1?'sessione':'sessioni'} · ${durationLabel((end-start)/60000)} · ${done} concluse`+(current?' · '+(current.paused?'Focus sospeso':'In corso'):'')});
      }
      if(ids.length===1)this.renderSessionControls(first.nativeRoutine?info:item,rows.get(first.id),first,block);
      if(ids.length>1){
        const detail=info.createEl("details",{cls:"tempvs-session-cycles"});
        const key=ids.join('|');detail.open=expanded.has(key);
        detail.addEventListener('toggle',()=>{if(detail.open)expanded.add(key);else expanded.delete(key);});
        detail.createEl("summary",{text:"Singole sessioni"});
        for(const s of group.sessions){
          const row=detail.createDiv({cls:"tempvs-session-cycle"});
          const {start,end}=sessionBounds(s);
          const gross=Math.round(s.cycleMinutes*60),focus=Math.round(gross*5/6);
          row.createEl("span",{text:preciseClock(start)+'–'+preciseClock(end)+' · '+(s.finished?'Conclusa':end<=now?'Non registrata':s.id===active?.id?'In corso':'Programmata')+
            (s.breakEnabled===false?' · senza pause':s.cycleMinutes?' · '+readableDuration(focus)+' focus / '+readableDuration(gross-focus)+' pausa':'')});
          this.renderSessionControls(row,rows.get(s.id),s,block);
          if(!s.finished&&start>now)iconButton(row,"trash-2","Elimina sessione "+preciseClock(start),()=>plugin.removeSession(s.id));
        }
      }else if(!first.finished&&sessionBounds(first).start>now){
        iconButton(item,"trash-2","Elimina sessione "+(first.area||first.title),()=>plugin.removeSession(first.id));
      }
    }
    const {byArea,chronological}=agendaTotals(this.day,plugin.state.sessions,registered,events);
    if(byArea.size){
      list.createEl('p',{text:'Sessioni per area · '+[...byArea].map(([area,seconds])=>area+' '+readableDuration(seconds)).join(' · ')});
    }
    if(chronological>0){
      list.createEl('p',{text:'Tempo cronologico · '+readableDuration(chronological)});
    }
    for(const allocation of plugin.allocatedOn(this.day)){
      const item=list.createDiv({cls:"tempvs-session tempvs-allocation"});
      const heading=item.createDiv({cls:"tempvs-allocation-heading"});
      const label=allocation.budgetSession?allocation.count+(allocation.count===1?' sessione libera da ':' sessioni libere da ')+readableDuration(allocation.seconds):
        durationLabel(allocation.minutes)+" · Da programmare";
      heading.createEl("strong",{text:allocation.area+" · "+label});
      if(allocation.unified&&allocation.canonical&&allocation.date===today()){
        const id=allocation.registerBlock,b=plugin.daily.bindings[id];
        if(b&&!allocation.locked)button(heading,'Avvia adesso',()=>replanSession(plugin.daily,id,b.source,allocation.id,{immediate:true}));
      }
      if(allocation.unified&&allocation.registerBlock){
        for(const note of allocation.linkedNotes||[])item.createEl('small',{text:note.label||note.path});
        this.renderSessionControls(item,allocation,null,allocation.registerBlock);
      }
      if(!allocation.budgetSession)iconButton(heading,"trash-2","Elimina tempo assegnato",()=>plugin.removeAllocation(allocation));
      const links=item.createDiv({cls:"tempvs-allocation-links"});
      if(allocation.file){
        const daily=button(links,"Apri nota giornaliera",()=>plugin.app.workspace.openLinkText(allocation.file.path,"",false));
        daily.addClass("tempvs-allocation-link");
      }
      const form=item.createEl("form",{cls:"tempvs-allocation-form"});
      const time=form.createEl("label",{text:"Ora di inizio"}).createEl("input",{attr:{type:"time",required:""}});
      time.dataset.allocation=allocation.id;
      time.value=pendingTime.get(allocation.id)||"";
      if(focusedTime===allocation.id)time.focus({preventScroll:true});
      const submit=form.createEl("button",{text:"Imposta orario",attr:{type:"submit"}});
      form.onsubmit=async event=>{
        event.preventDefault();
        if(submit.disabled)return;
        submit.disabled=true;
        try{await plugin.scheduleAllocation(allocation,time.value);}
        catch(error){new Notice(error.message);}
        finally{submit.disabled=false;}
      };
    }
    if(!continuous.intervals.length&&!continuous.errors.length&&!events.length&&!sessions.length&&!registered.length&&!budgets.length&&!plugin.allocatedOn(this.day).length){
      const empty=list.createDiv({cls:"tempvs-empty"});
      setIcon(empty.createDiv({cls:"tempvs-empty-icon"}),"calendar-check");
      empty.createEl("strong",{text:"Spazio per i tuoi progetti"});
      empty.createEl("p",{text:"Nessuna sessione in agenda. Avvia un focus o pianifica un momento per questa giornata."});
    }
  }
}

class TempvsSettings extends PluginSettingTab {
  constructor(app,plugin){super(app,plugin);this.plugin=plugin;}
  display(){
    const el=this.containerEl;
    const open=new Set([...el.querySelectorAll("details[open]")].map(item=>item.dataset.section));
    el.empty();el.createEl("h2",{text:"TEMPVS — Impostazioni"});
    new Setting(el).setName("Modalità e-ink").setDesc("Su questo dispositivo, il conto alla rovescia si aggiorna solo nel pannello visibile. Con Obsidian aperto ricevi un avviso a inizio sessione, pausa e ripresa.")
      .addToggle(t=>t.setValue(this.plugin.eink).onChange(value=>this.plugin.setEink(value)));
    new Setting(el).setName("Avvisi sonori").setDesc("Segnale udibile ai cambi tra concentrazione e pausa, quando Obsidian è in primo piano.")
      .addToggle(t=>t.setValue(this.plugin.chimeEnabled).onChange(async value=>{
        this.plugin.chimeEnabled=value;
        if(value)this.plugin.chime.arm();
        await this.plugin.persist();
      }));
    const section=label=>{
      const details=el.createEl("details");
      details.dataset.section=label;details.open=open.has(label);
      details.createEl("summary",{text:label});
      return details;
    };
    const timer=section("Timer e pause");
    new Setting(timer).setName("Layout del timer").setDesc("Automatico, pannello laterale oppure scheda ampia su iPad e desktop.")
      .addDropdown(d=>d.addOptions({auto:"Automatico",side:"Pannello laterale",wide:"Scheda ampia"})
      .setValue(this.plugin.layout).onChange(async v=>{this.plugin.layout=v;await this.plugin.persist();await this.plugin.openView(true);}));
    for(const [key,label,choices] of [
      ["timerStyle","Aspetto del timer",{digits:"Sole cifre",bar:"Cifre con barra",ring:"Cifre con anello"}],
      ["clockSize","Dimensione delle cifre",{small:"Piccole",medium:"Medie",large:"Grandi"}]
    ]){
      new Setting(timer).setName(label).addDropdown(d=>d.addOptions(choices).setValue(this.plugin[key]).onChange(async value=>{
        this.plugin[key]=value;
        this.plugin.refresh(true);
        await this.plugin.persist();
      }));
    }
    new Setting(timer).setName("Minuti focus predefiniti").addText(t=>t
      .setValue(String(this.plugin.state.defaults.workMinutes)).onChange(async v=>{
        const n=Number(v);if(Number.isInteger(n)&&n>=1&&n<=240){
          await this.plugin.change(()=>{this.plugin.state.defaults.workMinutes=n;});
          for(const binding of Object.values(this.plugin.dailyNotes))if(binding.budgets?.some(b=>b.sessionSeconds))this.plugin.daily.schedule(binding.path);
        }
      }));
    new Setting(timer).setName("Pause automatiche").addToggle(t=>t
      .setValue(Boolean(this.plugin.state.defaults.breakEnabled)).onChange(async v=>
        this.plugin.change(()=>{this.plugin.state.defaults.breakEnabled=v;})));
    new Setting(timer).setName("Prova avviso").setDesc("Tocca per attivare e verificare l\u0027audio su questo dispositivo.")
      .addButton(b=>b.setButtonText("Riproduci").onClick(()=>{
        void this.plugin.chime.play("break").then(ok=>{
          if(!ok)new Notice("Audio non disponibile: controlla il volume e riprova toccando Riproduci.");
        });
      }));
    const immersive=section("Pausa immersiva");
    new Setting(immersive).setName("Attiva pausa immersiva").setDesc("All'inizio della pausa, PAVSA copre la finestra di Obsidian. Per tornare alle note occorre una pressione prolungata; il timer prosegue.")
      .addToggle(t=>t.setValue(this.plugin.breakSettings.enabled).onChange(async value=>{
        this.plugin.breakSettings.enabled=value;this.plugin.refresh(true);await this.plugin.persist();
      }));
    new Setting(immersive).setName("Durata della pressione prolungata")
      .addDropdown(d=>d.addOptions(Object.fromEntries(Array.from({length:10},(_,i)=>[String(i+1),(i+1)+" s"])))
        .setValue(String(this.plugin.breakSettings.holdSeconds)).onChange(async value=>{
          this.plugin.breakOverlay.cancel();this.plugin.breakSettings.holdSeconds=Number(value);this.plugin.refresh();await this.plugin.persist();
        }));
    new Setting(immersive).setName("Mostra barra di avanzamento").addToggle(t=>t.setValue(this.plugin.breakSettings.showProgress).onChange(async value=>{
      this.plugin.breakSettings.showProgress=value;this.plugin.refresh();await this.plugin.persist();
    }));
    new Setting(immersive).setName("Scegli una nota per la sessione successiva durante la pausa")
      .addToggle(t=>t.setValue(this.plugin.breakSettings.taskPicker===true).onChange(async value=>{
        this.plugin.breakSettings.taskPicker=value;
        this.plugin.breakOverlay.close();
        this.plugin.refresh();
        await this.plugin.persist();
      }));
    const calendars=section("Google Calendar");
    calendars.createEl("p",{text:"Aggiungi l’indirizzo iCal di ogni calendario da leggere su questo dispositivo. TEMPVS aggiorna le daily esistenti dal "+this.plugin.calendar.since+" ogni 15 minuti con Obsidian aperto."});
    for(const raw of this.plugin.calendar.urls){
      const name=decodeURIComponent(calendarAddress(raw).calendar);
      new Setting(calendars).setName(name).addButton(b=>b.setButtonText("Scollega").onClick(()=>{
        this.plugin.setCalendarUrls(this.plugin.calendar.urls.filter(url=>url!==raw));this.display();
      }));
    }
    const link=calendars.createEl("input",{attr:{type:"password",placeholder:"Indirizzo iCal","aria-label":"Indirizzo iCal",autocomplete:"off"}});
    button(calendars,"Aggiungi calendario",async()=>{
      const entry=calendarAddress(link.value);
      this.plugin.setCalendarUrls([...this.plugin.calendar.urls.filter(u=>calendarAddress(u).calendar!==entry.calendar),entry.url]);
      this.display();await this.plugin.calendarImport.sync();
    });
    button(calendars,"Aggiorna calendari ora",async()=>{await this.plugin.calendarImport.sync();new Notice("Calendari aggiornati.");});
    const areas=section("Gestisci aree");
    areas.createEl("p",{cls:"tempvs-muted",text:"Rinomina, riordina o elimina le aree senza perdere sessioni e statistiche. La descrizione Markdown resta associata all'area."});
    for(const [index,area] of this.plugin.config.areas.entries()){
      const section=areas.createDiv({cls:"tempvs-area-config"});
      const heading=new Setting(section).setName(area.name);
      const nameInput=section.createEl("input",{attr:{type:"text",maxlength:"80","aria-label":"Nuovo nome area "+area.name,value:area.name}});
      const colorInput=section.createEl("input",{attr:{type:"color","aria-label":"Colore area "+area.name,value:area.color||"#54769b"}});
      const details=section.createEl("details");
      details.createEl("summary",{text:"Descrizione Markdown"});
      const description=details.createEl("textarea",{attr:{rows:"4","aria-label":"Descrizione area "+area.name}});
      description.value=area.description||"";
      heading.addButton(b=>b.setButtonText("Salva").onClick(async()=>{
        try{
          const next=nameInput.value.trim();
          if(!next||next.length>80||this.plugin.config.areas.some(a=>a.name!==area.name&&a.name.toLocaleLowerCase()===next.toLocaleLowerCase()))throw Error("Nome area non valido o già presente.");
          const previous=area.name;
          await this.plugin.change(()=>{
            const stored=this.plugin.config.areas.find(a=>a.name===previous);
            if(!stored)throw Error("Area non disponibile.");
            stored.name=next;stored.color=colorInput.value;stored.description=description.value;
            if(next!==previous)this.plugin.remapArea(previous,next);
          });
          this.display();
          new Notice("Area aggiornata.");
        }catch(e){new Notice(e.message);}
      }));
      heading.addButton(b=>b.setButtonText("↑").setTooltip("Sposta in alto").setDisabled(index===0).onClick(async()=>{
        try{await this.plugin.change(()=>{const a=this.plugin.config.areas;[a[index-1],a[index]]=[a[index],a[index-1]];});this.display();}
        catch(e){new Notice(e.message);}
      }));
      heading.addButton(b=>b.setButtonText("↓").setTooltip("Sposta in basso").setDisabled(index===this.plugin.config.areas.length-1).onClick(async()=>{
        try{await this.plugin.change(()=>{const a=this.plugin.config.areas;[a[index],a[index+1]]=[a[index+1],a[index]];});this.display();}
        catch(e){new Notice(e.message);}
      }));
      if(this.plugin.config.areas.length>1){
        const transfer=section.createEl("select",{attr:{"aria-label":"Sposta i dati di "+area.name+" nell'area"}});
        for(const other of this.plugin.config.areas.filter(a=>a.name!==area.name))
          transfer.createEl("option",{text:"Trasferisci in "+other.name,value:other.name});
        heading.addButton(b=>b.setButtonText("Elimina").onClick(async()=>{
          const target=transfer.value;
          if(!await confirmTempvs(this.plugin.app,"Eliminare «"+area.name+"»?","Le sessioni, le attività e lo storico verranno trasferiti nell'area «"+target+"» senza cancellare i tempi registrati."))return;
          try{
            await this.plugin.change(()=>{
              this.plugin.remapArea(area.name,target);
              this.plugin.config.areas=this.plugin.config.areas.filter(a=>a.name!==area.name);
            });
            this.display();new Notice("Area eliminata e dati trasferiti.");
          }catch(e){new Notice(e.message);}
        }));
      }
    }
    const addArea=new Setting(areas).setName("Nuova area");
    let addName="";
    addArea.addText(t=>t.setPlaceholder("Nome della nuova area").onChange(v=>{addName=v;}));
    addArea.addButton(b=>b.setButtonText("Aggiungi").onClick(async()=>{
      const name=addName.trim();
      if(!name||name.length>80||this.plugin.config.areas.some(a=>a.name.toLocaleLowerCase()===name.toLocaleLowerCase()))return new Notice("Nome area non valido o già utilizzato.");
      try{
        await this.plugin.change(()=>this.plugin.config.areas.push({name,description:"",color:"#54769B"}));
        this.display();new Notice("Area aggiunta.");
      }catch(e){new Notice(e.message);}
    }));

  }
}
export default class TempvsPlugin extends Plugin {
  async onload() {
    try {
      const data = await this.loadData();
      const legacy=data?.archive || (Array.isArray(data?.sessions)?data:null);
      if(data && !legacy && data.format!==2 && Object.keys(data).length)throw Error("Formato impostazioni sconosciuto.");
      // Save one offline recovery copy before replacing the old plugin data.
      if(legacy){
        const adapter=this.app.vault.adapter;
        const dir=this.manifest.dir||this.app.vault.configDir+"/plugins/"+this.manifest.id;
        const path=dir+"/pre-0.7-recovery.json";
        if(!await adapter.exists(path)){
          await adapter.write(path,JSON.stringify({archive:legacy,dailyNotes:data.dailyNotes,allocations:data.allocations}));
        }
      }
      this.state=normalizeArchive({sessions:[],defaults:data?.defaults||legacy?.defaults||ZERO().defaults});
      this.state.defaults.simple.noteEstimates={};
      this.calendar={since:data?.calendarSince||today(),urls:this.app.loadLocalStorage?.("tempo-pomodoro:calendars")||[]};
      this.dailyNotes=Object.create(null);
      this.allocations=[];
      this.timerFlags=data?.timerFlags||{};
      this.resourceJournal=data?.resourceJournal??null;
      this.noteFlags=data?.noteFlags||{};
      this.compact = typeof data?.ui?.compact === "boolean" ? data.ui.compact : Platform.isMobile;
      this.layout = ["auto","side","wide"].includes(data?.ui?.layout) ? data.ui.layout : "auto";
      this.timerStyle=["digits","ring"].includes(data?.ui?.timerStyle)?data.ui.timerStyle:"bar";
      this.clockSize=["small","large"].includes(data?.ui?.clockSize)?data.ui.clockSize:"medium";
      this.audioKind = ["white","brown","rain","fire"].includes(data?.audio?.kind) ? data.audio.kind : "brown";
      const savedVolume=Number(data?.audio?.volume);
      this.audioVolume=data?.audio?.volume!==undefined&&Number.isFinite(savedVolume)
        ? Math.max(0,Math.min(100,Math.round(savedVolume))) : 25;
      this.chimeEnabled=data?.notifications?.sound!==false;
      this.breakSettings=normalizeBreakSettings(data?.immersiveBreak,!data||Object.keys(data).length===0);
    } catch (error) {
      new Notice("TEMPVS: dati non validi, archivio lasciato intatto. " + error.message, 10000);
      throw error;
    }
    this.einkStorageKey="tempvs:eink:"+ (this.app.vault?.getName?.()||"");
    try {
      this.eink=(this.app.loadLocalStorage ? this.app.loadLocalStorage("tempo-pomodoro:eink")
        : window.localStorage?.getItem(this.einkStorageKey))==="on";
    }catch{this.eink=false;}
    this.einkHidden=document.hidden;
    this.ambient=new TempoAmbientAudio(()=>this.refreshAudioControls());
    this.chime=new FocusEndChime();
    this.breakOverlay=new ImmersiveBreak(this.breakSettings,()=>{
      this.updateClock();this.persist().catch(e=>new Notice('TEMPVS: '+e.message));
    });
    this.breakOverlay.onSuspend=()=>this.togglePause().catch(e=>new Notice(e.message));
    this.breakOverlay.mountTaskPicker=(container,session,phase,stillOpen)=>mountBreakResourcePicker(this,container,session,phase,stillOpen);
    this.breakResourceOptions=(session,phase)=>breakSessionOptions(this,session,phase);
    this.confirmBreakResource=(session,phase,initial,reference,alive)=>confirmBreakResource(this,session,phase,initial,reference,alive);
    this.lastTick = Date.now();
    this.lastSave = Date.now();
    // Establish the starting phase without issuing a notification on plugin reload.
    this.lastNoticeCheck = Date.now();
    this.lastNotifiedPhase = this.currentNoticePhase(new Date(this.lastNoticeCheck));
    this.dirty = false;
    this.writeChain = Promise.resolve();
    this.estimates=new NoteEstimates(this);
    this.registerEditorExtension?.(syntaxExtension(()=>this.config.areas));
    this.routines=new RoutineControl(this);
    this.registerMarkdownCodeBlockProcessor('tempvs-routine',(source,el)=>{
      try{
        const steps=routineSteps(source);
        const total=steps.reduce((n,step)=>n+step.seconds,0);
        el.createEl('strong',{text:'Routine · '+readableDuration(total)});
        const list=el.createEl('ol');
        for(const step of steps)list.createEl('li',{text:step.label+' · '+readableDuration(step.seconds)});
      }catch(error){el.createEl('small',{text:error.message,attr:{role:'alert'}});}
    });
    this.daily=new DailyBlocks(this);this.daily.start();installAlternate(this);
    this.calendarImport=new CalendarImport(this,async url=>(await requestUrl({url,method:"GET"})).text);
    const syncCalendars=()=>{if(this.calendar.urls.length)this.calendarImport.sync().catch(e=>new Notice(e.message));};
    this.app.workspace.onLayoutReady?.(async()=>{
      await this.daily.ready;
      await this.persist();
      syncCalendars();
      if(this.daily.routineSources?.size)await this.routines.review().catch(e=>new Notice(e.message));
    });
    this.syncCalendars=syncCalendars;
    if(this.app.vault?.on)this.registerEvent(this.app.vault.on("create",file=>{
      if(!this.calendar.urls.length||!this.daily.panelDay(file))return;
      window.clearTimeout(this.calendarDebounce);
      this.calendarDebounce=window.setTimeout(syncCalendars,2000);
    }));
    this.updateCalendarInterval();
    this.addCommand({id:"refresh-google-calendars",name:"Aggiorna Google Calendar",callback:syncCalendars});
    this.registerView(VIEW_TYPE, leaf => new TempvsView(leaf, this));
    this.addSettingTab(new TempvsSettings(this.app,this));
    this.addCommand({id:"parser-guide",name:"Guida alla sintassi TEMPVS",callback:()=>new ParserGuide(this.app).open()});
    this.addCommand({ id: "open-tempvs", name: "Apri timer TEMPVS", callback: () => this.openView() });
    this.addCommand({ id: "pause-tempvs", name: "Pausa o riprendi TEMPVS", callback: () => this.togglePause().catch(e => new Notice(e.message)) });
    this.addCommand({ id: "finish-tempvs", name: "Concludi sessione TEMPVS", callback: () => this.finish().catch(e => new Notice(e.message)) });
    this.addCommand({id:"toggle-compact-view",name:"Espandi o compatta il pannello TEMPVS",callback:()=>this.setCompact(!this.compact)});
    this.addRibbonIcon("timer", "Apri TEMPVS", () => this.openView());
    // Status bar is not exposed by the Obsidian API on mobile.
    if (!Platform.isMobile) {
      this.status = this.addStatusBarItem();
      this.status.addClass("tempvs-status");
      this.status.setAttribute("role", "button");
      this.status.setAttribute("tabindex", "0");
      this.status.addEventListener("click", () => this.openView());
      this.status.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.openView(); } });
    }
    this.updateClock();
    const layoutChanged=()=>{if(this.eink)this.refresh();};
    if(this.app.workspace.on){
      this.registerEvent(this.app.workspace.on("layout-change",layoutChanged));
      this.registerEvent(this.app.workspace.on("active-leaf-change",layoutChanged));
    }
    // iPadOS/WebKit requires a real user gesture before Web Audio can become audible.
    // Prepare the cue on normal interaction, independently from ambient sounds.
    const armChime=()=>{if(this.chimeEnabled)this.chime.arm();};
    this.registerDomEvent(document, "pointerdown", armChime);
    this.registerDomEvent(document, "touchstart", armChime);
    this.registerDomEvent(document, "keydown", armChime);
    this.registerDomEvent(document, "visibilitychange", () => {
      this.syncBreak();
      if(this.eink){
        this.record();
        this.einkHidden=document.hidden;
        this.updateClock();
        if(!document.hidden)this.refresh(true);
      }else if(!document.hidden){this.tick();this.refresh(true);}
    });
    this.refresh(true);

  }
  setCalendarUrls(urls){
    this.app.saveLocalStorage("tempo-pomodoro:calendars",urls);
    this.calendar.urls=urls;
    this.updateCalendarInterval();
  }
  updateCalendarInterval(){
    if(this.calendarInterval)window.clearInterval(this.calendarInterval);
    this.calendarInterval=this.calendar.urls.length?window.setInterval(this.syncCalendars,15*60*1000):null;
  }
  get config() { return this.state.defaults.simple; }
  setEink(value){
    this.record();
    this.eink=value;
    this.einkHidden=document.hidden;
    try{
      if(this.app.saveLocalStorage)this.app.saveLocalStorage("tempo-pomodoro:eink",value?"on":"off");
      else window.localStorage.setItem(this.einkStorageKey,value?"on":"off");
    }catch{new Notice("Preferenza e-ink applicata per questa apertura di Obsidian.");}
    this.lastNoticeCheck=Date.now();
    this.lastNotifiedPhase=this.currentNoticePhase(new Date(this.lastNoticeCheck));
    this.refresh(true);
  }
  visibleTimers(){
    if(document.hidden)return [];
    return this.app.workspace.getLeavesOfType(VIEW_TYPE).map(leaf=>leaf.view).filter(view=>
      view?.timerVisible && view.containerEl.getClientRects().length &&
      (!view.containerEl.checkVisibility || view.containerEl.checkVisibility({visibilityProperty:true})));
  }
  updateClock(){
    if(this.clockStopped)return;
    const visible=this.eink?this.visibleTimers():[];
    const active=this.eink&&(visible.length||this.breakOverlay?.visible)?this.active():null;
    const mode=!this.eink?"regular":active&&!active.paused?"digits":"off";
    if(mode!==this.clockMode){
      if(this.clockHandle!=null)window.clearInterval(this.clockHandle);
      this.clockHandle=null;
      this.clockMode=mode;
      if(mode==="regular")this.clockHandle=window.setInterval(()=>this.tick(),1000);
      if(mode==="digits")this.clockHandle=window.setInterval(()=>{
        const views=this.visibleTimers(),session=this.active();
        this.syncBreak(session);
        if((!views.length&&!this.breakOverlay?.visible)||!session||session.paused){this.updateClock();return;}
        if(session.nativeRoutine||session.continuous||session.headingTimer||session.resourceSequence||this.headingContext(session)){this.record();if(this.dirty&&Date.now()-this.lastSave>=15000){this.lastSave=Date.now();this.persist().catch(e=>new Notice(e.message));}this.refresh();return;}
        const digits=mmss(getPhase(session).remaining);
        for(const view of views){
          const clock=view.containerEl.querySelector(".tempvs-clock");
          if(clock&&clock.textContent!==digits)clock.textContent=digits;
        }
      },1000);
    }
    if(this.eink && !visible.length && this.ambient.playing)this.ambient.stop();
  }
  scheduleBoundary(){
    if(this.clockStopped)return;
    const now=Date.now(),date=new Date(now);
    let next=Infinity;
    if(this.eink){
      for(const session of this.state.sessions){
        if(session.finished||session.dailyRetired||session.manualSuperseded)continue;
        const {start,end}=sessionBounds(session);
        if(session.headingTimer){
          const h=headingClockView(session,now);
          if(!session.paused&&!h.awaiting&&!h.hold&&!session.headingTimer.doneAt)next=Math.min(next,now+Math.max(1,Math.min(+h.phase.end-now,h.current&&h.phase.kind==='work'?h.remaining*1000:Infinity)));
        }else if(+start>now)next=Math.min(next,+start);
        else if(+end>now)next=Math.min(next,session.paused?+end:+getPhase(session,date).end);
      }
    }
    // An already due alarm may be queued behind this layout event.
    if(this.eink && this.boundaryAt!=null && this.boundaryAt<=now)return;
    if(next===this.boundaryAt)return;
    window.clearTimeout(this.boundaryHandle);
    this.boundaryAt=next;
    if(!Number.isFinite(next))return;
    this.boundaryHandle=window.setTimeout(()=>{
      this.boundaryAt=null;
      if(this.clockStopped||!this.eink)return;
      const fired=Date.now();
      if(fired>=next){
        const current=this.currentNoticePhase(new Date(fired));
        if(!document.hidden && current && current.start===next && fired-next<=8000){
          const session=this.state.sessions.find(item=>item.id===current.id);
          const beginning=+sessionBounds(session).start===next;
          this.showPhaseNotice(current,beginning);
        }
        this.record();
        if(this.dirty)this.persist().catch(e=>new Notice(e.message));
      }
      this.refresh(true);
    },Math.min(2147483647,Math.max(1,next-now)));
  }
  currentNoticePhase(now = new Date()) {
    const active = this.active();
    if (!active || active.paused) return null;
    if(active.resourceSequence&&(!activeResource(active.resourceSequence)||active.resourceClock?.remainingMs===0))return null;
    const phase = clockPhase(active, now);
    return { id: active.id, kind: phase.kind, start: +phase.start, area: active.area || active.title };
  }
  notifyPhaseTransition(nowMs = Date.now()) {
    const current = this.currentNoticePhase(new Date(nowMs));
    const previous = this.lastNotifiedPhase;
    const gap = nowMs - this.lastNoticeCheck;
    this.lastNotifiedPhase = current;
    this.lastNoticeCheck = nowMs;
    // No late or duplicate alerts after sleep, reload, syncing, or tab inactivity.
    if (!current || !previous || current.id !== previous.id ||
        current.kind === previous.kind || gap < 0 || gap > 8000 ||
        nowMs - current.start < 0 || nowMs - current.start > 8000 ||
        document.hidden) return;
    this.showPhaseNotice(current,false);
  }
  showPhaseNotice(current,beginning){
    const message = beginning ? "TEMPVS · Inizia la sessione — " + current.area : current.kind === "break"
      ? "TEMPVS · Inizia la pausa — " + current.area
      : "TEMPVS · Riprende la concentrazione — " + current.area;
    new Notice(message, 6500);
    if(this.chimeEnabled)void this.chime.play(current.kind).catch(error=>
      console.warn("TEMPVS: avviso acustico non disponibile",error));
  }
  refreshAudioControls(){
    for(const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE))leaf.view?.updateSoundControls?.();
  }
  syncAmbient(now=new Date()){
    if(!this.ambient?.playing)return;
    const pending=this.state.sessions.filter(s=>!s.finished);
    const active=pending.find(s=>s.resourceClock||s.headingTimer&&!s.headingTimer.doneAt)||getActiveSession(pending,now);
    this.ambient.setAudible(Boolean(active&&!active.paused&&clockPhase(active,now).kind==="work"));
    this.refreshAudioControls();
  }
  async toggleAmbient(){
    if(this.ambient.playing){this.ambient.stop(.9);return;}
    const active=this.active();
    const audible=Boolean(active&&!active.paused&&clockKind(active)==="work");
    const started=this.ambient.start(this.audioKind,this.audioVolume/100,audible);
    if(!(await started))new Notice("Impossibile avviare l'audio: verifica i permessi su Obsidian e iPadOS.");
    else this.syncAmbient();
  }
  async selectAmbient(kind){
    if(!["white","brown","rain","fire"].includes(kind))return;
    this.audioKind=kind;
    const restarted=this.ambient.playing?this.ambient.start(kind,this.audioVolume/100,
      getAmbientFocusMode(this.state.sessions.filter(s=>!s.finished))==="focus"&&!this.active()?.paused):null;
    if(restarted&&!(await restarted))new Notice("Impossibile cambiare il rumore ambientale.");
    this.syncAmbient();
    await this.persist();
  }
  adjustAmbientVolume(value){
    if(!Number.isFinite(value))return;
    this.audioVolume=Math.max(0,Math.min(100,Math.round(value)));
    this.ambient.setVolume(this.audioVolume/100);
  }
  active() {
    const pending=this.elasticWrite&&this.state.sessions.find(s=>s.id===this.elasticId&&!s.finished);
    const native=this.state.sessions.find(s=>s.nativeRoutine&&!s.finished&&!s.dailyRetired&&!s.manualSuperseded&&
      (s.nativeRoutine.at||this.routines?.current(s))&&+sessionBounds(s).start<=Date.now());
    if(native)return native;
    const session = this.state.sessions.find(s=>s.resourceClock&&!s.finished&&!s.dailyRetired&&!s.manualSuperseded)||this.state.sessions.find(s=>s.headingTimer&&!s.finished&&!s.headingTimer.doneAt)||pending||getActiveSession(this.state.sessions.filter(s => !s.finished&&!s.headingTimer?.doneAt));
    return session || null;
  }
  headingTimerView(session) {return headingClockView(session);}
  headingContext(session){
    const row=session&&this.state.history.find(r=>r.sessionId===session.id&&r.registerBlock===session.noteBlockId);
    if(!this.taskSync||!row?.canonical||row.resourceSequence||!headingTaskCandidate(row))return null;
    const binding=this.daily?.bindings[row.registerBlock];
    return binding&&{row,source:binding.path};
  }
  headingPlan(context,x,closing=false){
    const session=this.state.sessions.find(s=>s.id===context.row.sessionId);
    const productive=remainingHeadingBudget(session,x.cursor);
    const unused=closing&&x.current?Math.max(0,x.current.seconds-x.elapsed):0;
    return planHeadingTasks(this,context.row,context.source,Math.min(productive,Math.max(0,x.budget-x.allocated+unused)),x.keys);
  }
  updateHeadingQueue(context,x,closing=false){
    const plan=this.headingPlan(context,x,closing);
    x.next=(plan?.segments||[]).map(({key,path,label,seconds,mode})=>({key,path,label,seconds,mode}));
    return plan?.segments?.[0];
  }
  async acquireHeading(session,context,x,advance,segment){
    const match=this.timerKey(session),previous=x.current;
    const identified=segment&&await identifyHeadingSegment(this,segment);
    const live=this.state.sessions.find(s=>s.id===session.id);
    if(this.clockStopped||!live||this.timerKey(live)!==match||live.finished||live.paused||
       (advance?live.headingTimer!==x||x.current!==previous:live.headingTimer||this.active()?.id!==live.id))return;
    if(!advance&&!identified)return;
    if(identified){
      const ctx=this.headingContext(live);
      const ready=ctx&&this.headingPlan(ctx,x,advance).segments[0];
      if(!ready||ready.key!==identified.key)throw Error('Idoneità della task in aggiornamento. Riprova dopo la sincronizzazione.');
      identified.seconds=ready.seconds;
      identified.mode=ready.mode;
    }
    const at=Date.now();
    if(advance)advanceHeadingClock(live,at,at-x.lastAt<=15000);
    else live.headingTimer=x;
    selectHeadingSegment(x,identified);
    x.next=x.next.slice(identified?1:0);
    this.dirty=true;
    await this.persist();
    this.refresh(true);
  }
  maybeStartHeading(session,now){
    if(!session||session.finished||session.paused||this.headingWrite||this.daily?.indexing||this.daily?.applying||
       this.clockStopped||this.changing||!this.taskSync||!this.daily)return;
    const context=this.headingContext(session);
    if(!context)return;
    if(this.headingScanId===session.id&&now-this.headingScanAt<5000)return;
    this.headingScanAt=now;this.headingScanId=session.id;
    const x=session.headingTimer;
    if(x){
      this.updateHeadingQueue(context,x);
      if(x.current||!x.next.length||x.doneAt||clockKind(session)!=='work')return;
    }
    const at=Math.max(now-this.lastTick>15000?now:this.lastTick,+sessionBounds(session).start);
    const budget=x?.budget??remainingHeadingBudget(session,at);
    if(!budget)return;
    const clock=x||createHeadingClock(session,at,budget);
    const segment=this.updateHeadingQueue(context,clock);
    if(!segment)return;
    this.headingPendingId=session.id;
    this.headingWrite=this.acquireHeading(session,context,clock,Boolean(x),segment).catch(e=>{
      if(this.headingError!==e.message)new Notice('TEMPVS: '+e.message);
      this.headingError=e.message;
    }).finally(()=>{this.headingWrite=null;});
  }
  async headingTimerAction(action,expected){
    if(this.headingWrite)await this.headingWrite;
    const session=this.active(),x=session?.headingTimer;
    if(!x||!x.current||session.paused||clockKind(session)!=='work'||x.current.path!==expected)
      throw Error('Il segmento corrente è cambiato.');
    this.record(false);
    if(action==='continue'){
      if(!headingClockView(session).awaiting)return;
      x.hold=true;this.dirty=true;await this.persist();this.refresh(true);return;
    }
    if(action!=='next')throw Error('Azione timer non valida.');
    const context=this.headingContext(session);
    if(!context)throw Error('Associazione della sessione modificata.');
    this.headingPendingId=session.id;
    this.headingWrite=this.acquireHeading(session,context,x,true,this.updateHeadingQueue(context,x,true));
    try {await this.headingWrite;} finally {this.headingWrite=null;}
  }
  taskClock(s,phase){
    const routine=this.routines?.view(s);
    if(routine)return mmss(routine.remaining);
    const task=!DAILY_AUTHORITY&&s?.resourceClock?.task;
    if(task&&phase.kind==='work'){
      const delta=task.estimateMs-task.elapsedMs;
      return delta<0?'+'+mmss(Math.floor(-delta/1000)):mmss(Math.ceil(delta/1000));
    }
    const h=this.headingTimerView(s);if(h?.current&&phase.kind==='work')return h.hold?'+'+mmss(h.overrun):mmss(Math.ceil(h.remaining));
    const info=s?.continuous&&phase.kind==='work'?sequenceView(s):null;
    return info?.current?(info.overrun>0?'+'+mmss(Math.floor(info.overrun)):mmss(Math.ceil(info.remaining))):mmss(phase.remaining);
  }
  taskDone(member){return Boolean(this.taskSync&&liveTask(this,member)?.done);}
  taskCompletionChanged(){
    const s=this.active();
    if(s&&skipCompletedSequence(s,m=>this.taskDone(m))){this.dirty=true;this.persist().catch(e=>new Notice(e.message));}
    this.refresh(true);
  }
  async completeCurrentTask(expected){
    if(!this.taskSync)throw Error("Sessione storica: usa la nota associata.");
    await this.elasticWrite;
    this.record(false);const s=this.active(),info=s?.continuous&&sequenceView(s);
    const task=info?.current&&liveTask(this,info.current);
    if(expected&&info?.current?.path!==expected)throw Error('La task corrente è cambiata; usa la checkbox nell’agenda per completare quella precedente.');
    if(!task||task.done||s.paused||this.breakOverlay?.visible||getPhase(s).kind!=='work')throw Error('Nessuna task in corso da completare.');
    await this.taskSync.complete(task);
  }
  maybeExtend(s,now){
    if(this.elasticWrite||this.daily?.indexing||this.daily?.applying||this.changing||!this.daily||this.clockStopped)return;
    if(s?.headingTimer||!extensionNeeded(s,now,m=>this.taskDone(m)))return;
    if(this.elasticFailedAt===+sessionBounds(s).end)return;
    this.elasticId=s.id;
    this.elasticWrite=extendTaskSession(this.daily,s.id).catch(e=>{
      this.elasticFailedAt=+sessionBounds(s).end;new Notice('TEMPVS: '+e.message);
    }).finally(()=>{this.elasticWrite=null;this.elasticId=null;this.refresh(true);});
  }
  async openView(forceLayout = false) {
    let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (forceLayout && leaf) { leaf.detach(); leaf = null; }
    if (!leaf) {
      leaf = this.layout === "wide" ? this.app.workspace.getLeaf(true) : (this.app.workspace.getRightLeaf(false) || this.app.workspace.getLeaf(true));
      if (!leaf) return;
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    leaf.view?.selectDay?.(today());
    await this.app.workspace.revealLeaf(leaf);
  }
  openSettings() { this.app.setting?.open(); this.app.setting?.openTabById(this.manifest.id); }
  syncBreak(session=this.active(),phase=session?clockPhase(session):null){if(this.clockStopped){this.breakOverlay?.destroy();return;}this.breakOverlay?.sync(session,phase,this.eink);}
  refresh(full = false) {
    this.syncBreak();
    this.updateClock();
    this.scheduleBoundary();
    if(this.pendingCompletions?.size&&!this.completing&&Date.now()-(this.completionRetry||0)>15000){this.completionRetry=Date.now();this.queueCompleted(new Map());}
    this.syncAmbient();
    const session = this.active();
    const phase = session ? clockPhase(session) : null;
    if (this.status) {
      this.status.textContent = this.eink ? "TEMPVS" : phase ? "TEMPVS · " + this.taskClock(session,phase) + " · " + (session.area || session.title) : "TEMPVS · pronto";
      this.status.setAttribute("aria-label", "Apri TEMPVS");
    }
    const views=this.eink?this.visibleTimers():this.app.workspace.getLeavesOfType(VIEW_TYPE).map(leaf=>leaf.view);
    for(const view of views)view?.update?.(full);
    if(full)this.daily?.refresh();
  }
  maybeStartResourceRoutine(now){
    if(!this.taskSync)return;
    if(!DAILY_AUTHORITY||this.routineWrite||this.daily?.indexing||this.daily?.applying||this.changing||!this.daily||this.clockStopped)return;
    const s=this.active(),row=s&&this.state.history.find(r=>r.sessionId===s.id&&r.registerBlock===s.noteBlockId);
    if(!s||s.nativeRoutine||s.resourceSequence||this.headingContext(s)||!routineCandidate(row)||s.paused||s.actualSeconds>0)return;
    const bounds=sessionBounds(s);
    if(now<+bounds.start||now-+bounds.start>15000||now>=+bounds.end)return;
    this.routineAttempted??=new Set();
    if(this.routineAttempted.has(s.id))return;
    const b=this.daily.bindings[s.noteBlockId],model=this.taskSync.resourceTasks(row.linkedNotes[0],b?.path||'');
    if(model?.mode!=='routine')return;
    this.routineAttempted.add(s.id);this.routineId=s.id;
    this.routineWrite=activateResourceRoutine(this,s.id,now).catch(e=>{new Notice('TEMPVS: '+e.message);return false;})
     .finally(()=>{this.routineWrite=null;this.routineId=null;this.refresh(true);});
  }
  record(allowExtend=true) {
    const now = Date.now();
    const heading=this.active();
    if(heading?.nativeRoutine){
      if(!this.changing)this.routines.tick(heading,now);
      this.lastTick=now;
      return;
    }
    if(this.taskSync&&allowExtend)this.maybeStartHeading(heading,now);
    if(this.taskSync)this.maybeStartResourceRoutine(now);
    if (now <= this.lastTick) { this.lastTick = now; return; }
    const hidden=Boolean(this.eink&&this.einkHidden);
    const completed=new Map();
    const pending=this.elasticWrite&&this.state.sessions.find(s=>s.id===this.elasticId);
    const until=pending?Math.min(now,+sessionBounds(pending).end):now;
    for (const s of this.state.sessions) {
      if(s.nativeRoutine)continue;
      if(this.resourceEditing===s.id||this.resourceTaskChanging===s.id)continue;
      if(this.routineWrite&&this.routineId===s.id||this.headingWrite&&this.headingPendingId===s.id&&!s.headingTimer)continue;
      if(s.resourceSequence){
        if(!s.finished&&!s.dailyRetired&&!s.manualSuperseded&&heading?.id===s.id&&!this.daily?.indexing&&!this.daily?.applying&&this.resourceEditing!==s.id)
          this.recordResource(s,now,hidden);
        continue;
      }
      if(heading?.resourceClock)continue;
      if(s.headingTimer&&!s.completed){
        const x=s.headingTimer;
        advanceHeadingClock(s,now,!hidden&&(this.eink||now-x.lastAt<=15000));
        this.dirty=true;
        if(x.doneAt&&!this.pendingCompletions?.has(s.id))completed.set(s.id,Math.round((s.actualSeconds||0)+x.breakMs/1000));
        continue;
      }
      if(heading?.headingTimer&&s.id!==heading.id&&+sessionBounds(s).start<=(heading.headingTimer.doneAt||now)&&+sessionBounds(s).end>this.lastTick)continue;
      if(pending&&s.id!==pending.id&&+sessionBounds(s).start>=+sessionBounds(pending).end)continue;
      if(s.continuous&&!s.finished&&+sessionBounds(s).start<until&&+sessionBounds(s).end>this.lastTick&&skipCompletedSequence(s,m=>this.taskDone(m)))this.dirty=true;
      const elapsed = observeCycleWork(s, this.lastTick, until, hidden?0:this.eink ? Infinity : 15000,m=>this.taskDone(m));
      if(s.continuous&&!s.paused&&!s.finished&&+sessionBounds(s).start<until&&+sessionBounds(s).end>this.lastTick)this.dirty=true;
      if (elapsed > 0) { s.actualSeconds = (s.actualSeconds || 0) + elapsed; this.dirty = true; }
      const bounds=sessionBounds(s);
      if(pending&&s.id===pending.id)continue;
      const row=DAILY_AUTHORITY&&s.registerPlanned&&now>=+bounds.end&&!this.pendingCompletions?.has(s.id)?
        this.state.history.find(r=>r.sessionId===s.id&&r.planned&&r.canonical&&!r.continuous&&r.actualWorkSeconds===undefined&&r.cycleAttributions===undefined):null;
      if(!hidden&&(row||s.registerPlanned&&!s.finished&&s.actualSeconds>0&&this.lastTick<+bounds.end&&now>=+bounds.end&&(this.eink||now-this.lastTick<=15000)))completed.set(s.id,Math.round((bounds.end-bounds.start)/1000));
    }
    this.lastTick = until;
    if(completed.size)this.queueCompleted(completed);
    if(this.taskSync&&allowExtend&&!hidden&&!pending)this.maybeExtend(this.active(),now);
  }
  recordResource(session,now,hidden,allowAuto=true){
    const bounds=sessionBounds(session);
    const sequence=session.resourceSequence;
    const note=activeResource(sequence);
    const binding=this.daily?.bindings[session.noteBlockId];
    const model=note&&binding&&this.taskSync?.resourceTasks?.(note,binding.path,session.date,true);
    const units=orderedResourceNodes(model?.units??[],[],model?.mode==='routine')
      .filter(({task,seconds})=>seconds>0&&!task.done&&task.availability==='ready'&&
        (!task.area||task.area.toLowerCase()===session.area.toLowerCase()));
    const mode=session.resourceMode??model?.mode??'ordinary';
    const breakMs=session.breakEnabled===false?0:Math.round((session.customBreakMinutes??session.workMinutes/5)*60000);
    const clock=session.resourceClock??sequence.clock??createResourceClock({
      budgetMs:+bounds.end-+bounds.start,focusMs:Math.round(session.workMinutes*60000),
      breakMs,at:Math.max(+bounds.start,this.lastTick)
    });
    if(now<clock.lastAt)return;
    const visited=clock.visited??[];
    let current=clock.task;
    const pathOf=task=>task.id?task.path+'#^'+task.id:null;
    const wasClosed=current&&model?.units.some(({task})=>pathOf(task)===current.path&&task.done);
    // An external completion has no reliable timestamp. The preceding
    // interval belongs to the task that was active at the previous sample.
    const candidate=!current&&units.find(({task})=>!visited.includes(pathOf(task)));
    const task=candidate?.task;
    if(task?.id)current={path:pathOf(task),label:task.title,estimateMs:Math.round(candidate.seconds*1000),elapsedMs:0,hold:false};
    if(task&&!task.id&&!session.paused&&!this.resourceTaskWrite&&Date.now()>=(session.resourceIdentifyRetry??0)){
      session.resourceIdentifyRetry=Date.now()+15000;
      this.resourceTaskWrite=this.taskSync.identify({...task,actionable:true})
       .catch(error=>new Notice(error.message)).finally(()=>{this.resourceTaskWrite=null;});
    }
    const next=advanceResourceClock({...clock,task:current,visited},sequence,{to:now,
      paused:session.paused||Boolean(task&&!task.id)||this.resourceTaskChanging===session.id,mode,
      measured:!hidden&&(this.eink||now-clock.lastAt<=15000)});
    if(wasClosed){
      next.clock.visited=[...visited,current.path];
      next.clock.task=null;
    }
    session.resourceClock=next.clock;
    session.resourceSequence=next.sequence;
    session.resourceMode=model?.mode??mode;
    session.actualSeconds=resourceSequenceTotals(next.sequence).milliseconds/1000;
    this.dirty=true;
    if(allowAuto&&note&&resourceTasksComplete(model,session.area)&&!session.paused&&!this.breakOverlay?.visible&&
       !this.resourceWrite&&!this.changing&&(session.resourceRetryAt??0)<=now){
      session.resourceRetryAt=now+15000;
      this.resourceWrite=this.daily.editResourceSequence(session.noteBlockId,session.id,{complete:true,automatic:true})
        .catch(error=>new Notice(error.message)).finally(()=>{this.resourceWrite=null;});
    }
  }
  async resourceTaskAction(action,expected){
    if(!this.taskSync)throw Error("Sessione storica: usa la nota associata.");
    const s=this.active(),task=s?.resourceClock?.task;
    if(!task||task.path!==expected||s.paused||this.breakOverlay?.visible||clockKind(s)!=='work'||this.resourceTaskChanging)
      throw Error('La task non è più attiva.');
    this.recordResource(s,Date.now(),Boolean(this.eink&&this.einkHidden),false);
    const clock=s.resourceClock;
    if(clock.task?.path!==expected)throw Error('La task è già conclusa.');
    if(action==='continue'){
      if(clock.task.elapsedMs<clock.task.estimateMs)return;
      clock.task.hold=true;
    }else{
      this.resourceTaskChanging=s.id;
      try{
        if(action==='complete'){
          const live=liveTask(this,{path:expected});
          if(!live)throw Error('Riferimento alla task non disponibile.');
          await this.taskSync.completeResource(live,s.date);
        }
        const current=this.state.sessions.find(session=>session.id===s.id)?.resourceClock;
        if(current?.task?.path!==expected)throw Error('Il timer della task è cambiato.');
        current.lastAt=Date.now();
        current.visited=[...(current.visited??[]),expected];
        current.task=null;
      }finally{this.resourceTaskChanging=null;}
    }
    await this.persist();
    this.refresh(true);
  }
  queueCompleted(completed){
    this.pendingCompletions??=new Map();for(const [id,seconds] of completed)this.pendingCompletions.set(id,seconds);
    if(this.completing)return this.completionWrite;
    if(!this.daily||this.daily.indexing||this.clockStopped)return Promise.resolve();
    const batch=new Map(this.pendingCompletions);this.completing=true;
    this.completionWrite=this.daily.completeSessions(batch).then(()=>{for(const id of batch.keys())this.pendingCompletions.delete(id);}).finally(()=>{this.completing=false;});
    this.completionWrite.catch(e=>new Notice('TEMPVS: '+e.message));
    return this.completionWrite;
  }
  tick() {
    this.notifyPhaseTransition();
    this.record();
    if(this.pendingCompletions?.size&&!this.completing&&Date.now()-(this.completionRetry||0)>15000){this.completionRetry=Date.now();this.queueCompleted(new Map());}
    const now = Date.now();
    if (this.dirty && now - this.lastSave >= 15000) {
      this.persist().catch(e => new Notice("TEMPVS: salvataggio fallito: " + e.message));
      this.lastSave = now;
    }
    if(Math.floor(now/15000)!==Math.floor((now-1000)/15000))this.daily?.refresh();
    this.refresh(Math.floor(now / 60000) !== Math.floor((now-1000)/60000));
  }
  timerKey(s){const b=sessionBounds(s);
    if(s.nativeRoutine)return JSON.stringify(['routine',s.date,s.area,s.timerStartedAt,s.nativeRoutine.path,s.noteBlockId]);
    if(s.resourceSequence&&s.noteBlockId&&s.id)return resourceSessionIdentity(s.noteBlockId,s.id);
    // Optional live timer observations are reusable only for the exact
    // current assignment and timing. They never add a gross ledger credit.
    return JSON.stringify([s.date,s.area,+b.start,+b.end,...(DAILY_AUTHORITY?[s.linkedNotes||[],s.members||null,s.workMinutes,s.breakEnabled,s.customBreakMinutes??null,s.cycleMinutes??null,Boolean(s.continuous),s.cycleAttributions??null]:[])]);
  }
  restoreTimerFlags(sessions,existing){
    for(const s of sessions){
      if(existing.has(s.id)||s.completed)continue;
      if(s.nativeRoutine){
        const flags=this.timerFlags[this.timerKey(s)]?.native;
        if(flags?.source===JSON.stringify(s.nativeRoutine)){
          s.actualSeconds=measuredMs(flags.run)/1000;
          s.paused=Boolean(flags.run.paused);
        }
        continue;
      }
      const flags=this.timerFlags[this.timerKey(s)];
      if(s.resourceSequence){
        if(s.resourceSequence.clock){
          s.resourceClock={...s.resourceSequence.clock,lastAt:Date.now()};
          s.actualSeconds=resourceSequenceTotals(s.resourceSequence).milliseconds/1000;
        }
        const signature=resourceSessionSignature(s,s.resourceSequence);
        if(flags?.resourceClock&&flags.resourceSignature===signature&&flags.resourceSequence){
          const saved=flags.resourceSequence;
          try{
            const prefix=s.resourceSequence.observations;
            if(JSON.stringify(saved.observations.slice(0,prefix.length))!==JSON.stringify(prefix))throw Error('Osservazioni sequenziali divergenti.');
            const totals=resourceSequenceTotals({...saved,clock:flags.resourceClock});
            if(resourceSessionSignature(s,saved)!==signature)throw Error('Sequenza salvata divergente.');
            s.resourceClock={...flags.resourceClock,lastAt:Date.now()};
            s.resourceSequence=saved;
            s.actualSeconds=totals.milliseconds/1000;
            s.paused=flags.paused;
            s.finished=flags.finished;
            if(s.finished){this.pendingCompletions??=new Map();this.pendingCompletions.set(s.id,Math.floor((totals.milliseconds+s.resourceClock.ordinaryBreakMs)/1000));}
          }catch(error){new Notice(error.message);}
        }
        continue;
      }
      if(flags && (flags.headingTimer||flags.until>Date.now())){
        if(flags.headingTimer)s.headingTimer=flags.headingTimer;
        Object.assign(s,{paused:flags.paused,finished:flags.finished,actualSeconds:Math.max(s.actualSeconds||0,flags.actualSeconds||0),phaseSchedule:flags.phaseSchedule,sequenceState:flags.sequenceState,observedCycles:flags.observedCycles});
        if(s.headingTimer)advanceHeadingClock(s,Date.now(),false);
        if(s.continuous&&Number.isFinite(flags.observedAt))observeCycleWork(s,flags.observedAt,this.lastTick,0,m=>this.taskDone(m));
      }
    }
  }
  async persist({duringIndex=false}={}) {
    if(this.daily?.recoveryBlocked)throw Error('Recupero bloccato: osservazioni e journal protetti.');
    if(this.daily?.indexing&&!duringIndex)return;
    const defaults=JSON.parse(JSON.stringify(this.state.defaults));
    delete defaults.simple.noteEstimates;
    const now=Date.now();
    // A daily without a persisted block identifier receives a new transient
    // id on reindex. Recover only a unique observation for the exact same
    // daily, schedule, routine and canonical checkpoint; never match by
    // heading alone or reuse a checkpoint from another occurrence.
    if(DAILY_AUTHORITY){
      const routines=this.state.sessions.filter(s=>s.nativeRoutine&&!s.completed&&!s.finished&&!s.dailyRetired&&!s.manualSuperseded);
      const identity=key=>{try{const fields=JSON.parse(key);return fields.length===6&&fields[0]==='routine'?JSON.stringify(fields.slice(0,5)):null;}catch{return null;}};
      const signature=s=>JSON.stringify([identity(this.timerKey(s)),this.daily.bindings[s.noteBlockId]?.path,JSON.stringify(s.nativeRoutine)]);
      for(const s of routines){
        const key=this.timerKey(s),path=this.daily.bindings[s.noteBlockId]?.path;
        if(!path||this.timerFlags[key]?.native||routines.filter(r=>signature(r)===signature(s)).length!==1)continue;
        const matches=Object.entries(this.timerFlags).filter(([old,flag])=>old!==key&&identity(old)===identity(key)&&
          flag.native?.path===path&&flag.native.source===JSON.stringify(s.nativeRoutine));
        if(matches.length!==1)continue;
        const [old,flags]=matches[0];
        this.timerFlags[key]=flags;delete this.timerFlags[old];
        s.actualSeconds=measuredMs(flags.native.run)/1000;s.paused=Boolean(flags.native.run.paused);
      }
    }
    const currentTimerKeys=DAILY_AUTHORITY?new Set(this.state.sessions.filter(s=>!s.completed&&!s.dailyRetired&&!s.manualSuperseded).map(s=>this.timerKey(s))):null;
    for(const [key,flags] of Object.entries(this.timerFlags))if(!flags.native&&!flags.headingTimer&&!flags.resourceClock&&flags.until<=now||currentTimerKeys&&!currentTimerKeys.has(key))delete this.timerFlags[key];
    for(const session of this.state.sessions){
      const bounds=sessionBounds(session);
      if(session.completed||session.finished){delete this.timerFlags[this.timerKey(session)];continue;}
      if(!session.nativeRoutine&&!session.headingTimer&&!session.resourceClock&&+bounds.end<=now || +bounds.start>now&&!session.phaseSchedule)continue;
      const key=this.timerKey(session);
      // During reindex the daily checkpoint wins. Preserve a matching live
      // observation until the linked heading has actually been resolved.
      if(session.nativeRoutine&&!this.routines?.current(session)&&
         this.timerFlags[key]?.native?.source===JSON.stringify(session.nativeRoutine))continue;
      this.timerFlags[key]={
        ...(this.routines?.current(session)?{native:{path:this.daily.bindings[session.noteBlockId]?.path,
          source:JSON.stringify(session.nativeRoutine),run:this.routines.current(session).run}}:{}),
        ...(session.resourceClock?{resourceClock:session.resourceClock,resourceSequence:session.resourceSequence,
          resourceSignature:resourceSessionSignature(session,session.resourceSequence)}:{}),
        headingTimer:session.headingTimer,until:+bounds.end,observedAt:this.lastTick,paused:!!session.paused,finished:!!session.finished,actualSeconds:session.actualSeconds||0,phaseSchedule:session.phaseSchedule,sequenceState:session.sequenceState,observedCycles:session.observedCycles};
    }
    for(const note of this.estimates?.notes||[]){
      if(note.completed)this.noteFlags[note.path]={completed:true};
      else delete this.noteFlags[note.path];
    }
    const data=JSON.parse(JSON.stringify({format:2,defaults,calendarSince:this.calendar.since,timerFlags:this.timerFlags,noteFlags:this.noteFlags,resourceJournal:this.resourceJournal??null,
      ui:{compact:this.compact,layout:this.layout,timerStyle:this.timerStyle,clockSize:this.clockSize},
      audio:{kind:this.audioKind,volume:this.audioVolume},notifications:{sound:this.chimeEnabled},immersiveBreak:this.breakSettings}));
    const write=this.writeChain.catch(()=>{}).then(()=>this.saveData(data));
    this.writeChain=write;
    await write;
    this.dirty=false;
  }
  async change(mutator) {
    if(this.changing)throw Error('Salvataggio in corso. Attendi prima di riprovare.');
    this.changing=true;
    try {
      this.record();
      const previous=JSON.stringify(this.state);
      const previousAllocations=this.allocations;
      try {mutator();this.state=normalizeArchive(this.state);await this.persist();}
      catch(error){this.state=JSON.parse(previous);this.allocations=previousAllocations;this.refresh(true);throw error;}
      this.refresh(true);
    } finally {this.changing=false;}
    if(!this.daily?.applying)await this.daily?.syncLedgers();
  }
  async setCompact(value){
    this.compact=Boolean(value);
    await this.persist();
    for(const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE))leaf.view?.draw?.();
  }
  remapArea(from,to){
    for(const session of this.state.sessions){
      if(session.area===from)session.area=to;
      if(session.title===from)session.title=to;
    }
    for(const item of this.state.history||[]){
      if(item.area===from)item.area=to;
      if(item.title===from)item.title=to;
    }
    for(const task of this.state.tasks||[])if(task.area===from)task.area=to;
    if(this.state.appearance?.areaColors && Object.prototype.hasOwnProperty.call(this.state.appearance.areaColors,from)){
      if(!Object.prototype.hasOwnProperty.call(this.state.appearance.areaColors,to))
        this.state.appearance.areaColors[to]=this.state.appearance.areaColors[from];
      delete this.state.appearance.areaColors[from];
    }
  }
  async start(area, gross, focus, pause, note, cycleMinutes) {
    if (!this.config.areas.some(a => a.name === area)) throw Error("Area non valida.");
    if (!Number.isInteger(gross) || gross < 1 || gross > 1439) throw Error("Durata lorda non valida.");
    if (!Number.isInteger(focus) || focus < 1 || focus > 240) throw Error("Focus da 1 a 240 minuti.");
    if (pause !== undefined && (!Number.isInteger(pause) || pause < 0 || pause >= gross)) throw Error("Pausa personalizzata non valida.");
    const now=new Date();
    await this.daily.writeAllocation({area,minutes:gross,date:localDateString(now),start:formatTime(now),
      offsetMs:now.getSeconds()*1000+now.getMilliseconds(),cycleMinutes,focusMinutes:cycleMinutes?undefined:focus,
      customBreakMinutes:pause,...(note?.noBreak?{note}:{})});
  }
  async schedule(text, date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error("Data non valida.");
    const requests = parseQuick(text.split('\n').map(line => expandRange(line.trim())).join('\n'), this.config.areas);
    if (!requests.length) throw Error("Inserisci almeno una sessione.");
    if (requests.some(r => !r.start)) throw Error("Per ora specifica +HH:MM per ogni sessione. Le fasce automatiche saranno aggiunte successivamente.");
    await this.scheduleRequests(requests,date);
    new Notice("TEMPVS: " + requests.length + " sessioni programmate.");
  }
  async assignTime(request,date,note,respectBudget=false) {
    if(!validDay(date))throw Error("Data non valida.");
    if(!this.config.areas.some(area=>area.name===request.area))throw Error("Area non valida.");
    if(!Number.isInteger(request.minutes)||request.minutes<1||request.minutes>1439)
      throw Error("Durata da 1 a 1439 minuti.");
    planSessions([request],[],[],this.state.defaults);
    await this.daily.writeAllocation({...request,date},respectBudget);
  }
  allocatedOn(date) {
    const entries=this.daily.allocationsByDay.get(date)||[];
    const unified=this.state.history.flatMap(record=>{
      if(!record.planned||record.start||record.registerDay!==date)return [];
      const binding=this.dailyNotes[record.registerBlock];
      const file=binding&&this.app.vault?.getAbstractFileByPath(binding.path);
      const raw=binding?.source.split(/\r?\n/)[record.sourceRow];
      return file&&raw?[{...record,id:record.sessionId,file,raw,index:record.sourceRow,unified:true}]:[];
    });
    const binding=Object.values(this.dailyNotes).find(b=>b.date===date);
    const file=binding&&this.app.vault?.getAbstractFileByPath(binding.path);
    const free=file?(binding.budgets||[]).flatMap(b=>freeBudgetSessions(b).map(group=>({...group,area:b.area,date,file,
      budgetSession:true,id:JSON.stringify([date,b.areaId,group.seconds])}))):[];
    return [...unified,...entries,...free];
  }
  removeAllocation(entry) {
    if(entry.unified)return this.daily.updateUnifiedAllocation(entry);
    return entry.file?this.daily.consumeAllocation(entry):this.change(()=>{
      this.allocations=this.allocations.filter(item=>item.id!==entry.id);
    });
  }
  async scheduleRequests(requests,date,note) {
    if(!validDay(date))throw Error("Data non valida.");
    this.plannedSessions(requests,date);
    await this.daily.writeAllocations(requests.map(r=>({...r,date})));
  }
  plannedSessions(requests,date) {
    const result=planSessions(requests,[],this.state.sessions.filter(s=>!s.finished&&!s.dailyRetired&&!s.manualSuperseded),
      this.state.defaults,new Date(),uuid,date);
    if(result.remainder||!result.sessions.length)throw Error("Programmazione incompleta.");
    return result.sessions;
  }
  async scheduleAllocation(allocation,start) {
    if(allocation.unified||allocation.budgetSession){
      if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)||new Date(allocation.date+'T'+start)<=new Date())
        throw Error('Scegli un orario futuro per avviare il timer.');
      if(allocation.budgetSession)return this.daily.takeBudgetSession(allocation.file,allocation.date,allocation.area,allocation.seconds,{start});
      return this.daily.updateUnifiedAllocation(allocation,start);
    }
    if(!allocation.file)throw Error('Assegnazione assente dalla daily.');
    await this.daily.migrateAllocationBlock(allocation.file);
    await this.daily.syncFile(allocation.file.path);
    throw Error('La daily usa ora il blocco unificato. Scegli la riga aggiornata per impostare l’orario.');
  }
  async stepSequence(hold,expected) {
    await this.elasticWrite;
    this.record(false);
    const s=this.active();
    if(!s?.continuous||s.paused||getPhase(s).kind!=='work')throw Error("Nessuna task in corso.");
    if(expected&&sequenceView(s).current?.path!==expected)throw Error('La task corrente è già cambiata.');
    await this.change(()=>{if(hold)sequenceHold(s);else sequenceNext(s);skipCompletedSequence(s,m=>this.taskDone(m));});
    this.refresh(true);
  }
  async togglePause() {
    await this.elasticWrite;
    const s = this.active();
    if (!s) throw Error("Nessuna sessione attiva.");
    if(s.nativeRoutine)return this.routines.perform(s,s.paused?'resume':'pause');
    await this.change(() => { s.paused = !s.paused; });
    this.lastNoticeCheck = Date.now();
    this.lastNotifiedPhase = this.currentNoticePhase(new Date(this.lastNoticeCheck));
  }
  async finish() {
    await this.elasticWrite;
    const s = this.active();
    if (!s) throw Error("Nessuna sessione attiva.");
    if(s.nativeRoutine)return this.routines.perform(s,'finish');
    if(this.resourceEditing===s.id||this.resourceTaskChanging===s.id)throw Error('Attendi il salvataggio della risorsa o della task.');
    this.record(false);
    const bounds=sessionBounds(s);
    let seconds=0;
    await this.change(() => { seconds=Math.max(0,Math.min(Math.round((bounds.end-bounds.start)/1000),Math.round((Date.now()-bounds.start)/1000)));if(s.headingTimer){s.headingTimer.doneAt=Date.now();seconds=Math.round((s.actualSeconds||0)+s.headingTimer.breakMs/1000);}if(s.resourceSequence)seconds=Math.floor((resourceSequenceTotals(s.resourceSequence).milliseconds+(s.resourceClock?.ordinaryBreakMs??0))/1000);s.finished = true; s.paused = false; });
    if(s.registerPlanned){await this.queueCompleted(new Map([[s.id,seconds]]));if(this.pendingCompletions?.has(s.id))await this.queueCompleted(new Map());}
    this.lastNoticeCheck = Date.now();
    this.lastNotifiedPhase = this.currentNoticePhase(new Date(this.lastNoticeCheck));
  }
  async removeSession(id) {
    const s = this.state.sessions.find(s => s.id === id);
    if (!s || s.finished || sessionBounds(s).start <= new Date()) throw Error("Puoi eliminare solo sessioni future.");
    await this.daily.editTimedRows(new Map([[id,null]]));
  }
  async onunload() {
    this.clockStopped=true;
    await this.routines?.pending;
    this.breakOverlay?.destroy();
    window.clearTimeout(this.calendarDebounce);
    if(this.calendarInterval)window.clearInterval(this.calendarInterval);
    if(this.clockHandle!=null)window.clearInterval(this.clockHandle);
    window.clearTimeout(this.boundaryHandle);
    await this.headingWrite?.catch(()=>{});
    await this.resourceWrite?.catch(()=>{});
    await this.elasticWrite?.catch(()=>{});
    await this.completionWrite?.catch(()=>{});
    this.daily?.destroy();
    await this.daily?.chain.catch(()=>{});
    this.chime?.destroy();
    this.ambient?.destroy();
    this.record();
    if (this.dirty) await this.persist().catch(e => console.error("TEMPVS:", e));
    await this.writeChain.catch(() => {});
  }
}

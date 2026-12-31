// A view of the existing timer. No independent Pomodoro clock or session mutation.
import {mmss,sessionBounds} from '../core/tempo-core.js';

export function normalizeBreakSettings(saved,newInstallation=false){
 const seconds=Number(saved?.holdSeconds);
 return {enabled:typeof saved?.enabled==='boolean'?saved.enabled:newInstallation,
  holdSeconds:Number.isInteger(seconds)&&seconds>=1&&seconds<=10?seconds:3,
  showProgress:saved?.showProgress!==false,
  dismissed:typeof saved?.dismissed==='string'?saved.dismissed:null,
  ...(saved?.taskPicker===true?{taskPicker:true}:{}),...(saved?.includeUndated===true?{includeUndated:true}:{})};
}
// IDs may be regenerated from Markdown on restart. Clock bounds are durable.
export function breakKey(session,phase){
 if(!session||session.paused||session.finished||phase?.kind!=='break')return null;
 return JSON.stringify([session.area||session.title,+phase.start,+phase.end]);
}
export class ImmersiveBreak{
 constructor(settings,onDismiss,doc=globalThis.document){
  this.settings=settings;this.onDismiss=onDismiss;this.doc=doc;
 }
 get visible(){return Boolean(this.root);}
 sync(session,phase,eink=false,now=Date.now()){
  const key=breakKey(session,phase),doc=this.doc;
  if(!this.settings.enabled||!key||key===this.settings.dismissed||doc?.hidden||
     !doc?.body||!doc.createElement||+phase.end<=now){
   this.close();return;
  }
  if(this.key!==key){this.close();this.open(key,session,phase);}
  if(!this.root)return;
  this.eink=eink;
  this.root.classList.toggle('tempvs-immersive-eink',eink);
  const remaining=Math.max(0,Math.ceil((+phase.end-now)/1000));
  const duration='Durata pausa: '+mmss(Math.ceil((+phase.end-+phase.start)/1000));
  if(this.duration.textContent!==duration)this.duration.textContent=duration;
  const digits=mmss(remaining);
  if(this.clock.textContent!==digits)this.clock.textContent=digits;
  const total=Math.max(1,+phase.end-+phase.start);
  const fraction=Math.min(1,Math.max(0,(now-+phase.start)/total));
  const progress=eink?Math.floor(fraction*20)/20:fraction;
  if(this.progress.value!==progress)this.progress.value=progress;
  this.progress.hidden=!this.settings.showProgress;
  const instruction='Tieni premuto per '+this.settings.holdSeconds+' s';
  if(this.instruction.textContent!==instruction)this.instruction.textContent=instruction;
 }
 open(key,session,phase){
  const doc=this.doc,win=doc.defaultView||globalThis;
  const root=doc.createElement('div');root.className='tempvs-immersive-break';
  root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label','PAVSA');
  const append=(parent,tag,cls,text)=>{
   const el=doc.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;parent.appendChild(el);return el;
  };
  const main=append(root,'div','tempvs-immersive-content');
  append(main,'h1','tempvs-immersive-title','PAVSA');
  const clock=append(main,'div','tempvs-immersive-clock','--:--');
  clock.setAttribute('role','timer');clock.setAttribute('aria-live','off');clock.setAttribute('aria-label','Tempo residuo della pausa');
  this.duration=append(main,'small','tempvs-immersive-duration','');
  const progress=append(main,'progress','tempvs-immersive-progress');progress.max=1;progress.value=0;progress.setAttribute('aria-label','Avanzamento della pausa');
  append(main,'p','tempvs-immersive-prompt','Alzati dalla postazione e distogli lo sguardo dallo schermo.');
  append(main,'p','tempvs-immersive-hint','La schermata si chiuderà automaticamente al termine della pausa.');
  if(this.settings.taskPicker&&this.mountTaskPicker){
   const details=append(main,'details','tempvs-break-task-picker');
   append(details,'summary',null,'Prepara la prossima sessione');
   const panel=append(details,'div','tempvs-break-task-panel');
   details.addEventListener('toggle',()=>{
    panel.replaceChildren();
    if(details.open){const generation={};this.pickerGeneration=generation;
     this.mountTaskPicker(panel,session,phase,()=>this.root===root&&details.open&&this.pickerGeneration===generation);}
    else this.pickerGeneration=null;
   });
  }
  if(this.settings.taskPicker&&this.mountAttribution){
   const details=append(main,'details','tempvs-break-task-picker');
   append(details,'summary',null,'Attribuisci il lavoro appena svolto');
   const panel=append(details,'div','tempvs-break-task-panel');
   let generation;
   details.addEventListener('toggle',()=>{
    panel.replaceChildren();generation={};const current=generation;
    if(details.open)this.mountAttribution(panel,session,phase,()=>this.root===root&&details.open&&generation===current);
   });
  }
  if(session.headingTimer&&this.onSuspend){
   const suspend=append(main,'button','tempvs-immersive-suspend','Sospendi');suspend.type='button';
   suspend.addEventListener('click',()=>this.onSuspend());
  }
  const button=append(main,'button','tempvs-immersive-exit','Torna alle note');button.type='button';
  const instruction=append(main,'span','tempvs-immersive-instruction','Tieni premuto per '+this.settings.holdSeconds+' s');
  instruction.id='tempvs-immersive-instructions';button.setAttribute('aria-describedby',instruction.id);
  const hold=append(main,'progress','tempvs-immersive-hold');hold.max=1;hold.value=0;hold.setAttribute('aria-label','Avanzamento della pressione prolungata');
  this.root=root;this.key=key;this.win=win;this.clock=clock;this.progress=progress;this.button=button;this.hold=hold;this.instruction=instruction;
  this.previousFocus=doc.activeElement;this.listeners=[];
  const on=(el,event,handler,capture=false)=>{el.addEventListener(event,handler,capture);this.listeners.push([el,event,handler,capture]);};
  on(button,'pointerdown',e=>{
   if(e.button!==0||this.holding)return;
   e.preventDefault();button.focus();
   try{button.setPointerCapture(e.pointerId);}catch{}
   this.begin('pointer:'+e.pointerId);
  });
  const stopPointer=e=>{if(this.holding==='pointer:'+e.pointerId)this.cancel();};
  for(const name of ['pointerup','pointercancel','lostpointercapture','pointerleave'])on(button,name,stopPointer);
  on(button,'pointermove',e=>{
   if(this.holding!=='pointer:'+e.pointerId)return;
   const box=button.getBoundingClientRect();
   if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)this.cancel();
  });
  on(button,'keydown',e=>{
   if(e.key!==' '&&e.key!=='Enter')return;
   e.preventDefault();if(!e.repeat&&!this.holding)this.begin('key:'+e.key);
  });
  on(button,'keyup',e=>{
   if(e.key!==' '&&e.key!=='Enter')return;
   e.preventDefault();if(this.holding==='key:'+e.key)this.cancel();
  });
  on(button,'blur',()=>this.cancel());
  on(button,'click',e=>e.preventDefault());
  on(root,'keydown',e=>{
   // Only the dialog handles its own keyboard navigation, never global keys.
   if(e.key==='Tab'){
    e.preventDefault();
    const focusable=[...root.querySelectorAll('summary,button,input,select')].filter(el=>!el.disabled&&el.getClientRects().length);
    const index=focusable.indexOf(doc.activeElement);
    (focusable[(index+(e.shiftKey?-1:1)+focusable.length)%focusable.length]||button).focus();
   }
   e.stopPropagation();
  });
  doc.body.appendChild(root);
  this.inertSiblings=[...doc.body.children].filter(el=>el!==root).map(el=>[el,el.inert]);
  for(const [el] of this.inertSiblings)el.inert=true;
  on(doc,'focusin',e=>{if(!root.contains(e.target))button.focus({preventScroll:true});},true);
  on(doc,'keydown',e=>{if(!root.contains(e.target)||e.metaKey||e.ctrlKey||e.altKey||e.key==='Escape'){
   e.preventDefault();e.stopImmediatePropagation();
  }},true);
  on(root,'keyup',e=>e.stopPropagation());
  button.focus({preventScroll:true});
 }
 begin(kind){
  if(!this.root||this.holding)return;
  this.holding=kind;
  const win=this.win,started=win.performance?.now?.()??Date.now(),duration=this.settings.holdSeconds*1000;
  this.hold.value=0;this.root.classList.add('is-holding');
  this.holdInterval=win.setInterval(()=>{
   if(!this.holding)return;
   const elapsed=(win.performance?.now?.()??Date.now())-started;
   const fraction=Math.min(1,elapsed/duration),shown=this.eink?Math.floor(fraction*10)/10:fraction;
   if(this.hold.value!==shown)this.hold.value=shown;
  },this.eink?180:40);
  this.holdTimeout=win.setTimeout(()=>{
   if(!this.holding||!this.root)return;
   const key=this.key;
   this.settings.dismissed=key;
   this.close();this.onDismiss?.(key);
  },duration);
 }
 cancel(){
  const win=this.win;
  if(win){win.clearTimeout(this.holdTimeout);win.clearInterval(this.holdInterval);}
  this.holdTimeout=null;this.holdInterval=null;this.holding=null;
  if(this.hold)this.hold.value=0;
  this.root?.classList.remove('is-holding');
 }
 close(){
  if(!this.root)return;
  this.cancel();
  for(const [el,event,handler,capture] of this.listeners||[])el.removeEventListener(event,handler,capture);
  for(const [el,previous] of this.inertSiblings||[])el.inert=previous;
  this.inertSiblings=[];
  const focused=this.root.contains(this.doc.activeElement);
  this.root.remove();this.root=null;this.key=null;this.listeners=[];
  if(focused&&this.previousFocus?.isConnected)this.previousFocus.focus?.({preventScroll:true});
  this.previousFocus=null;this.win=null;this.clock=null;this.progress=null;this.button=null;this.hold=null;this.instruction=null;
 }
 destroy(){this.close();}
}

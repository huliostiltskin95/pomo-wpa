// @ts-check
import {Notice} from 'obsidian';
import {sessionBounds} from '../core/tempo-core.js';
import {reorderTimes} from './session-order.js';
import {taskTarget} from './task-syntax.js';

export function orderControls(parent,view,sessions){
 const plugin=view.plugin,now=Date.now();
 const future=sessions.filter(s=>!s.finished&&!s.registerMinutes&&!s.actualSeconds&&+sessionBounds(s).start>now);
 if(future.length<2&&!plugin.daily.lastOrder)return;
 const box=parent.createEl('details',{cls:'tempvs-order'});
 box.open=!!view.orderOpen;box.ontoggle=()=>{if(box.isConnected)view.orderOpen=box.open;};
 box.createEl('summary',{text:'Riordina sessioni'});
 const selected=view.orderSelection??=new Set();
 for(const id of selected)if(!future.some(s=>s.id===id))selected.delete(id);
 const move=async(id,target)=>{
  try{
   if(!selected.has(id))selected.clear();
   selected.add(id);
   const times=reorderTimes(sessions,selected,target);
   if(times.size){view.orderOpen=true;await plugin.daily.moveTimes(times);}
  }catch(e){new Notice(e.message);}
 };
 for(const [index,s] of future.entries()){
  const row=box.createDiv();row.dataset.orderSession=s.id;
  const check=row.createEl('input',{attr:{type:'checkbox','aria-label':'Seleziona '+s.start}});
  check.checked=selected.has(s.id);
  check.onchange=()=>{if(check.checked)selected.add(s.id);else selected.delete(s.id);};
  const handle=row.createEl('button',{text:'⠿',cls:'tempvs-drag-handle',attr:{type:'button','aria-label':'Trascina '+s.start}});
  handle.onpointerdown=e=>{
   if(e.button!==0||view.orderGesture)return;
   e.preventDefault();
   const doc=handle.ownerDocument,pointer=e.pointerId;
   view.orderGesture=true;
   let ready=e.pointerType==='mouse',x=e.clientX,y=e.clientY;
   const timer=setTimeout(()=>{ready=true;handle.setAttribute('aria-pressed','true');},350);
   handle.setPointerCapture(e.pointerId);
   const clear=()=>{
    clearTimeout(timer);handle.removeAttribute('aria-pressed');view.orderGesture=false;
    doc.removeEventListener('pointermove',motion,true);
    doc.removeEventListener('pointerup',finish,true);
    doc.removeEventListener('pointercancel',cancel,true);
    if(view.orderRefreshPending){view.orderRefreshPending=false;view.update(true);}
   };
   const motion=event=>{
    if(event.pointerId===pointer&&!ready&&Math.hypot(event.clientX-x,event.clientY-y)>10)clear();
   };
   const cancel=event=>{if(event.pointerId===pointer)clear();};
   const finish=event=>{
    if(event.pointerId!==pointer)return;
    const hit=doc.elementFromPoint(event.clientX,event.clientY)?.closest('[data-order-session]');
    const target=ready&&hit&&box.contains(hit)?hit.dataset.orderSession:null;
    clear();if(target)void move(s.id,target);
   };
   doc.addEventListener('pointermove',motion,true);
   doc.addEventListener('pointerup',finish,true);
   doc.addEventListener('pointercancel',cancel,true);
  };
  row.createSpan({text:s.start+' · '+(s.linkedNotes?.[0]?.label||s.area)});
  for(const step of [-1,1]){
   const symbol=step<0?'↑':'↓';
   const b=row.createEl('button',{text:symbol,attr:{type:'button','aria-label':'Sposta '+s.start+(step<0?' prima':' dopo')}});
   const target=()=>{let i=index+step;while(future[i]&&selected.has(future[i].id))i+=step;return future[i];};
   b.disabled=!future[index+step];b.onclick=()=>{const t=target();if(t)void move(s.id,t.id);};
  }
  if(taskTarget(s.linkedNotes?.[0])){
   const b=row.createEl('button',{text:'Seleziona task'});
   b.onclick=()=>{selected.clear();for(const t of future)if(t.linkedNotes?.[0]?.path===s.linkedNotes[0].path)selected.add(t.id);
    for(const entry of box.querySelectorAll('[data-order-session]'))entry.querySelector('input').checked=selected.has(entry.dataset.orderSession);};
  }
 }
 if(plugin.daily.lastOrder?.day===view.day){
  const b=box.createEl('button',{text:'Annulla riordino'});
  b.onclick=()=>plugin.daily.undoOrder().catch(e=>new Notice(e.message));
 }
}

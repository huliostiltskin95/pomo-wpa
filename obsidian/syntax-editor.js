import {physicalDailyBlocks} from './daily-plan.js';
import {syntaxTokens,wikiTokens} from './syntax.js';
import {diagnoseCanonicalRegister} from './area-register.js';
import {canonicalBudget,isCanonicalDaily} from './canonical-daily.js';

// Physical source coordinates only. Scoped fences can be combined by the
// daily reader; their synthetic headings are not editor coordinates.
export function editorDiagnosticSpans(block,areas){
 if(block.heading)return [];
 return diagnoseCanonicalRegister(block.source,areas).map(d=>({
  ...d,from:block.start+d.span.start,to:block.start+d.span.end,
  ...(d.focusSpan?{focusFrom:block.start+d.focusSpan.start,focusTo:block.start+d.focusSpan.end}:{})
 }));
}


// Completion is opt-in through the editor's normal completion UI. It never
// inserts values automatically, and is restricted to physical canonical
// budget lines (or the first line of an otherwise empty unscoped block).
export function budgetCompletion(markdown,pos,areas){
 if(!Number.isInteger(pos)||pos<0||pos>markdown.length)return null;
 const from=markdown.lastIndexOf('\n',pos-1)+1;
 const newline=markdown.indexOf('\n',pos);
 const end=newline<0?markdown.length:newline;
 if(markdown.slice(pos,end).replace(/\r$/,'')!=='')return null;
 const line=markdown.slice(from,pos);
 const area=/^([ \t]*@)([^@=+\[\]<>\r\n]*)$/.exec(line);
 const amount=/^[ \t]*@([^@=+\[\]<>\r\n]+?)\s*=\s*(\d+)$/.exec(line);
 if(!area&&!amount)return null;
 const blocks=physicalDailyBlocks(markdown,true);
 if(blocks.length!==1||blocks[0].heading)return null;
 const block=blocks[0];
 if(from<block.start||pos>block.end||from>=block.end)return null;
 const other=markdown.slice(block.start,from)+markdown.slice(end,block.end);
 if(other.trim()&&!isCanonicalDaily(other))return null;
 const used=new Set();
 for(const raw of other.split(/\r?\n/)){
  try{const b=canonicalBudget(raw);if(b)used.add(b.name.toLowerCase());}catch{}
 }
 if(area){
  const prefix=area[2].toLowerCase();
  const options=areas.filter(a=>typeof a.name==='string'&&a.name===a.name.trim()&&
   a.name.toLowerCase().startsWith(prefix)&&!used.has(a.name.toLowerCase())&&
   !/[\r\n<>]/.test(a.name)&&!/^\d/.test(a.name)).flatMap(a=>{
    try{if(!canonicalBudget('@'+a.name+' = 0m'))return [];}catch{return [];}
    return [{label:a.name,type:'variable',apply:a.name+' = ',detail:'Budget lordo'}];
   });
  return options.length?{from:from+area[1].length,to:pos,options,filter:false}:null;
 }
 const name=amount[1].trim().toLowerCase();
 if(used.has(name)||!areas.some(a=>a.name.toLowerCase()===name))return null;
 const options=['m','h'].flatMap(unit=>{
  try{if(!canonicalBudget(line.trim()+unit))return [];}catch{return [];}
  return [{label:amount[2]+unit,type:'unit',detail:unit==='m'?'Minuti':'Ore'}];
 });
 return options.length?{from:pos-amount[2].length,to:pos,options,filter:false}:null;
}

export function syntaxExtension(getAreas=()=>[]){
  const {Decoration,ViewPlugin}=require('@codemirror/view');
  const {EditorState}=require('@codemirror/state');
  const completion=EditorState.languageData.of(()=>[{autocomplete:context=>{
    const line=context.state.doc.lineAt(context.pos);
    if(!/^\s*@/.test(line.text))return null;
    return budgetCompletion(context.state.doc.toString(),context.pos,getAreas());
  }}]);
  const decoration=ViewPlugin.fromClass(class {
    constructor(view){this.rebuild(view,true);}
    update(update){
      if(update.docChanged||update.viewportChanged)this.rebuild(update.view,update.docChanged);
    }
    rebuild(view,documentChanged){
      const doc=view.state.doc;
      if(documentChanged){this.blocks=physicalDailyBlocks(doc.toString(),true);this.diagnosticCache=new Map();}
      const areas=getAreas();
      const areaKey=JSON.stringify(areas.map(a=>[a.id,a.name]));
      if(this.areaKey!==areaKey){this.areaKey=areaKey;this.diagnosticCache=new Map();}
      const combined=this.blocks.some(block=>block.heading);
      const marks=[];
      for(const block of this.blocks){
        for(const visible of view.visibleRanges){
          const from=Math.max(block.start,visible.from),to=Math.min(block.end,visible.to);
          if(from>=to)continue;
          if(!combined){
            if(!this.diagnosticCache.has(block))this.diagnosticCache.set(block,editorDiagnosticSpans(block,areas));
            for(const d of this.diagnosticCache.get(block)){
              const start=Math.max(from,d.focusFrom??d.from),end=Math.min(to,d.focusTo??d.to);
              if(start<end)marks.push(Decoration.mark({
                class:'tempvs-diagnostic-'+d.status,
                attributes:{title:d.message+(d.remedy!==d.message?' '+d.remedy:'')}
              }).range(start,end));
            }
          }
          const first=doc.lineAt(from).number,last=doc.lineAt(to-1).number;
          for(let n=first;n<=last;n++){
            const line=doc.line(n);
            for(const token of syntaxTokens(line.text,areas)){
              const start=Math.max(from,line.from+token.from),end=Math.min(to,line.from+token.to);
              if(start<end)marks.push(Decoration.mark({class:'tempvs-syntax-'+token.kind}).range(start,end));
            }
          }
        }
      }
      this.decorations=Decoration.set(marks,true);
    }
  },{
    decorations:instance=>instance.decorations,
    eventHandlers:{keydown(event,view){
      if(event.isComposing||event.ctrlKey||event.metaKey||event.altKey||!['Enter','Tab'].includes(event.key))return false;
      const selection=view.state.selection;
      if(selection.ranges.length!==1||!selection.main.empty)return false;
      const pos=selection.main.head,doc=view.state.doc,line=doc.lineAt(pos);
      if(!this.blocks.some(block=>line.from>=block.start&&line.from<block.end))return false;
      const list=/^([ \t]*)-([ \t]*)(.*)$/.exec(line.text);
      if(!list)return false;
      const [,indent,space,body]=list;
      let changes,anchor;
      if(event.key==='Tab'){
        if(event.shiftKey){
          const remove=indent.startsWith('\t')?1:Math.min(2,indent.length);
          if(!remove)return false;
          changes={from:line.from,to:line.from+remove,insert:''};anchor=Math.max(line.from,pos-remove);
        }else{changes={from:line.from,insert:'  '};anchor=pos+2;}
      }else{
        if(event.shiftKey||pos!==line.to)return false;
        if(!body.trim()){
          const reduced=indent.endsWith('\t')?indent.slice(0,-1):indent.slice(0,Math.max(0,indent.length-2));
          const insert=indent?reduced+'- ':'';
          changes={from:line.from,to:line.to,insert};anchor=line.from+insert.length;
        }else{
          const insert='\n'+indent+'- ';
          changes={from:pos,insert};anchor=pos+insert.length;
        }
      }
      event.preventDefault();
      view.dispatch({changes,selection:{anchor},scrollIntoView:true});
      return true;
    },mousedown(event,view){
      if(event.button!==0||!(event.metaKey||event.ctrlKey))return false;
      const pos=view.posAtCoords({x:event.clientX,y:event.clientY});
      if(pos==null||!this.blocks.some(block=>pos>=block.start&&pos<block.end))return false;
      const line=view.state.doc.lineAt(pos);
      const link=wikiTokens(line.text).find(token=>pos>=line.from+token.from&&pos<line.from+token.to);
      const {editorInfoField,Notice}=require('obsidian');
      const info=view.state.field(editorInfoField,false);
      if(!link||!info?.file)return false;
      event.preventDefault();
      void info.app.workspace.openLinkText(link.target,info.file.path,false).catch(e=>new Notice(e.message));
      return true;
    }}
  });
  return [decoration,completion];
}

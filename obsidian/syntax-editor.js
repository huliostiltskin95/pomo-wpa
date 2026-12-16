import {physicalDailyBlocks} from './daily-plan.js';
import {syntaxTokens,wikiTokens} from './syntax.js';
import {diagnoseCanonicalRegister} from './area-register.js';

// Physical source coordinates only. Scoped fences can be combined by the
// daily reader; their synthetic headings are not editor coordinates.
export function editorDiagnosticSpans(block,areas){
 if(block.heading)return [];
 return diagnoseCanonicalRegister(block.source,areas).map(d=>({
  ...d,from:block.start+d.span.start,to:block.start+d.span.end,
  ...(d.focusSpan?{focusFrom:block.start+d.focusSpan.start,focusTo:block.start+d.focusSpan.end}:{})
 }));
}

export function syntaxExtension(getAreas=()=>[]){
  const {Decoration,ViewPlugin}=require('@codemirror/view');
  return ViewPlugin.fromClass(class {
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
}

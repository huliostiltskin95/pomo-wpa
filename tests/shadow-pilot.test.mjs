import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan,findDailyBlocks} from '../obsidian/daily-plan.js';
import {projectShadowDay,hasShadowGroups} from '../obsidian/shadow-runtime.js';
import {activateShadowPilot,restoreShadowPilot,shadowPilotStatus,shadowPilotRows,previewShadowPilotRow,applyShadowPilotRow} from '../obsidian/shadow-pilot.js';

const date='2090-10-10',blockId='pilot-block',source='@Studio = 4h\n+09:00 1h (30m) [[A]]',original='# Diario\n\n```TEMPVS\n'+source+'\n```\n\nTesto da conservare.\n';
function fixture({denyJSON=false,completed=false}={}){
 const file={path:'Daily/'+date+'.md',basename:date,extension:'md'},files=new Map(),folders=new Set(),local=new Map();
 let markdown=original;
 const state=normalizeArchive({sessions:[]}),plan=prepareDailyPlan({source,date,blockId,state,candidateGrammar:true,id:(()=>{let n=0;return ()=> 'pilot-'+(++n);})(),now:new Date(date+'T08:00:00')});
 applyDailyPlan(state,plan);
 if(completed)state.history[0].completed=true;
 const adapter={async stat(p){return files.has(p)?{type:'file'}:folders.has(p)?{type:'folder'}:null;},
  async list(p){return {files:[...files.keys()].filter(k=>k.slice(0,k.lastIndexOf('/'))===p),folders:[...folders].filter(k=>k.slice(0,k.lastIndexOf('/'))===p)};},
  async read(p){if(!files.has(p))throw Error('missing');return files.get(p);},
  async mkdir(p){if(folders.has(p))throw Error('EEXIST');folders.add(p);}
 };
 const vault={adapter,async create(p,data){if(denyJSON&&p.endsWith('.json'))throw Error('simulated file permission failure');if(files.has(p))throw Error('EEXIST');files.set(p,data);},
  async process(f,edit){assert.equal(f,file);markdown=edit(markdown);}};
 const plugin={state,app:{vault,workspace:{getLeavesOfType:()=>[]},loadLocalStorage:k=>local.get(k),saveLocalStorage:(k,v)=>local.set(k,structuredClone(v))}};
 const context=()=>({file,date,markdown,block:findDailyBlocks(markdown)[0]});
 plugin.daily={ready:Promise.resolve(),bindings:{[blockId]:{source,date,path:file.path}},bindingId:()=>blockId,context:async()=>context(),queue:fn=>fn(),shadowRuntime:null,
  async applyShadowDay(ctx,id,day){plugin.state=projectShadowDay({day,source:ctx.block.source,blockId:id,state:plugin.state}).state;this.bindings[id]={source:ctx.block.source,date,path:file.path};},
  async syncFile(){const ctx=context();if(!hasShadowGroups(ctx.block.source))return;
   const before=this.bindings[blockId].source;
   const day=before===ctx.block.source?await this.shadowRuntime.readDay(date):await this.shadowRuntime.reconcileExtension({date,previousSource:before,source:ctx.block.source,blockId,state:plugin.state,makeId:(()=>{let n=2;return ()=> 'pilot-'+(++n);})()});
   await this.applyShadowDay(ctx,blockId,day);
  }};
 return {plugin,file,files,local,markdown:()=>markdown};
}
test('R011 pilot: explicit activation in ordinary vault preserves text and IDs, verifies backup, survives restart, and R010 extends a row',async()=>{
 const f=fixture(),p=f.plugin;
 assert.equal(restoreShadowPilot(p),null);assert.equal(shadowPilotStatus(p),null);assert.equal(f.markdown(),original);
 const activation=await activateShadowPilot(p,f.file);
 assert.equal(f.files.get(activation.backupPath),original);
 assert.ok(activation.backupPath.endsWith('.txt'));
 assert.ok(hasShadowGroups(f.markdown()));assert.ok(f.markdown().endsWith('Testo da conservare.\n'));
 assert.deepEqual(p.state.sessions.map(s=>s.id),['pilot-1','pilot-2']);
 assert.equal(shadowPilotStatus(p).head,activation.head);
 p.daily.shadowRuntime=restoreShadowPilot(p);
 const rows=await shadowPilotRows(p),row=rows.rows[0];
 assert.equal(row.raw,'+09:00 1h (30m) [[A]]');
 const args={source:rows.source,groupId:row.id,replacement:row.raw.replace('1h','2h')};
 const preview=await previewShadowPilotRow(p,args);
 assert.equal(preview.created,2);assert.equal(p.state.sessions.length,2);
 const before=f.markdown();
 const result=await applyShadowPilotRow(p,args);
 assert.equal(f.files.get(result.backupPath),before);
 assert.deepEqual(p.state.sessions.map(s=>s.id),['pilot-1','pilot-2','pilot-3','pilot-4']);
 assert.equal(f.markdown(),before.replace('1h (30m)','2h (30m)'));
 assert.equal(shadowPilotStatus(p).pending,null);
 assert.notEqual(shadowPilotStatus(p).head,activation.head);
 await assert.rejects(activateShadowPilot(p,f.file),/già associato/);
});
test('R011 pilot: completed day and failed actual creation leave the original Markdown unmodified',async()=>{
 const old=fixture({completed:true});
 await assert.rejects(activateShadowPilot(old.plugin,old.file),/sole sessioni future|solo su sessioni future/);
 assert.equal(old.markdown(),original);assert.equal(old.files.size,0);
 const denied=fixture({denyJSON:true});
 await assert.rejects(activateShadowPilot(denied.plugin,denied.file),/simulated file permission failure/);
 assert.equal(denied.markdown(),original);assert.equal(shadowPilotStatus(denied.plugin),null);
 assert.deepEqual([...denied.files.values()],[original]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {planHeadingTasks,identifyHeadingSegment} from '../obsidian/heading-task-plan.js';
import {resourceTaskModel} from '../obsidian/resource-task-model.js';
import {resourceOrderKey} from '../obsidian/resource-task-order.js';
import {markdownResourceTaskState} from '../obsidian/resource-task-state.js';
import {fileTasks} from '../obsidian/task-syntax.js';

const row={sessionId:'s',area:'Studio',date:'2099-01-03',planned:true,linkedNotes:[{path:'A#Focus'}]};
function fixture(source,records=[]){
 const files=new Map();
 function index(text){
  const tasks=fileTasks(text,true,{candidate:true}).map(t=>({...t,path:'A.md'}));
  files.set('A.md',tasks);
 }
 index(source);
 const taskSync={files,stats:()=>({rows:records}),resourceTasks(note){
  const tasks=markdownResourceTaskState(files,files.get('A.md'),row.date).tasks;
  const headings=source.split('\n').flatMap((line,index)=>{
   const m=/^(#+) (.*)/.exec(line);
   return m?[{heading:m[2],level:m[1].length,position:{start:{line:index}}}]:[];
  });
  return resourceTaskModel(tasks,headings,[],note.path.split('#')[1]);
 }};
 return {plugin:{taskSync},edit(text){source=text;index(source);}};
}
const plan=(f,capacity,r=row,excluded=[])=>planHeadingTasks(f.plugin,r,'daily.md',capacity,excluded);
test('heading scope, priorities, completed/cancelled, partial residual, no estimates and surplus',()=>{
 const f=fixture('# Focus\n- [ ] Read ⌚30m ^read\n## Sub\n- [ ] Review ⌚20m 🔺\n- [x] Finished ⌚8m\n- [-] Cancelled ⌚3m\n- [ ] Future ⌚5m 🛫 2099-02-01\n- [ ] Plain\n# Other\n- [ ] Out ⌚30m',[
  {sessionId:'past',minutes:5},{sessionId:'manual',planned:true,minutes:3},{sessionId:'s',minutes:15}
 ]);
 const p=plan(f,1800);
 assert.deepEqual(p.segments.map(s=>[s.label,s.seconds,s.remainingSeconds]),[['Review',1200,1200],['Read',600,1320]]);
 assert.equal(p.unassignedSeconds,0);
 assert.equal(plan(f,3600).unassignedSeconds,1080);
 assert.deepEqual(plan(f,3600,{...row,linkedNotes:[...row.linkedNotes,{path:'A#Sub'}]}),plan(f,3600));
});
test('reprojection honors daily order, rechecks dependent eligibility and preserves excluded segments',()=>{
 const base='# Focus\n- [ ] A ⌚2m 🆔 a ^a\n- [ ] B ⌚3m ⛔ a\n- [ ] C ⌚5m ^c';
 const f=fixture(base);
 const preferred={...row,resourceOrder:[resourceOrderKey(f.plugin.taskSync.files.get('A.md').at(-1))]};
 const result=plan(f,900,preferred);
 assert.deepEqual(result.segments.map(s=>s.label),['C','A']);
 const excluded=[result.segments[0].key];
 f.edit(base.replace('[ ] A','[x] A')+'\n- [ ] D ⌚1m');
 const next=plan(f,600,preferred,excluded);
 assert.deepEqual(next.segments.map(s=>s.label),['B','D']);
 assert.deepEqual(plan(f,600,preferred,excluded),next);
});
test('ordinary resources, explicit assignments, and ambiguous headings have no automatic segments',()=>{
 const f=fixture('# Focus\n- [ ] A ⌚2m\n# Focus\n- [ ] B ⌚3m');
 for(const r of [row,{...row,locked:true},{...row,linkedNotes:[{path:'A'}]},{...row,members:[{path:'A#^x'}]}])
  assert.deepEqual(plan(f,60,r),{segments:[],unassignedSeconds:60});
});
test('acquisition preserves estimates and any manual order made before appending the task ID',async()=>{
 const base='# Focus\n- [ ] A ⌚2m\n- [ ] B ⌚3m';
 const f=fixture(base),sync=f.plugin.taskSync;
 const r={...row,resourceOrder:[resourceOrderKey(sync.files.get('A.md').at(-1))]};
 sync.refreshTask=async task=>({task});
 sync.identify=async task=>({...task,id:'new'});
 const first=await identifyHeadingSegment(f.plugin,plan(f,60,r).segments[0]);
 assert.deepEqual([first.note.path,first.note.label,first.seconds,first.remainingSeconds],['A.md#^new','⌚ B',60,180]);
 f.edit(base+' ^new');
 assert.equal(plan(f,60,r).segments[0].key,first.key);
 assert.equal(plan(f,60,r,[first.key]).segments[0].label,'A');
});

test('heading plans preserve the mode of each resource',()=>{
 const f=fixture('# Focus\n- [ ] A ⌚2m ^a\n# Routine\n- [ ] B ⌚2m! ^b');
 const r={...row,linkedNotes:[...row.linkedNotes,{path:'A#Routine'}]};
 assert.deepEqual(plan(f,240,r).segments.map(s=>[s.label,s.mode]),
  [['A','ordinary'],['B','routine']]);
});

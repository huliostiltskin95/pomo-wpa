import test from 'node:test';
import assert from 'node:assert/strict';
import {nextBreakTarget,eligibleBreakTask,dependencyIndex,breakTaskCandidates,semanticTasks,tasksDates} from '../obsidian/break-task-policy.js';
const session={id:'next',date:'2026-12-15',start:'00:05',end:'00:35',noteBlockId:'daily',area:'Studio'};
const t=(suffix='',extra={})=>({line:'- [ ] Leggere ⌚️2x30m '+suffix,path:'nota.md',index:0,count:2,minutes:30,priority:2,...extra});
test('date of next session, including after midnight; overdue allowed',()=>{
 const phase={kind:'break',end:new Date('2026-12-15T00:00')};
 assert.equal(nextBreakTarget([session],phase),session);
 assert.equal(eligibleBreakTask(t('🛫 2026-12-15'),session.date,new Map()),true);
 assert.equal(eligibleBreakTask(t('🛫 2026-12-16'),session.date,new Map()),false);
 assert.equal(eligibleBreakTask(t('⏳ 2026-12-16'),session.date,new Map()),false);
 assert.equal(eligibleBreakTask(t('📅 2026-12-13'),session.date,new Map()),true);
});
test('undated policy and dependency resolution, even without estimates',()=>{
 const deps=dependencyIndex(['- [x] A 🆔 a\n- [ ] B 🆔 b\n- [-] C 🆔 c','- [x] D 🆔 dup\n- [x] E 🆔 dup']);
 assert.equal(eligibleBreakTask(t('',{depends:['a','c']}),session.date,deps,{includeUndated:true}),true);
 for(const id of ['b','missing','dup'])assert.equal(eligibleBreakTask(t('',{depends:[id]}),session.date,deps,{includeUndated:true}),false);
 assert.equal(eligibleBreakTask(t(),session.date,deps),false);
 assert.equal(eligibleBreakTask(t('',{done:true}),session.date,deps,{includeUndated:true}),false);
});
test('multi-session tasks stay visible and ranking respects priority',()=>{
 const candidates=breakTaskCandidates([t('📅 2026-12-14',{priority:5}),t('📅 2026-12-15',{count:1,index:1})],session,new Map());
 assert.equal(candidates.length,2);assert.equal(candidates[0].fits,false);assert.equal(candidates[1].fits,true);
});
test('internal pause targets only the next work cycle',()=>{
 const active={...session,date:'2026-12-14',start:'23:00',end:'00:30',workMinutes:25,breakEnabled:true};
 const target=nextBreakTarget([active],{kind:'break',end:new Date('2026-12-14T23:30')},active);
 assert.equal(target.internalBoundary,+new Date('2026-12-14T23:30'));
 assert.equal(+new Date(target.timerEndsAt),+new Date('2026-12-15T00:00'));
});

test('only default actionable checkbox statuses are eligible',()=>{
 for(const status of [' ','/'])assert.equal(eligibleBreakTask(t('',{line:'- ['+status+'] Task'}),session.date,new Map(),{includeUndated:true}),true);
 for(const status of ['x','-','>','?'])assert.equal(eligibleBreakTask(t('',{line:'- ['+status+'] Task'}),session.date,new Map(),{includeUndated:true}),false);
});

test('native Tasks metadata respects custom status, inferred date and fresh text',()=>{
 const line='- [?] Leggere ⌚️2x30m';
 const native=[{path:'nota.md',lineNumber:0,originalMarkdown:line,status:{type:'IN_PROGRESS'},scheduled:{formatAsDate:()=>session.date},dependsOn:['a']},
  {path:'dep.md',lineNumber:0,originalMarkdown:'- [z] A',status:{type:'NON_TASK'},id:'a'}];
 const docs=new Map([['nota.md',[line]],['dep.md',['- [z] A']]]);
 const parsed=semanticTasks(native,docs,[t('',{line})]);
 assert.equal(eligibleBreakTask(parsed.tasks[0],session.date,parsed.deps),true);
 assert.equal(eligibleBreakTask(parsed.tasks[0],'2026-12-14',parsed.deps),false);
 docs.set('dep.md',['- [ ] A']);
 const changed=semanticTasks(native,docs,[t('',{line})]);
 assert.equal(eligibleBreakTask(changed.tasks[0],session.date,changed.deps),false);
 assert.deepEqual(tasksDates('- [ ] T [start:: 2026-12-15] (due:: 2026-12-18)'),{start:'2026-12-15',scheduled:undefined,due:'2026-12-18'});
});

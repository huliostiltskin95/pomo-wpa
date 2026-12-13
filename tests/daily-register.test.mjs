import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeArchive} from '../core/tempo-simple.js';
import {prepareDailyPlan,applyDailyPlan} from '../obsidian/daily-plan.js';
import {creditedWork,parseRegister} from '../obsidian/daily-register.js';



test('ripartizione esatta e orario per sessione',()=>{
 const areas=normalizeArchive({sessions:[]}).defaults.simple.areas;
 const rows=parseRegister('Studio @1h = 7\n-\n- 23:55 [[A]]',areas);
 assert.deepEqual(rows.map(r=>r.minutes),[9,9,9,9,8,8,8]);
 assert.equal(rows[0].start,null);assert.equal(rows[2].dayOffset,1);
 assert.throws(()=>parseRegister('Studio @1h = 1\n- [[A]]\n- [[B]]',areas));
});

import {freeBudgetSessions,parseAreaRegister} from '../obsidian/area-register.js';
import {getPhase,sessionBounds} from '../core/tempo-core.js';

































test('anche un recinto per area può fissare la durata per la giornata',async()=>{
 const {findDailyBlocks,replaceDailyBlock}=await import('../obsidian/daily-plan.js');
 const md='~~~TEMPVS @Studio = 4h -30m\r\n09:00-10:10\r\n~~~\r\nAppunti';
 const [block]=findDailyBlocks(md);
 const p=prepareDailyPlan({state:normalizeArchive({sessions:[]}),source:block.source,date:'2099-12-05',blockId:'daily'});
 assert.deepEqual(p.records.map(r=>r.minutes),[30,30,10]);
 assert.equal(replaceDailyBlock(md,block,block.source+' x1'),md.replace('09:00-10:10','09:00-10:10 x1'));
});

test('area-only daily budgets, unassigned cycles, midnight and correction preserve gross duration',()=>{
 const state=normalizeArchive({sessions:[]}),date='2099-11-15',blockId='area';
 const source='@Studio = 5h\n+23:30 1h\n+ 1h (40m)\n@Lavoro = 2h\n+14:00 30m';
 const plan=prepareDailyPlan({state,source,date,blockId});
 assert.equal(plan.budgets[0].assigned,7200);
 assert.equal(plan.records.filter(r=>!r.start).length,2);
 assert.equal(plan.sessions.length,3);
 assert.equal(plan.sessions.find(s=>s.start==='00:00').date,'2099-11-16');
 applyDailyPlan(state,plan);
 const changed=prepareDailyPlan({state,source:source.replace('+14:00 30m','+15:00 30m'),date,blockId,previousSource:source});
 applyDailyPlan(state,changed);
 assert.equal(state.sessions.length,3);assert.equal(state.history.reduce((n,r)=>n+r.minutes,0),150);
 assert.throws(()=>prepareDailyPlan({state,source:source.replace('+14:00 30m','+23:45 30m'),date,blockId}));
});

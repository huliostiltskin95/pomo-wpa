import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeBreakSettings,breakKey,ImmersiveBreak} from '../obsidian/immersive-break.js';
import {getPhase} from '../core/tempo-core.js';
const session={id:'a',title:'Studio',area:'Studio',date:'2026-12-10',start:'09:00',end:'09:30',workMinutes:25,breakEnabled:true};
const at=new Date('2026-12-10T09:26:00'),phase=getPhase(session,at);
test('immersive settings default on for fresh install and off for existing data',()=>{
 assert.deepEqual(normalizeBreakSettings(null,true),{enabled:true,holdSeconds:3,showProgress:true,dismissed:null});
 assert.equal(normalizeBreakSettings(null,false).enabled,false);
 assert.equal(normalizeBreakSettings({holdSeconds:11}).holdSeconds,3);
 assert.equal(normalizeBreakSettings({holdSeconds:1,showProgress:false,enabled:true}).showProgress,false);
});
test('pause identity survives generated IDs and does not apply to work or stopped timers',()=>{
 const key=breakKey(session,phase);assert.ok(key);
 assert.equal(breakKey({...session,id:'new'},phase),key);
 assert.equal(breakKey({...session,finished:true},phase),null);
 assert.equal(breakKey({...session,paused:true},phase),null);
 assert.equal(breakKey(session,getPhase(session,new Date('2026-12-10T09:00:00'))),null);
 assert.notEqual(breakKey({...session,start:'10:00',end:'10:30'},getPhase({...session,start:'10:00',end:'10:30'},new Date('2026-12-10T10:26:00'))),key);
});
test('no DOM is required on a platform without a window or while hidden',()=>{
 const view=new ImmersiveBreak(normalizeBreakSettings(null,true),()=>{}, {hidden:true});
 view.sync(session,phase,false,+at);assert.equal(view.visible,false);view.destroy();
});

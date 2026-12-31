import {sessionTasks} from '../obsidian/shared-ui.js';
// Historical integration only. Never imported by the installable entry point.
import Tempvs from '../obsidian/main.js';
import {Notice} from 'obsidian';
import {DAILY_AUTHORITY} from '../obsidian/pilot-profile.js';
import {mountBreakAttribution,attributionSnapshot,saveBreakAttribution} from '../obsidian/break-attribution.js';
import {TaskSync} from '../obsidian/task-sync.js';
import {openTaskAtCursor} from '../obsidian/task-ui.js';
import {mountBreakTaskPicker,snapshot,confirmBreakSelection,mountBreakResourcePicker,confirmBreakResource,breakSessionOptions} from '../obsidian/break-task-picker.js';
export default class HistoricalPlugin extends Tempvs {
  async onload(){
    this.taskSync=new TaskSync(this);
    this.legacySessionTasks=sessionTasks;
    await super.onload();
    this.prepareBreakTasks=(session,phase,settings=this.breakSettings)=>snapshot(this,session,phase,settings);
    this.confirmBreakTasks=(session,phase,settings,initial,selected)=>confirmBreakSelection(this,session,phase,settings,initial,selected);
    this.breakOverlay.mountTaskPicker=(container,session,phase,stillOpen)=>DAILY_AUTHORITY?mountBreakResourcePicker(this,container,session,phase,stillOpen):mountBreakTaskPicker(this,container,session,phase,this.breakSettings,stillOpen);
    this.prepareBreakAttribution=(session,phase)=>attributionSnapshot(this,session,phase);
    this.confirmBreakAttribution=(session,phase,initial,selection)=>saveBreakAttribution(this,session,phase,initial,selection);
    if(!DAILY_AUTHORITY)this.breakOverlay.mountAttribution=(container,session,phase,stillOpen)=>mountBreakAttribution(this,container,session,phase,stillOpen);
    this.addCommand({id:"plan-task-at-cursor",name:"Pianifica task sotto il cursore",editorCallback:(editor,view)=>openTaskAtCursor(this,editor,view.file).catch(e=>new Notice(e.message))});
  }
  async onunload(){
    this.taskSync?.destroy?.();
    await super.onunload();
  }
}

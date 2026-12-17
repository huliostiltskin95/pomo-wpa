import {decorateCompletion} from './retrospective.js';
import {formatCanonicalRow} from './canonical-daily.js';
import {withMembers} from './shared-sessions.js';
import {formatTime,localDateString,sessionBounds} from '../core/tempo-core.js';

/** @param {any} row @param {any} session @param {string} date @param {Date|null} [override] */
export function canonicalSessionLine(row,session,date,override){
 const start=override===undefined?(session?sessionBounds(session).start:null):override;
 const tomorrow=new Date(date+'T12:00');tomorrow.setDate(tomorrow.getDate()+1);
 if(start&&localDateString(start)!==date&&localDateString(start)!==localDateString(tomorrow))
  throw Error('L’orario non appartiene alla giornata o al giorno seguente.');
 const line=formatCanonicalRow({minutes:row.minutes,cycleMinutes:row.minutes,visibleNoBreak:row.visibleNoBreak,
  linkedNotes:row.completed?[]:row.linkedNotes||[],id:'slot-'+(row.sessionId||row.id),
  start:start&&formatTime(start),dayOffset:start&&localDateString(start)!==date,
  offsetMs:start&&start.getSeconds()*1000+start.getMilliseconds()});
 const decorated=decorateCompletion(line,row);
 return row.members===undefined?decorated:withMembers(decorated,row.sessionId||row.id,row.members,row.locked,row.continuous,row.pauseMode,row.actualWorkSeconds,row.cycleAttributions,row.resourceOrder);
}

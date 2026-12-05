// Adapt the short forms at the input boundary so IDs, credits and write-back
// still use the same planners as existing notes.
const activity = /^([^\[\]]+?)\s+(\d+(?:[.,]\d+)?[hms])(?:\s+x(\d+))?(?:\s+(\d\d:\d\d))?\s+((?:\[\[[^\[\]]+\]\](?:\s+|$))+)$/i;
const range = /^([^\[\]]+?)\s+(\d\d:\d\d\s*-\s*\d\d:\d\d)\s+(\d+(?:[.,]\d+)?[hm])(?=\s|$)/i;

// The area may have spaces. Wikilinks delimit the end of its name.
const timeRange = /^(\d\d:\d\d\s*-\s*\d\d:\d\d)\s+(\d+(?:[.,]\d+)?[hm])\s+([^\[\]]+?)(\s+\[\[.*)?$/i;
const timedActivity = /^(?:(\d\d:\d\d)\s+)?(\d+(?:[.,]\d+)?[hms])(?:\s+x(\d+))?\s+([^\[\]]+?)\s+((?:\[\[[^\[\]]+\]\](?:\s+|$))+)$/i;

export function usesTimeRange(line) {
  return timeRange.test(line.trim());
}

export function timeFirstArea(line) {
  const text = line.trim();
  const match = timeRange.exec(text) || timedActivity.exec(text);
  if (!match) return null;
  const name = match.length === 5 ? match[3] : match[4];
  const prefix = text.slice(0, text.indexOf('[[') < 0 ? text.length : text.indexOf('[[')).trimEnd();
  const end = line.indexOf(text) + prefix.length;
  return {from: end - name.length, to: end};
}

export function expandRange(line) {
  if (usesTimeRange(line)) return line.replace(timeRange, '$3 +$1 -$2$4');
  return line.replace(range, '$1 +$2 -$3');
}

const calendarTime = String.raw`(Tutto il giorno|\d\d:\d\d–\d\d:\d\d)`;
const calendarEntry = new RegExp('^Google Calendar · '+calendarTime+' · (.+)$');
const legacyCalendarEntry = new RegExp('^Calendar · '+calendarTime+String.raw` · (.*?) <!-- gcal:[\w-]+(?: area:[^ ]+)? -->$`);
export const matchCalendarEntry = line => calendarEntry.exec(line) || legacyCalendarEntry.exec(line);
export const isReminder = line => Boolean(matchCalendarEntry(line)) || /^\s*\[\[[^\[\]\n|]+(?:\|[^\[\]\n|]+)?\]\]\s*$/.test(line);

// An explicit @area distinguishes a flexible allocation from credited time.
export function flexibleAllocation(line) {
  if(isReminder(line))return null;
  const links = line.match(/\[\[[^\[\]\n]+\]\]/g) || [];
  if (links.length > 1) return null;
  const fields = (links.length ? line.replace(links[0], ' ') : line).trim().split(/\s+/);
  const duration = fields.filter(field => /^\d+(?:[.,]\d+)?[hm]$/i.test(field));
  const clock = fields.filter(field => /^\+?(?:[01]\d|2[0-3]):[0-5]\d$/.test(field));
  // Keep the note-estimate form @Studio 2h available.
  if (fields[0]?.startsWith('@') && !links.length && !clock.length) return null;
  if (duration.length !== 1 || clock.length > 1) return null;
  const area = fields.filter(field => field !== duration[0] && field !== clock[0]).join(' ');
  if (!/^@[^@\s\d+\-=[\]]+(?: [^@+\-=[\]]+)*$/u.test(area)) return null;
  return ['-', ...links, '@' + duration[0], ...(clock.length ? ['+' + clock[0].replace(/^\+/, '')] : []), area].join(' ');
}

export function timeFirstRow(line) {
  const wiki=/\[\[[^\[\]]+\]\]/g;
  const links=line.match(wiki)||[];
  const fields=line.replace(wiki,' ').trim().split(/\s+/);
  const clocks=fields.filter(value=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value));
  if(clocks.length>1||fields.length!==clocks.length+1)return null;
  const length=fields.find(value=>value!==clocks[0]);
  const match=/^(?:(\d+)[x×])?(\d+(?:[.,]\d+)?[hm])$/i.exec(length||'');
  if(!match)return null;
  return {start:clocks[0],count:Number(match[1]??1),repeated:match[1]!==undefined,duration:match[2],links:links.join(' ')};
}

export function expandDailyLine(line) {
  const interval=/^((?:[01]\d|2[0-3]):[0-5]\d)\s*-\s*((?:[01]\d|2[0-3]):[0-5]\d)(?:\s+(\+1d))?(?:\s+(\[\[[^\[\]]+\]\]))?$/.exec(line.trim());
  if(interval){
    const minutes=clock=>Number(clock.slice(0,2))*60+Number(clock.slice(3));
    const duration=(minutes(interval[2])-minutes(interval[1])+1440)%1440;
    return ['-',interval[4],'@'+duration+'m','+'+interval[1],interval[3]].filter(Boolean).join(' ');
  }
  const timer = /^(@\d+(?:[.,]\d+)?[hm])\s+(\+(?:[01]\d|2[0-3]):[0-5]\d)(?:\s+(\[\[[^\[\]]+\]\]))?$/i.exec(line.trim());
  if (timer) return ['-', timer[3], timer[1], timer[2]].filter(Boolean).join(' ');
  if(timeFirstRow(line))return line;
  const allocation = flexibleAllocation(line);
  if (allocation) return allocation;
  const expanded = expandRange(line);
  if (expanded !== line) return expanded;
  const timed = timedActivity.exec(line);
  if (timed) {
    const [, start, duration, count, area, links] = timed;
    line = area + ' ' + duration + (count ? ' x' + count : '') +
      (start ? ' ' + start : '') + ' ' + links;
  }
  const match = activity.exec(line);
  if (!match) return line;
  const [, area, duration, count, start, links] = match;
  return '- ' + links.trim() + ' ' + duration + (count ? ' = ' + count : '') +
    (start ? ' +' + start : '') + ' @' + area;
}

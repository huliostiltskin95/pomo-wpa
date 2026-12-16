/**
 * Tempo Core
 * Pure scheduling and Pomodoro calculations shared by the PWA and Obsidian.
 * No DOM, browser storage, notifications, or platform-specific APIs.
 */
export const DEFAULTS = Object.freeze({ workMinutes: 25, breakEnabled: true });

export function localDateString(date = new Date()) {
  const y = date.getFullYear(), m = String(date.getMonth() + 1).padStart(2, "0"), d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
export function timeToMinutes(value) {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return NaN;
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}
// Convert an already identified decimal duration token without imposing a
// caller's rounding, range or cycle policy. Compound durations are a separate
// grammar. Keep decimal comma and the existing h/min/m units.
export function decimalDurationMinutes(value, unit) {
  if(typeof value !== "string" || !/^\d+(?:[.,]\d+)?$/.test(value) ||
     typeof unit !== "string" || !/^(?:h|min|m)$/i.test(unit)) return NaN;
  return Number(value.replace(",", ".")) * (unit.toLowerCase() === "h" ? 60 : 1);
}
// A civil clock label, not a local Date: the caller keeps the day offset.
export function clockFromMinutes(minutes) {
  if(!Number.isSafeInteger(minutes) || minutes < 0) throw Error("Minuti orari non validi.");
  const dayMinute = minutes % 1440;
  return String(Math.floor(dayMinute / 60)).padStart(2, "0") + ":" + String(dayMinute % 60).padStart(2, "0");
}
// Civil clock interval, deliberately independent of dates and DST.
// Equal clocks are zero here; callers choose whether they mean a full day.
export function clockIntervalMinutes(start, end) {
  const from = timeToMinutes(start), until = timeToMinutes(end);
  return (until - from + 1440) % 1440;
}
export function isCalendarDate(value) {
  if(typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}
// Source offsets are UTF-16, zero-based and end-exclusive; line/column are 1-based.
export function sourceDiagnostic(code, message, line, lineOffset, start, end) {
  return {code, message, line, column:start+1, endColumn:end+1, span:{start:lineOffset+start,end:lineOffset+end}};
}
export function formatDiagnostic(diagnostic) {
  return 'Riga '+diagnostic.line+': '+diagnostic.message;
}
export function dateTime(date, time) {
  const [y, mo, d] = date.split("-").map(Number), [h, mi] = time.split(":").map(Number);
  return new Date(y, mo - 1, d, h, mi, 0, 0);
}
export function formatTime(date) { return new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit" }).format(date); }
export function formatDate(value) {
  const [y, m, d] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", month: "short" }).format(new Date(y, m - 1, d));
}
export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}
export function clampInt(value, min, max, fallback) {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}
export function durationLabel(minutes) {
  const seconds = Math.round(minutes*60), whole = Math.floor(seconds/60), rest = seconds%60;
  return whole+' min'+(rest?' '+rest+' s':'');
}
export function pauseMinutes(work) { return work / 5; }
export function normalizeSession(session) {
  if (!session || typeof session !== "object" || Array.isArray(session)) return session;
  return { ...session, breakEnabled: session.breakEnabled !== undefined ? Boolean(session.breakEnabled) : true };
}
export function validSession(session) {
  if (!session || typeof session.id !== "string" || !session.id.trim() ||
      typeof session.title !== "string" || !session.title.trim() ||
      typeof session.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(session.date) ||
      !(session.cycleMinutes !== undefined && session.workMinutes === session.cycleMinutes*5/6) &&
      (!Number.isInteger(session.workMinutes) || session.workMinutes < 1 || session.workMinutes > 240)) return false;
  if (session.cycleMinutes !== undefined) {
    const seconds = Math.round(session.cycleMinutes * 60);
    const validLength = session.registerPlanned
      ? seconds >= 1 && seconds <= 86400 && session.cycleMinutes === seconds / 60
      : Number.isInteger(session.cycleMinutes) && session.cycleMinutes >= 1 && session.cycleMinutes <= 1439;
    if (!validLength || session.cycleMinutes <= session.workMinutes || session.customBreakMinutes !== undefined) return false;
  }
  if (!isCalendarDate(session.date)) return false;
  const start = timeToMinutes(session.start), end = timeToMinutes(session.end);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
  if (session.customBreakMinutes !== undefined &&
      (!Number.isInteger(session.customBreakMinutes) || session.customBreakMinutes < 0 ||
       session.customBreakMinutes > (sessionBounds(session).end-sessionBounds(session).start)/60000)) return false;
  return true;
}
export function sessionDurationMinutes(session) {
  const minutes = clockIntervalMinutes(session.start, session.end);
  return Number.isFinite(minutes) ? minutes || 1440 : NaN;
}
export function sessionBounds(session) {
  // Immediate timers retain second precision; scheduled sessions keep local calendar times.
  if (session.timerStartedAt && session.timerEndsAt) {
    const start = new Date(session.timerStartedAt), end = new Date(session.timerEndsAt);
    if (Number.isFinite(+start) && Number.isFinite(+end) && end > start) return { start, end };
  }
  const start = dateTime(session.date, session.start);
  const end = dateTime(session.date, session.end);
  if (timeToMinutes(session.end) <= timeToMinutes(session.start)) end.setDate(end.getDate() + 1);
  return { start, end };
}
export function getSessionStatus(session, now = new Date()) {
  const { start, end } = sessionBounds(session);
  if (now < start) return "upcoming";
  if (now >= end) return "finished";
  return "active";
}
export function sortSessions(sessions) {
  return [...sessions].sort((a, b) => sessionBounds(a).start - sessionBounds(b).start);
}
export function getActiveSession(sessions, now = new Date()) {
  return sortSessions(sessions.filter(session => getSessionStatus(session, now) === "active"))[0] || null;
}
export function getNextSession(sessions, now = new Date()) {
  return sortSessions(sessions.filter(session => getSessionStatus(session, now) === "upcoming"))[0] || null;
}
export function getPhase(session, now = new Date()) {
  const { start, end } = sessionBounds(session);
  if (session.phaseSchedule) {
    // The timer keeps its original cadence when its daily row is divided.
    const phase = getPhase(session.phaseSchedule, now);
    const phaseEnd = new Date(Math.min(+end, +phase.end));
    return {...phase, end:phaseEnd, remaining:Math.max(0,Math.ceil((phaseEnd-now)/1000)),
      sessionEnd:end, totalRemaining:Math.max(0,Math.ceil((end-now)/1000))};
  }
  if (session.customBreakMinutes !== undefined) {
    const boundary = new Date(+end-session.customBreakMinutes*60000);
    const isBreak = session.customBreakMinutes > 0 && now >= boundary;
    const phaseStart = isBreak ? boundary : start, phaseEnd = isBreak ? end : boundary;
    return {kind:isBreak?'break':'work',label:isBreak?'Pausa':'Concentrazione',start:phaseStart,end:phaseEnd,
      remaining:Math.max(0,Math.ceil((phaseEnd-now)/1000)),
      progress:Math.min(100,Math.max(0,(now-phaseStart)/Math.max(1,phaseEnd-phaseStart)*100)),
      sessionEnd:end,totalRemaining:Math.max(0,Math.ceil((end-now)/1000))};
  }
  // Daily cycles split whole seconds between focus and pause, preserving their deadline.
  const grossSeconds = session.registerPlanned && session.cycleMinutes ? Math.round(session.cycleMinutes*60) : 0;
  const workMs = grossSeconds ? Math.round(grossSeconds*5/6)*1000 :
    Math.round(session.registerMinutes ? (end-start)*5/6 : session.workMinutes*60000);
  const elapsed = Math.max(0, now - start);
  const remainingSession = Math.max(0, end - now);
  if (!session.breakEnabled) {
    return { kind: "work", label: "Concentrazione", start, end,
      remaining: Math.max(0, Math.ceil(remainingSession / 1000)),
      progress: Math.min(100, elapsed / Math.max(1, end - start) * 100),
      sessionEnd: end, totalRemaining: Math.ceil(remainingSession / 1000) };
  }
  const breakMs = grossSeconds ? grossSeconds*1000-workMs : session.registerMinutes ? (end-start)-workMs : Math.round((session.cycleMinutes!==undefined?session.cycleMinutes-session.workMinutes:pauseMinutes(session.workMinutes)) * 60000);
  const cycleMs = workMs + breakMs;
  const cycleIndex = Math.floor(elapsed / cycleMs);
  const within = elapsed % cycleMs;
  const isWork = within < workMs;
  const phaseDuration = isWork ? workMs : breakMs;
  const phaseElapsed = isWork ? within : within - workMs;
  const phaseStart = new Date(start.getTime() + cycleIndex * cycleMs + (isWork ? 0 : workMs));
  const theoreticalEnd = new Date(phaseStart.getTime() + phaseDuration);
  const phaseEnd = theoreticalEnd < end ? theoreticalEnd : end;
  return { kind: isWork ? "work" : "break", label: isWork ? "Concentrazione" : "Pausa",
    start: phaseStart, end: phaseEnd, remaining: Math.max(0, Math.ceil((phaseEnd - now) / 1000)),
    progress: Math.min(100, Math.max(0, phaseElapsed / phaseDuration * 100)),
    sessionEnd: end, totalRemaining: Math.ceil(remainingSession / 1000) };
}
export function mmss(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const minutes = Math.floor(total / 60), remainder = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}
export function sessionsOverlap(a, b) {
  const aa = sessionBounds(a), bb = sessionBounds(b);
  return aa.start < bb.end && aa.end > bb.start;
}
export function hasSessionOverlaps(sessions) {
  const sorted = sortSessions(sessions);
  let furthestEnd = -Infinity;
  for (const session of sorted) {
    const { start, end } = sessionBounds(session);
    if (start.getTime() < furthestEnd) return true;
    furthestEnd = Math.max(furthestEnd, end.getTime());
  }
  return false;
}

/**
 * Determines whether armed ambient audio should be audible, temporarily muted,
 * or stopped because no further scheduled focus remains.
 */
export function getAmbientFocusMode(sessions, now = new Date()) {
  const active = getActiveSession(sessions, now);
  if (active) {
    const phase = getPhase(active, now);
    if (phase.kind === "work") return "focus";
    if (phase.end.getTime() < sessionBounds(active).end.getTime()) return "waiting";
  }
  return getNextSession(sessions, now) ? "waiting" : "finished";
}

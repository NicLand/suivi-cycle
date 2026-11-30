// Stockage local (localStorage). Aucune donnée ne quitte l'appareil.
import { DEFAULT_SETTINGS, cleanEntry } from './cycle.js';
import { THEME_IDS, DEFAULT_THEME } from './themes.js';

const KEY = 'suivi-cycle:data';
export const SCHEMA_VERSION = 2;

export const DEFAULT_REMINDERS = Object.freeze({
  periodNotice: true, // prévenir avant les règles prévues
  noticeDays: 2,
  noticeTime: '09:00',
  logReminder: 'period', // 'off' | 'daily' | 'period' (pendant les règles en cours ou prévues)
  logTime: '20:00',
  discreet: false, // textes neutres (écran verrouillé, agenda partagé)
  calendarApp: '', // 'apple' | 'google' ; vide = selon l'appareil
});

export function emptyData() {
  return {
    version: SCHEMA_VERSION,
    settings: { ...DEFAULT_SETTINGS, theme: DEFAULT_THEME, reminders: { ...DEFAULT_REMINDERS } },
    days: {},
  };
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function clampInt(v, min, max, def) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

export function normalizeReminders(r = {}) {
  const d = DEFAULT_REMINDERS;
  return {
    periodNotice: typeof r.periodNotice === 'boolean' ? r.periodNotice : d.periodNotice,
    noticeDays: clampInt(r.noticeDays, 0, 7, d.noticeDays),
    noticeTime: TIME_RE.test(r.noticeTime) ? r.noticeTime : d.noticeTime,
    logReminder: ['off', 'daily', 'period'].includes(r.logReminder) ? r.logReminder : d.logReminder,
    logTime: TIME_RE.test(r.logTime) ? r.logTime : d.logTime,
    discreet: typeof r.discreet === 'boolean' ? r.discreet : d.discreet,
    calendarApp: ['apple', 'google'].includes(r.calendarApp) ? r.calendarApp : '',
  };
}

/** Valide et normalise un objet de données (issu du stockage ou d'un import). */
export function normalize(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.days !== 'object' || raw.days === null) {
    throw new Error('Format de données invalide.');
  }
  const data = emptyData();
  const s = raw.settings || {};
  data.settings.cycleLength = clampInt(s.cycleLength, 15, 90, DEFAULT_SETTINGS.cycleLength);
  data.settings.periodLength = clampInt(s.periodLength, 1, 15, DEFAULT_SETTINGS.periodLength);
  data.settings.reminders = normalizeReminders(s.reminders);
  data.settings.theme = THEME_IDS.includes(s.theme) ? s.theme : DEFAULT_THEME;

  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  for (const [date, entry] of Object.entries(raw.days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !entry || typeof entry !== 'object') continue;
    const clean = cleanEntry({
      flow: str(entry.flow, 20),
      periodEnd: entry.periodEnd === true,
      symptoms: Array.isArray(entry.symptoms) ? entry.symptoms.map((t) => str(t, 60)).filter(Boolean) : [],
      note: str(entry.note, 4000),
    });
    if (clean) data.days[date] = clean;
  }
  return data;
}

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? normalize(JSON.parse(raw)) : emptyData();
  } catch (err) {
    console.error('Lecture des données impossible', err);
    return emptyData();
  }
}

export function save(data) {
  localStorage.setItem(KEY, JSON.stringify(data));
}

export function clearAll() {
  localStorage.removeItem(KEY);
}

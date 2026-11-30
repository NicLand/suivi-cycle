import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { computeState, addDays } from '../js/cycle.js';
import { buildSchedule, buildICS } from '../js/reminders.js';
import { emptyData } from '../js/storage.js';

function sampleData(reminders = {}) {
  const data = emptyData();
  Object.assign(data.settings.reminders, reminders);
  for (const s of ['2026-09-01', '2026-09-29', '2026-10-27']) {
    data.days[s] = { flow: 'heavy' };
    data.days[addDays(s, 4)] = { periodEnd: true };
  }
  return data;
}

// Charge sw.js dans un bac à sable pour tester sa fonction pure dueReminders.
function loadSW() {
  const ctx = { self: { addEventListener() {}, location: { origin: 'https://x' } }, caches: {}, URL, Response };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), ctx);
  return ctx.dueReminders;
}

test('planning : rappel des règles N jours avant', () => {
  const data = sampleData({ noticeDays: 3, noticeTime: '08:30' });
  const today = '2026-11-10';
  const s = buildSchedule(data, computeState(data, today), today);
  assert.deepEqual(s.period, { date: '2026-11-24', notifyOn: '2026-11-21', at: 510 });
  assert.equal(s.log.mode, 'period');
  assert.ok(s.log.dates.includes('2026-11-24'));
  assert.ok(s.log.dates.includes('2026-11-28'));
  assert.ok(!s.log.dates.includes('2026-11-29'));
});

test('planning : rappels désactivés', () => {
  const data = sampleData({ periodNotice: false, logReminder: 'off' });
  const s = buildSchedule(data, computeState(data, '2026-11-10'), '2026-11-10');
  assert.equal(s.period, null);
  assert.equal(s.log, null);
});

test('service worker : notification au bon moment, une seule fois', () => {
  const due = loadSW();
  const schedule = { period: { date: '2026-11-24', notifyOn: '2026-11-22', at: 540 }, log: null };
  assert.equal(due(schedule, new Date(2026, 10, 21, 12, 0)).length, 0); // trop tôt
  assert.equal(due(schedule, new Date(2026, 10, 22, 8, 0)).length, 0); // avant l'heure
  const r = due(schedule, new Date(2026, 10, 22, 9, 5));
  assert.equal(r.length, 1);
  assert.equal(r[0].body, 'Vos règles sont prévues dans 2 jours.');
  assert.equal(due(schedule, new Date(2026, 10, 23, 3, 0)).length, 1); // rattrapage le lendemain
  schedule.shown = { period: '2026-11-24' };
  assert.equal(due(schedule, new Date(2026, 10, 23, 10, 0)).length, 0); // déjà affiché
  assert.equal(due(schedule, new Date(2026, 10, 25, 10, 0)).length, 0); // date passée
});

test('service worker : rappel de saisie, sauf si la journée est déjà notée', () => {
  const due = loadSW();
  const schedule = { period: null, log: { mode: 'daily', at: 1200, dates: [] }, discreet: true };
  const at20 = new Date(2026, 10, 22, 20, 30);
  const r = due(schedule, at20);
  assert.equal(r.length, 1);
  assert.equal(r[0].title, 'Mon Cycle'); // mode discret
  assert.equal(due({ ...schedule, lastLogged: '2026-11-22' }, at20).length, 0);
  assert.equal(due({ ...schedule, shown: { log: '2026-11-22' } }, at20).length, 0);
  assert.equal(due({ ...schedule, log: { mode: 'period', at: 1200, dates: ['2026-11-23'] } }, at20).length, 0);
});

test('export .ics : événements, alarmes et format', () => {
  const data = sampleData({ noticeDays: 2, noticeTime: '09:00', logReminder: 'daily', logTime: '20:00' });
  const today = '2026-11-10';
  const ics = buildICS(data, computeState(data, today), today, new Date('2026-11-10T10:00:00Z'));
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 7); // 6 prévisions + 1 rappel quotidien
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20261124'));
  assert.ok(ics.includes('DTEND;VALUE=DATE:20261129'));
  assert.ok(ics.includes('TRIGGER:-PT2340M')); // 2 jours avant à 9 h
  assert.ok(ics.includes('RRULE:FREQ=DAILY\r\n'));
  assert.ok(ics.includes('DTSTART:20261110T200000'));
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, line);
});

test('export .ics : mode discret', () => {
  const data = sampleData({ discreet: true });
  const ics = buildICS(data, computeState(data, '2026-11-10'), '2026-11-10');
  assert.ok(!ics.includes('Règles'));
  assert.ok(ics.includes('SUMMARY:Mon Cycle'));
});

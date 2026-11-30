import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeState, addDays } from '../js/cycle.js';
import { buildICS } from '../js/reminders.js';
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

test('plus aucune notification dans le service worker', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.ok(!/periodicsync|showNotification/.test(sw));
});

test('export .ics : rappel de saisie pendant les règles prévues', () => {
  const data = sampleData({ logReminder: 'period', logTime: '21:15' });
  const ics = buildICS(data, computeState(data, '2026-11-10'), '2026-11-10');
  assert.ok(ics.includes('UID:saisie-1@mon-cycle'));
  assert.ok(ics.includes('DTSTART:20261124T211500'));
  assert.ok(ics.includes('RRULE:FREQ=DAILY;COUNT=5'));
});

test('export .ics : sans alarme si le rappel est désactivé', () => {
  const data = sampleData({ periodNotice: false, logReminder: 'off' });
  const ics = buildICS(data, computeState(data, '2026-11-10'), '2026-11-10');
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 6);
  assert.ok(!ics.includes('BEGIN:VALARM'));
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

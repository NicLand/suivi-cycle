import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeState, addDays } from '../js/cycle.js';
import { buildICS, googleCalendarLinks } from '../js/reminders.js';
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

const params = (url) => Object.fromEntries(new URL(url).searchParams);

test('Google Agenda : rappel avant les règles prérempli', () => {
  const data = sampleData({ noticeDays: 2, noticeTime: '09:00', logReminder: 'off' });
  const links = googleCalendarLinks(data, computeState(data, '2026-11-10'), '2026-11-10', 600, 'Europe/Paris');
  assert.equal(links.length, 1);
  const q = params(links[0].url);
  assert.ok(links[0].url.startsWith('https://calendar.google.com/calendar/render?'));
  assert.equal(q.action, 'TEMPLATE');
  assert.equal(q.dates, '20261122T090000/20261122T091000'); // 2 jours avant le 24/11, à 9 h
  assert.equal(q.ctz, 'Europe/Paris');
  assert.match(q.text, /^Règles prévues du mar\.? 24 nov\.? au sam\.? 28 nov\.?$/);
  assert.match(links[0].detail, /22 nov.* à 9 h$/);
});

test('Google Agenda : rappel déjà passé → prévision suivante', () => {
  const data = sampleData({ noticeDays: 2, noticeTime: '09:00', logReminder: 'off' });
  const at = (today, minutes) => params(googleCalendarLinks(data, computeState(data, today), today, minutes)[0].url).dates.slice(0, 8);
  assert.equal(at('2026-11-22', 8 * 60), '20261122'); // avant 9 h : encore aujourd'hui
  assert.equal(at('2026-11-22', 10 * 60), '20261220'); // après 9 h : cycle suivant (règles le 22/12)
});

test('Google Agenda : rappel de saisie quotidien', () => {
  const data = sampleData({ periodNotice: false, logReminder: 'daily', logTime: '20:00' });
  const state = computeState(data, '2026-11-10');
  const before = params(googleCalendarLinks(data, state, '2026-11-10', 19 * 60)[0].url);
  assert.equal(before.dates, '20261110T200000/20261110T200500');
  assert.equal(before.recur, 'RRULE:FREQ=DAILY');
  const after = params(googleCalendarLinks(data, state, '2026-11-10', 21 * 60)[0].url);
  assert.equal(after.dates.slice(0, 8), '20261111');
});

test('Google Agenda : rappel de saisie pendant les règles (prévues ou en cours)', () => {
  const data = sampleData({ periodNotice: false, logReminder: 'period', logTime: '20:00' });
  let q = params(googleCalendarLinks(data, computeState(data, '2026-11-10'), '2026-11-10')[0].url);
  assert.equal(q.dates.slice(0, 8), '20261124');
  assert.equal(q.recur, 'RRULE:FREQ=DAILY;COUNT=5');
  data.days['2026-11-24'] = { flow: 'heavy' }; // règles commencées, fin pas encore notée
  q = params(googleCalendarLinks(data, computeState(data, '2026-11-25'), '2026-11-25')[0].url);
  assert.equal(q.dates.slice(0, 8), '20261125');
  assert.equal(q.recur, 'RRULE:FREQ=DAILY;COUNT=4');
});

test('Google Agenda : mode discret sans le mot « règles »', () => {
  const data = sampleData({ discreet: true, logReminder: 'daily' });
  const links = googleCalendarLinks(data, computeState(data, '2026-11-10'), '2026-11-10');
  assert.equal(links.length, 2);
  for (const l of links) assert.ok(!/r[eè]gles/i.test(decodeURIComponent(l.url)), l.url);
});

test('export .ics : rappel de saisie pendant des règles en cours', () => {
  const data = sampleData({ logReminder: 'period', logTime: '20:00' });
  data.days['2026-11-24'] = { flow: 'heavy' };
  const ics = buildICS(data, computeState(data, '2026-11-25'), '2026-11-25');
  assert.ok(ics.includes('UID:saisie-en-cours@mon-cycle'));
  assert.ok(ics.includes('DTSTART:20261125T200000'));
});

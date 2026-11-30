import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, diffDays, detectPeriods, completedCycles, computeState,
  calendarMarks, symptomFrequencies, cleanEntry,
} from '../js/cycle.js';

/** Règles saisies « en un tap » : un jour de début et un jour de fin. */
function startEnd(starts, length = 5, flow = 'medium') {
  const days = {};
  for (const s of starts) {
    days[s] = { flow };
    days[addDays(s, length - 1)] = { ...(days[addDays(s, length - 1)] || {}), periodEnd: true };
  }
  return days;
}

test('arithmétique des dates, y compris changement d\'heure et années bissextiles', () => {
  assert.equal(addDays('2026-03-28', 2), '2026-03-30');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(diffDays('2026-10-24', '2026-10-27'), 3);
  assert.equal(diffDays('2026-11-10', '2026-11-01'), -9);
});

test('début et fin en un tap : les jours intermédiaires font partie des règles', () => {
  const periods = detectPeriods(startEnd(['2026-01-01'], 5), '2026-02-01');
  assert.equal(periods.length, 1);
  assert.equal(periods[0].start, '2026-01-01');
  assert.equal(periods[0].end, '2026-01-05');
  assert.equal(periods[0].length, 5);
  assert.equal(periods[0].endKnown, true);
  assert.equal(periods[0].ongoing, false);
});

test('début noté sans fin : règles en cours, puis closes automatiquement', () => {
  const days = { '2026-01-01': { flow: 'heavy' } };
  assert.equal(detectPeriods(days, '2026-01-06')[0].ongoing, true);
  const later = detectPeriods(days, '2026-01-20')[0];
  assert.equal(later.ongoing, false);
  assert.equal(later.endKnown, false); // durée inconnue : exclue des moyennes
});

test('saisie jour par jour sans fin notée : close après 3 jours sans flux', () => {
  const days = {
    '2026-01-01': { flow: 'heavy' }, '2026-01-02': { flow: 'medium' }, '2026-01-03': { flow: 'light' },
  };
  assert.equal(detectPeriods(days, '2026-01-05')[0].ongoing, true);
  const p = detectPeriods(days, '2026-01-07')[0];
  assert.equal(p.ongoing, false);
  assert.equal(p.length, 3);
  assert.equal(p.endKnown, true);
});

test('flux juste après une fin notée : prolonge l\'épisode', () => {
  const days = { '2026-01-01': { flow: 'heavy' }, '2026-01-04': { periodEnd: true }, '2026-01-05': { flow: 'light' } };
  const periods = detectPeriods(days, '2026-01-20');
  assert.equal(periods.length, 1);
  assert.equal(periods[0].end, '2026-01-05');
});

test('fin isolée ignorée, saisies futures ignorées', () => {
  const days = { '2026-01-03': { periodEnd: true }, '2026-01-10': { flow: 'light' }, '2026-03-01': { flow: 'heavy' } };
  const periods = detectPeriods(days, '2026-01-20');
  assert.equal(periods.length, 1);
  assert.equal(periods[0].start, '2026-01-10');
});

test('cycles terminés et filtrage des valeurs aberrantes', () => {
  const periods = detectPeriods(startEnd(['2026-01-01', '2026-01-29', '2026-02-12', '2026-03-14']), '2026-04-01');
  const cycles = completedCycles(periods);
  assert.deepEqual(cycles.map((c) => c.length), [28, 14, 30]);
  assert.deepEqual(cycles.map((c) => c.valid), [true, false, true]);
});

test('sans donnée : pas de prévision, réglages par défaut', () => {
  const state = computeState({ days: {} }, '2026-05-01');
  assert.equal(state.current, null);
  assert.equal(state.predictions.length, 0);
  assert.equal(state.stats.avgCycle, 28);
  assert.equal(state.stats.basedOnHistory, false);
});

test('une seule période : prévision selon les réglages', () => {
  const data = { settings: { cycleLength: 30, periodLength: 4 }, days: startEnd(['2026-05-01'], 4) };
  const state = computeState(data, '2026-05-10');
  assert.equal(state.current.cycleDay, 10);
  assert.equal(state.current.phase, 'cycle');
  assert.equal(state.current.expectedNext, '2026-05-31');
  assert.equal(state.stats.avgPeriod, 4); // durée connue grâce à la fin notée
  assert.deepEqual(state.predictions[0], { start: '2026-05-31', end: '2026-06-03' });
  assert.equal(state.predictions[1].start, '2026-06-30');
});

test('prévision fondée sur la moyenne des derniers cycles', () => {
  const data = { days: startEnd(['2026-01-01', '2026-01-31', '2026-03-02', '2026-04-01'], 6) };
  const state = computeState(data, '2026-04-10');
  assert.equal(state.stats.avgCycle, 30);
  assert.equal(state.stats.avgPeriod, 6);
  assert.equal(state.stats.cycleCount, 3);
  assert.equal(state.stats.regularity, 'regular');
  assert.equal(state.stats.windowStart, '2026-01-01');
  assert.equal(state.current.expectedNext, '2026-05-01');
  assert.equal(state.current.daysUntilNext, 21);
});

test('seuls les 6 derniers cycles comptent', () => {
  // 3 vieux cycles de 40 j puis 6 cycles de 28 j
  const starts = ['2025-01-01'];
  for (let i = 0; i < 3; i++) starts.push(addDays(starts.at(-1), 40));
  for (let i = 0; i < 6; i++) starts.push(addDays(starts.at(-1), 28));
  const state = computeState({ days: startEnd(starts) }, addDays(starts.at(-1), 3));
  assert.equal(state.stats.avgCycle, 28);
});

test('régularité', () => {
  const build = (lengths) => {
    const starts = ['2026-01-01'];
    for (const l of lengths) starts.push(addDays(starts.at(-1), l));
    return computeState({ days: startEnd(starts) }, addDays(starts.at(-1), 2)).stats.regularity;
  };
  assert.equal(build([28, 29]), null);
  assert.equal(build([28, 29, 28, 27]), 'regular');
  assert.equal(build([25, 31, 28, 33]), 'fairly');
  assert.equal(build([22, 35, 26, 40]), 'irregular');
});

test('phases : règles en cours, cycle, retard', () => {
  const data = { days: startEnd(['2026-01-01'], 5) };
  data.days['2026-01-29'] = { flow: 'heavy' }; // début noté, fin pas encore
  const at = (d) => computeState(data, d).current;
  assert.equal(at('2026-01-31').phase, 'menstruation');
  assert.equal(at('2026-01-31').cycleDay, 3);
  assert.equal(at('2026-02-15').phase, 'cycle');
  assert.equal(at('2026-03-01').phase, 'late');
  assert.equal(at('2026-03-01').lateBy, 3); // attendues le 26/02
  assert.equal(computeState(data, '2026-03-01').predictions[0].start, '2026-03-01');
});

test('marqueurs du calendrier', () => {
  const data = { days: startEnd(['2026-01-01', '2026-01-29'], 5) };
  data.days['2026-02-08'] = { symptoms: ['Fatigue'] };
  const today = '2026-02-10';
  const state = computeState(data, today);
  const marks = calendarMarks(data, state, today);
  assert.equal(marks.get('2026-01-30').period, 'actual'); // jour non saisi entre début et fin
  assert.equal(marks.get('2026-02-02').periodEnd, true);
  assert.equal(marks.get('2026-02-08').logged, true);
  assert.equal(marks.get('2026-02-26').period, 'predicted');
  assert.equal(marks.get('2026-03-02').period, 'predicted');
  assert.equal(marks.get('2026-03-03'), undefined);
});

test('règles en cours affichées jusqu\'à aujourd\'hui', () => {
  const data = { days: { '2026-01-01': { flow: 'medium' } } };
  const marks = calendarMarks(data, computeState(data, '2026-01-03'), '2026-01-03');
  assert.equal(marks.get('2026-01-03').period, 'actual');
  assert.equal(marks.get('2026-01-04'), undefined);
});

test('fréquences et nettoyage des entrées', () => {
  const days = { a: { symptoms: ['Douleur', 'Fatigue'] }, b: { symptoms: ['Douleur'] } };
  assert.deepEqual(symptomFrequencies(days), [['Douleur', 2], ['Fatigue', 1]]);
  assert.equal(cleanEntry({ flow: '', symptoms: [], note: '  ' }), null);
  assert.deepEqual(cleanEntry({ flow: 'light', periodEnd: true, symptoms: ['a', 'a'], note: ' ok ' }), {
    flow: 'light', periodEnd: true, symptoms: ['a'], note: 'ok',
  });
  assert.equal(cleanEntry({ flow: 'spotting' }), null);
});

// Logique pure du suivi de cycle : aucune dépendance au DOM, testable avec Node.
// Toutes les dates sont des chaînes ISO "AAAA-MM-JJ" manipulées en UTC
// pour éviter les décalages liés aux changements d'heure.

const DAY_MS = 86400000;

export const FLOW_LEVELS = ['light', 'medium', 'heavy'];
export const PERIOD_FLOWS = new Set(FLOW_LEVELS);
export const SYMPTOMS = ['Douleur', 'Humeur', 'Fatigue', 'Maux de tête'];

/** Durée maximale d'un épisode de règles laissé ouvert (début noté, fin jamais notée). */
export const MAX_PERIOD_SPAN = 10;
/** Sans fin notée, des règles sont considérées terminées après ce nombre de jours sans flux. */
export const MAX_GAP_IN_PERIOD = 2;
/** Bornes des durées de cycle prises en compte dans les moyennes. */
export const MIN_VALID_CYCLE = 15;
export const MAX_VALID_CYCLE = 90;
/** Nombre de cycles récents utilisés pour les moyennes. */
export const RECENT_CYCLES = 6;

export const DEFAULT_SETTINGS = Object.freeze({
  cycleLength: 28,
  periodLength: 5,
});

// ---------- Dates ----------

export function toISO(date) {
  return date.toISOString().slice(0, 10);
}

export function parseISO(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(iso, n) {
  return toISO(new Date(parseISO(iso).getTime() + n * DAY_MS));
}

/** Nombre de jours de a vers b (b - a). */
export function diffDays(a, b) {
  return Math.round((parseISO(b) - parseISO(a)) / DAY_MS);
}

/** Date du jour (fuseau local de l'appareil) au format ISO. */
export function todayISO(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// ---------- Épisodes de règles ----------

/**
 * Reconstitue les épisodes de règles à partir des saisies.
 * Un épisode commence au premier jour de flux et reste ouvert jusqu'au jour marqué
 * « fin des règles ». Les jours non saisis entre le début et la fin font partie des règles.
 * Sans fin notée, l'épisode est clos automatiquement (voir MAX_PERIOD_SPAN, MAX_GAP_IN_PERIOD).
 *
 * @param {Record<string, {flow?: string, periodEnd?: boolean}>} days
 * @param {string} today date ISO ; les saisies postérieures sont ignorées
 * @returns {{start, end, length, flowDays, explicitEnd, ongoing, endKnown}[]}
 */
export function detectPeriods(days, today) {
  const dates = Object.keys(days)
    .filter((d) => d <= today && (PERIOD_FLOWS.has(days[d]?.flow) || days[d]?.periodEnd))
    .sort();

  const periods = [];
  for (const d of dates) {
    const entry = days[d];
    const last = periods[periods.length - 1];
    const withinSpan = last && diffDays(last.start, d) < MAX_PERIOD_SPAN;
    const extendsOpen = withinSpan && !last.closed;
    // Un jour de flux juste après une fin notée prolonge l'épisode au lieu d'en ouvrir un nouveau.
    const trailing = withinSpan && last.closed && diffDays(last.end, d) <= MAX_GAP_IN_PERIOD;

    if (extendsOpen || trailing) {
      last.end = d;
      if (entry.flow) last.flowDays++;
      if (entry.periodEnd) { last.closed = true; last.explicitEnd = true; }
    } else if (entry.flow) {
      if (last) last.closed = true;
      periods.push({
        start: d, end: d, flowDays: 1,
        closed: !!entry.periodEnd, explicitEnd: !!entry.periodEnd,
      });
    }
    // Une fin notée sans épisode ouvert est ignorée.
  }

  return periods.map((p, i) => {
    const isLast = i === periods.length - 1;
    let ongoing = false;
    if (isLast && !p.closed) {
      const sinceStart = diffDays(p.start, today);
      const sinceLastFlow = diffDays(p.end, today);
      // Ouvert : seul le début a été noté (modèle « un tap au début, un tap à la fin »),
      // ou des jours de flux récents sont saisis.
      ongoing = sinceStart < MAX_PERIOD_SPAN && (p.flowDays === 1 || sinceLastFlow <= MAX_GAP_IN_PERIOD);
    }
    return {
      start: p.start,
      end: p.end,
      length: diffDays(p.start, p.end) + 1,
      flowDays: p.flowDays,
      explicitEnd: p.explicitEnd,
      ongoing,
      // La durée n'est fiable que si la fin a été notée ou si plusieurs jours de flux ont été saisis.
      endKnown: !ongoing && (p.explicitEnd || p.flowDays >= 2),
    };
  });
}

/** Cycles terminés : du premier jour de règles au premier jour des suivantes. */
export function completedCycles(periods) {
  const cycles = [];
  for (let i = 0; i < periods.length - 1; i++) {
    const length = diffDays(periods[i].start, periods[i + 1].start);
    cycles.push({
      start: periods[i].start,
      end: addDays(periods[i + 1].start, -1),
      length,
      periodLength: periods[i].endKnown ? periods[i].length : null,
      valid: length >= MIN_VALID_CYCLE && length <= MAX_VALID_CYCLE,
    });
  }
  return cycles;
}

// ---------- Statistiques et prévisions ----------

function mean(values) {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function stdDev(values) {
  if (values.length < 2) return 0;
  const m = mean(values);
  return Math.sqrt(values.reduce((s, v) => s + (v - m) ** 2, 0) / (values.length - 1));
}

/**
 * Calcule l'état complet : épisodes, cycles, moyennes, cycle en cours, prévisions.
 * @param {{settings?: object, days: object}} data
 * @param {string} today date ISO
 */
export function computeState(data, today, { predictCount = 6 } = {}) {
  const settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
  const days = data.days || {};

  const periods = detectPeriods(days, today);
  const cycles = completedCycles(periods);
  const recent = cycles.filter((c) => c.valid).slice(-RECENT_CYCLES);
  const cycleLengths = recent.map((c) => c.length);
  const periodLengths = periods.filter((p) => p.endKnown).slice(-RECENT_CYCLES).map((p) => p.length);

  const avgCycle = cycleLengths.length ? Math.round(mean(cycleLengths)) : settings.cycleLength;
  const avgPeriod = periodLengths.length ? Math.round(mean(periodLengths)) : settings.periodLength;
  const sd = stdDev(cycleLengths);

  const stats = {
    cycleCount: cycleLengths.length,
    periodCount: periodLengths.length,
    avgCycle,
    avgCycleExact: cycleLengths.length ? mean(cycleLengths) : null,
    avgPeriod,
    avgPeriodExact: periodLengths.length ? mean(periodLengths) : null,
    stdDev: sd,
    minCycle: cycleLengths.length ? Math.min(...cycleLengths) : null,
    maxCycle: cycleLengths.length ? Math.max(...cycleLengths) : null,
    basedOnHistory: cycleLengths.length > 0,
    windowStart: recent.length ? recent[0].start : null,
    // Régularité : écart-type des durées de cycle (≥ 3 cycles nécessaires).
    regularity: cycleLengths.length < 3 ? null : sd <= 2 ? 'regular' : sd <= 4 ? 'fairly' : 'irregular',
  };

  const last = periods[periods.length - 1] || null;
  let current = null;
  const predictions = [];

  if (last) {
    const cycleDay = diffDays(last.start, today) + 1;
    const expectedNext = addDays(last.start, avgCycle);
    const daysUntilNext = diffDays(today, expectedNext);
    const inPeriod = last.ongoing;
    const late = !inPeriod && daysUntilNext < 0;

    current = {
      start: last.start,
      cycleDay,
      expectedNext,
      daysUntilNext,
      lateBy: late ? -daysUntilNext : 0,
      inPeriod,
      phase: inPeriod ? 'menstruation' : late ? 'late' : 'cycle',
    };

    // En cas de retard, les prochaines règles sont attendues à partir d'aujourd'hui.
    let next = late ? today : expectedNext;
    for (let i = 0; i < predictCount; i++) {
      predictions.push({ start: next, end: addDays(next, avgPeriod - 1) });
      next = addDays(next, avgCycle);
    }
  }

  return { settings, periods, cycles, stats, current, predictions };
}

/**
 * Marqueurs par date pour le calendrier.
 * @returns {Map<string, {period?: 'actual'|'predicted', logged?: boolean, periodEnd?: boolean}>}
 */
export function calendarMarks(data, state, today) {
  const marks = new Map();
  const get = (d) => {
    if (!marks.has(d)) marks.set(d, {});
    return marks.get(d);
  };

  for (const p of state.periods) {
    const end = p.ongoing ? today : p.end;
    for (let d = p.start; d <= end; d = addDays(d, 1)) get(d).period = 'actual';
  }

  for (const [date, entry] of Object.entries(data.days || {})) {
    if (!entry || date > today) continue;
    if (entry.symptoms?.length || entry.note) get(date).logged = true;
    if (entry.periodEnd && marks.get(date)?.period === 'actual') get(date).periodEnd = true;
  }

  for (const pr of state.predictions) {
    for (let d = pr.start; d <= pr.end; d = addDays(d, 1)) {
      if (d <= today) continue;
      const m = get(d);
      if (!m.period) m.period = 'predicted';
    }
  }
  return marks;
}

/** Fréquence des symptômes sur l'ensemble des jours saisis. */
export function symptomFrequencies(days) {
  const counts = new Map();
  for (const entry of Object.values(days || {})) {
    for (const tag of entry?.symptoms || []) counts.set(tag, (counts.get(tag) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

/** Supprime les champs vides pour garder un stockage propre. */
export function cleanEntry(entry) {
  const out = {};
  if (entry.flow && PERIOD_FLOWS.has(entry.flow)) out.flow = entry.flow;
  if (entry.periodEnd) out.periodEnd = true;
  if (entry.symptoms?.length) out.symptoms = [...new Set(entry.symptoms)];
  if (entry.note && entry.note.trim()) out.note = entry.note.trim().slice(0, 2000);
  return Object.keys(out).length ? out : null;
}

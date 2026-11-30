// Rappels : planning lu par le service worker (notifications) et export agenda (.ics).
// Aucun serveur : soit le navigateur réveille l'application (Periodic Background Sync,
// Chrome/Edge sur Android et ordinateur, application installée), soit l'agenda du téléphone
// déclenche les alarmes du fichier .ics (fonctionne partout, y compris iPhone).
import { addDays, diffDays } from './cycle.js';

export const REMINDER_CACHE = 'suivi-cycle-reminders';
export const REMINDER_KEY = './reminders.json';

const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Textes des rappels, neutres en mode discret. */
export function reminderTexts(discreet) {
  return discreet
    ? {
      periodTitle: 'Mon Cycle',
      periodBody: () => 'Un rappel vous attend dans Mon Cycle.',
      logTitle: 'Mon Cycle',
      logBody: 'Petit rappel quotidien.',
      eventPeriod: 'Mon Cycle',
      eventLog: 'Mon Cycle',
    }
    : {
      periodTitle: 'Règles prévues',
      periodBody: (n) => (n <= 0 ? 'Vos règles sont prévues aujourd\'hui.'
        : n === 1 ? 'Vos règles sont prévues demain.'
          : `Vos règles sont prévues dans ${n} jours.`),
      logTitle: 'Noter ma journée',
      logBody: 'Pensez à noter votre flux et vos symptômes du jour.',
      eventPeriod: 'Règles prévues',
      eventLog: 'Noter ma journée (Mon Cycle)',
    };
}

/**
 * Planning compact transmis au service worker.
 * Le service worker n'a pas accès au localStorage : l'application lui écrit ce résumé
 * dans le Cache Storage. Il ne contient que des dates et des heures.
 */
export function buildSchedule(data, state, today) {
  const r = data.settings.reminders;
  const next = state.predictions.find((p) => p.start >= today) || null;
  const logDates = [];
  if (r.logReminder === 'period') {
    if (state.current?.inPeriod) {
      for (let d = today; d <= addDays(today, 10); d = addDays(d, 1)) logDates.push(d);
    }
    for (const p of state.predictions.slice(0, 3)) {
      for (let d = p.start; d <= p.end; d = addDays(d, 1)) if (d >= today) logDates.push(d);
    }
  }
  return {
    discreet: r.discreet,
    period: r.periodNotice && next
      ? { date: next.start, notifyOn: addDays(next.start, -r.noticeDays), at: toMinutes(r.noticeTime) }
      : null,
    log: r.logReminder === 'off' ? null : {
      mode: r.logReminder,
      at: toMinutes(r.logTime),
      // En mode « pendant les règles », tant que les règles en cours ne sont pas terminées,
      // le rappel continue (le service worker ne connaît pas la date de fin).
      dates: [...new Set(logDates)],
    },
    lastLogged: Object.keys(data.days).filter((d) => d <= today).sort().pop() || null,
    updatedOn: today,
  };
}

// ---------- Export iCalendar ----------

function icsEscape(text) {
  return String(text).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Plie les lignes à 75 octets (RFC 5545 §3.1). */
function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts = [];
  let current = '';
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (parts.length ? 74 : 75)) {
      parts.push(current);
      current = '';
      size = 0;
    }
    current += ch;
    size += n;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

const icsDate = (iso) => iso.replace(/-/g, '');
const icsDateTime = (iso, hhmm) => `${icsDate(iso)}T${hhmm.replace(':', '')}00`;

function icsStamp(now) {
  return now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** Durée iCalendar signée en minutes, ex. -2340 → "-PT2340M". */
function icsDuration(minutes) {
  return `${minutes < 0 ? '-' : ''}PT${Math.abs(minutes)}M`;
}

/**
 * Fichier .ics : règles prévues (avec alarme N jours avant) et rappel de saisie.
 * Les identifiants (UID) sont stables : réimporter le fichier met à jour les événements
 * dans la plupart des agendas.
 */
export function buildICS(data, state, today, now = new Date()) {
  const r = data.settings.reminders;
  const t = reminderTexts(r.discreet);
  const stamp = icsStamp(now);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Mon Cycle//Suivi de cycle//FR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Mon Cycle',
  ];
  const alarm = (trigger, description) => [
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(description)}`, `TRIGGER:${trigger}`, 'END:VALARM',
  ];

  const upcoming = state.predictions.filter((p) => p.end >= today).slice(0, 6);
  upcoming.forEach((p, i) => {
    lines.push(
      'BEGIN:VEVENT',
      `UID:prevision-${i + 1}@mon-cycle`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDate(p.start)}`,
      `DTEND;VALUE=DATE:${icsDate(addDays(p.end, 1))}`,
      `SUMMARY:${icsEscape(t.eventPeriod)}`,
      'TRANSP:TRANSPARENT',
      'CLASS:PRIVATE',
    );
    if (r.periodNotice) {
      // Alarme relative au début de l'événement (minuit) : N jours avant, à l'heure choisie.
      const offset = -r.noticeDays * 1440 + toMinutes(r.noticeTime);
      lines.push(...alarm(icsDuration(offset), t.periodBody(r.noticeDays)));
    }
    lines.push('END:VEVENT');
  });

  if (r.logReminder === 'daily') {
    lines.push(
      'BEGIN:VEVENT',
      'UID:saisie-quotidienne@mon-cycle',
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsDateTime(today, r.logTime)}`,
      'DURATION:PT5M',
      'RRULE:FREQ=DAILY',
      `SUMMARY:${icsEscape(t.eventLog)}`,
      'TRANSP:TRANSPARENT',
      'CLASS:PRIVATE',
      ...alarm('PT0M', t.logBody),
      'END:VEVENT',
    );
  } else if (r.logReminder === 'period') {
    upcoming.forEach((p, i) => {
      const first = p.start < today ? today : p.start;
      const count = diffDays(first, p.end) + 1;
      lines.push(
        'BEGIN:VEVENT',
        `UID:saisie-${i + 1}@mon-cycle`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${icsDateTime(first, r.logTime)}`,
        'DURATION:PT5M',
        `RRULE:FREQ=DAILY;COUNT=${count}`,
        `SUMMARY:${icsEscape(t.eventLog)}`,
        'TRANSP:TRANSPARENT',
        'CLASS:PRIVATE',
        ...alarm('PT0M', t.logBody),
        'END:VEVENT',
      );
    });
  }

  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

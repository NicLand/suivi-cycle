// Rappels via l'agenda du téléphone, sans serveur :
// - fichier iCalendar (.ics) avec alarmes, ouvert dans Calendrier sur iPhone ;
// - liens préremplis « Ajouter à Google Agenda » pour Android.
import { addDays, diffDays } from './cycle.js';

const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Textes des événements et alarmes, neutres en mode discret. */
export function reminderTexts(discreet) {
  return discreet
    ? {
      eventPeriod: 'Mon Cycle',
      eventLog: 'Mon Cycle',
      periodAlarm: () => 'Rappel Mon Cycle',
      logAlarm: 'Rappel Mon Cycle',
    }
    : {
      eventPeriod: 'Règles prévues',
      eventLog: 'Noter ma journée (Mon Cycle)',
      periodAlarm: (n) => (n <= 0 ? 'Vos règles sont prévues aujourd\'hui.'
        : n === 1 ? 'Vos règles sont prévues demain.'
          : `Vos règles sont prévues dans ${n} jours.`),
      logAlarm: 'Pensez à noter votre flux et vos symptômes du jour.',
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
      lines.push(...alarm(icsDuration(offset), t.periodAlarm(r.noticeDays)));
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
      ...alarm('PT0M', t.logAlarm),
      'END:VEVENT',
    );
  } else if (r.logReminder === 'period') {
    if (state.current?.inPeriod) {
      const count = Math.max(1, state.stats.avgPeriod - state.current.cycleDay + 1);
      lines.push(
        'BEGIN:VEVENT',
        'UID:saisie-en-cours@mon-cycle',
        `DTSTAMP:${stamp}`,
        `DTSTART:${icsDateTime(today, r.logTime)}`,
        'DURATION:PT5M',
        `RRULE:FREQ=DAILY;COUNT=${count}`,
        `SUMMARY:${icsEscape(t.eventLog)}`,
        'TRANSP:TRANSPARENT',
        'CLASS:PRIVATE',
        ...alarm('PT0M', t.logAlarm),
        'END:VEVENT',
      );
    }
    upcoming.filter((p) => p.start > today).forEach((p, i) => {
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
        ...alarm('PT0M', t.logAlarm),
        'END:VEVENT',
      );
    });
  }

  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

// ---------- Google Agenda (liens préremplis) ----------

const GOOGLE_TEMPLATE = 'https://calendar.google.com/calendar/render';
const fmtDay = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const dayLabel = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return fmtDay.format(new Date(Date.UTC(y, m - 1, d)));
};
const hourLabel = (hhmm) => {
  const [h, m] = hhmm.split(':');
  return `${Number(h)} h${m === '00' ? '' : ` ${m}`}`;
};

function googleUrl({ text, details, date, time, minutes = 10, recur, tz }) {
  const end = toMinutes(time) + minutes;
  const endTime = `${String(Math.floor(end / 60) % 24).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text,
    details,
    dates: `${icsDateTime(date, time)}/${icsDateTime(date, endTime)}`,
  });
  if (recur) params.set('recur', recur);
  if (tz) params.set('ctz', tz);
  return `${GOOGLE_TEMPLATE}?${params}`;
}

/** Jours de règles (en cours ou prévues) à partir d'aujourd'hui, pour le rappel de saisie. */
function nextPeriodDays(state, today) {
  if (state.current?.inPeriod) {
    const remaining = Math.max(1, state.stats.avgPeriod - state.current.cycleDay + 1);
    return { first: today, count: remaining };
  }
  const p = state.predictions.find((x) => x.end >= today);
  if (!p) return null;
  const first = p.start < today ? today : p.start;
  return { first, count: diffDays(first, p.end) + 1 };
}

/**
 * Liens « Ajouter à Google Agenda » : un événement prérempli par rappel, à enregistrer
 * d'un geste. La notification suit le réglage par défaut de Google Agenda.
 * @returns {{kind: string, label: string, detail: string, url: string}[]}
 */
export function googleCalendarLinks(data, state, today, nowMinutes = 0, tz = '') {
  const r = data.settings.reminders;
  const t = reminderTexts(r.discreet);
  const links = [];

  if (r.periodNotice) {
    // Première prévision dont la date de rappel n'est pas encore passée.
    const target = state.predictions.find((p) => {
      const d = addDays(p.start, -r.noticeDays);
      return d > today || (d === today && toMinutes(r.noticeTime) > nowMinutes);
    });
    if (target) {
      const date = addDays(target.start, -r.noticeDays);
      const range = `du ${dayLabel(target.start)} au ${dayLabel(target.end)}`;
      links.push({
        kind: 'period',
        label: 'Rappel avant les règles',
        detail: `${dayLabel(date)} à ${hourLabel(r.noticeTime)}`,
        url: googleUrl({
          text: r.discreet ? t.eventPeriod : `Règles prévues ${range}`,
          details: r.discreet ? 'Rappel Mon Cycle' : `${t.periodAlarm(r.noticeDays)} Prévision Mon Cycle : ${range}.`,
          date, time: r.noticeTime, tz,
        }),
      });
    }
  }

  if (r.logReminder === 'daily') {
    const date = toMinutes(r.logTime) > nowMinutes ? today : addDays(today, 1);
    links.push({
      kind: 'log',
      label: 'Rappel de saisie',
      detail: `tous les jours à ${hourLabel(r.logTime)}`,
      url: googleUrl({ text: t.eventLog, details: t.logAlarm, date, time: r.logTime, minutes: 5, recur: 'RRULE:FREQ=DAILY', tz }),
    });
  } else if (r.logReminder === 'period') {
    const span = nextPeriodDays(state, today);
    if (span) {
      links.push({
        kind: 'log',
        label: 'Rappel de saisie',
        detail: `${span.count} jour${span.count > 1 ? 's' : ''} à partir du ${dayLabel(span.first)}, à ${hourLabel(r.logTime)}`,
        url: googleUrl({
          text: t.eventLog, details: t.logAlarm, date: span.first, time: r.logTime, minutes: 5,
          recur: `RRULE:FREQ=DAILY;COUNT=${span.count}`, tz,
        }),
      });
    }
  }
  return links;
}

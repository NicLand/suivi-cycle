import {
  computeState, calendarMarks, cleanEntry, addDays, diffDays, parseISO, todayISO,
  PERIOD_FLOWS, SYMPTOMS,
} from './cycle.js';
import { load, save, clearAll, normalize, normalizeReminders } from './storage.js';
import { exportBackup, inspectBackup, importBackup } from './backup.js';
import { buildSchedule, buildICS, REMINDER_CACHE, REMINDER_KEY } from './reminders.js';

const APP_VERSION = '1.2.2';

const FLOWS = [['light', 'Léger'], ['medium', 'Moyen'], ['heavy', 'Abondant']];

const PHASES = { menstruation: 'Règles', cycle: 'Cycle en cours', late: 'Retard' };
const REGULARITY = { regular: 'Régulier', fairly: 'Assez régulier', irregular: 'Irrégulier' };

// ---------- Formatage ----------
const fmt = (opts) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...opts });
const fmtLong = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
const fmtShort = fmt({ day: 'numeric', month: 'short' });
const fmtMonth = fmt({ month: 'long', year: 'numeric' });
const fmtMonthShort = fmt({ month: 'short' });
const fmtFull = fmt({ day: 'numeric', month: 'short', year: 'numeric' });

const longDate = (iso) => fmtLong.format(parseISO(iso));
const shortDate = (iso) => fmtShort.format(parseISO(iso));
const plural = (n, word) => `${n} ${word}${Math.abs(n) > 1 ? 's' : ''}`;
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const decimal = (n) => n.toFixed(1).replace('.', ',').replace(',0', '');

// ---------- État ----------
let data = load();
let today = todayISO();
let state = computeState(data, today);
let calCursor = today.slice(0, 7); // "AAAA-MM"
let editingDate = null;
let pendingImport = null;

const $ = (sel) => document.querySelector(sel);

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children) if (c != null) node.append(c);
  return node;
}

function svg(tag, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

function persist() {
  try {
    save(data);
  } catch (err) {
    console.error(err);
    toast('Enregistrement impossible : stockage du navigateur plein ou désactivé.');
  }
  refresh();
}

function refresh() {
  today = todayISO();
  state = computeState(data, today);
  const n = Object.keys(data.days).length;
  $('#version-line').textContent = `Version ${APP_VERSION} · ${plural(n, 'jour')} enregistré${n > 1 ? 's' : ''} sur cet appareil.`;
  renderToday();
  renderCalendar();
  renderStats();
  syncReminderSchedule();
}

let toastTimer;
function toast(message, action = null) {
  const t = $('#toast');
  const btn = $('#toast-action');
  $('#toast-text').textContent = message;
  btn.hidden = !action;
  btn.onclick = null;
  if (action) {
    btn.textContent = action.label;
    btn.onclick = () => { t.classList.remove('show'); action.run(); };
  }
  t.classList.toggle('actionable', !!action);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), action ? 6000 : 2800);
}

/** Modifie des journées en gardant de quoi annuler. */
function editDays(changes, message) {
  const before = {};
  for (const date of Object.keys(changes)) before[date] = data.days[date] ? { ...data.days[date] } : null;
  for (const [date, entry] of Object.entries(changes)) {
    const clean = entry && cleanEntry(entry);
    if (clean) data.days[date] = clean;
    else delete data.days[date];
  }
  persist();
  toast(message, {
    label: 'Annuler',
    run: () => {
      for (const [date, entry] of Object.entries(before)) {
        if (entry) data.days[date] = entry;
        else delete data.days[date];
      }
      persist();
    },
  });
}

// ---------- Vue « Aujourd'hui » ----------
function renderToday() {
  const c = state.current;
  const ring = $('#ring');
  const ringValue = $('#ring-value');
  const phaseEl = $('#phase-label');
  const headline = $('#headline');
  const subline = $('#subline');

  if (!c) {
    ring.dataset.phase = '';
    $('#cycle-day').textContent = '–';
    ringValue.setAttribute('visibility', 'hidden');
    phaseEl.dataset.phase = '';
    phaseEl.textContent = 'Bienvenue';
    headline.textContent = 'Notez le début de vos règles pour commencer.';
    subline.textContent = 'Si vos dernières règles ont commencé un autre jour, touchez-le dans le calendrier.';
  } else {
    const pct = Math.min(100, (c.cycleDay / state.stats.avgCycle) * 100);
    ring.dataset.phase = c.phase;
    phaseEl.dataset.phase = c.phase;
    $('#cycle-day').textContent = c.cycleDay;
    ringValue.setAttribute('visibility', 'visible');
    ringValue.setAttribute('stroke-dasharray', `${pct.toFixed(1)} 100`);
    phaseEl.textContent = PHASES[c.phase];

    if (c.phase === 'menstruation') {
      headline.textContent = `Jour ${c.cycleDay} des règles`;
      subline.textContent = 'Touchez « Fin des règles » le dernier jour.';
    } else if (c.phase === 'late') {
      headline.textContent = `Règles en retard de ${plural(c.lateBy, 'jour')}`;
      subline.textContent = `Elles étaient attendues le ${longDate(c.expectedNext)}. Un retard ponctuel est fréquent.`;
    } else {
      const n = c.daysUntilNext;
      headline.textContent = n === 0 ? 'Règles prévues aujourd\'hui'
        : n === 1 ? 'Règles prévues demain'
          : `Prochaines règles dans ${n} jours`;
      subline.textContent = capitalize(longDate(c.expectedNext));
    }
  }

  // Carte règles : début ou flux + fin
  const inPeriod = !!c?.inPeriod;
  $('#period-off').hidden = inPeriod;
  $('#period-on').hidden = !inPeriod;
  if (inPeriod) {
    setSegmented($('#today-flow'), data.days[today]?.flow || '');
    $('#btn-end-yesterday').hidden = !(c.start < today);
  }

  // Symptômes du jour (un tap = enregistré)
  const entry = data.days[today] || {};
  setChips($('#today-symptoms'), entry.symptoms || []);
  const note = $('#today-note');
  note.textContent = entry.note || '';
  note.hidden = !entry.note;
  $('#btn-log-today').textContent = entry.note ? 'Modifier la note' : 'Ajouter une note';

  // Prochaines règles prévues
  const list = $('#upcoming-list');
  list.replaceChildren();
  const next = state.predictions.filter((p) => p.start > today).slice(0, 3);
  for (const p of next) {
    const n = diffDays(today, p.start);
    list.append(el('li', {},
      el('span', {}, el('span', { class: 'dot period' }), `${shortDate(p.start)} – ${shortDate(p.end)}`),
      el('span', { class: 'when', text: n === 1 ? 'demain' : `dans ${n} j` })));
  }
  $('#upcoming').hidden = next.length === 0;
  $('#prediction-basis').textContent = predictionBasis();
}

function predictionBasis() {
  const s = state.stats;
  const base = s.cycleCount === 1 ? 'Calculé sur le dernier cycle' : `Calculé sur la moyenne des ${s.cycleCount} derniers cycles`;
  return s.basedOnHistory
    ? `${base} : ${decimal(s.avgCycleExact)} j de cycle, ${s.avgPeriod} j de règles.`
    : `Aucun cycle complet enregistré : prévision avec les valeurs par défaut (${s.avgCycle} j de cycle, ${s.avgPeriod} j de règles).`;
}

function startPeriod() {
  const entry = data.days[today] || {};
  editDays({ [today]: { ...entry, flow: entry.flow || 'medium', periodEnd: false } }, 'Début des règles noté.');
}

function endPeriod(onYesterday = false) {
  const date = onYesterday ? addDays(today, -1) : today;
  const changes = { [date]: { ...(data.days[date] || {}), periodEnd: true } };
  if (onYesterday && PERIOD_FLOWS.has(data.days[today]?.flow)) {
    changes[today] = { ...data.days[today], flow: '' };
  }
  editDays(changes, onYesterday ? 'Fin des règles notée hier.' : 'Fin des règles notée.');
}

function setTodayFlow(flow) {
  const entry = data.days[today] || {};
  data.days[today] = cleanEntry({ ...entry, flow }) || undefined;
  if (!data.days[today]) delete data.days[today];
  persist();
}

function toggleTodaySymptom(symptom) {
  const entry = data.days[today] || {};
  const set = new Set(entry.symptoms || []);
  if (set.has(symptom)) set.delete(symptom);
  else set.add(symptom);
  const clean = cleanEntry({ ...entry, symptoms: [...set] });
  if (clean) data.days[today] = clean;
  else delete data.days[today];
  persist();
}

// ---------- Vue « Calendrier » ----------
function renderCalendar() {
  const [y, m] = calCursor.split('-').map(Number);
  const first = `${calCursor}-01`;
  $('#t-cal').textContent = fmtMonth.format(parseISO(first));

  const marks = calendarMarks(data, state, today);
  const weekday = (parseISO(first).getUTCDay() + 6) % 7; // lundi = 0
  const start = addDays(first, -weekday);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = Math.ceil((weekday + daysInMonth) / 7) * 7;

  const grid = $('#cal-grid');
  grid.replaceChildren();
  let row;
  for (let i = 0; i < cells; i++) {
    if (i % 7 === 0) {
      row = el('div', { role: 'row', class: 'cal-row' });
      grid.append(row);
    }
    const date = addDays(start, i);
    const mk = marks.get(date) || {};
    const classes = ['day'];
    const desc = [];
    if (date.slice(0, 7) !== calCursor) classes.push('outside');
    if (date > today) classes.push('future');
    if (date === today) { classes.push('today'); desc.push('aujourd\'hui'); }
    if (mk.period === 'actual') { classes.push('period'); desc.push('règles'); }
    if (mk.period === 'predicted') { classes.push('predicted'); desc.push('règles prévues'); }
    if (mk.logged) { classes.push('logged'); desc.push('symptômes ou note'); }

    row.append(el('button', {
      type: 'button',
      class: classes.join(' '),
      'data-date': date,
      role: 'gridcell',
      'aria-label': `${longDate(date)}${desc.length ? ' — ' + desc.join(', ') : ''}`,
      'aria-disabled': date > today ? 'true' : null,
      text: String(Number(date.slice(8))),
    }));
  }
  $('#cal-basis').textContent = state.current ? predictionBasis() : '';
}

function shiftMonth(delta) {
  const [y, m] = calCursor.split('-').map(Number);
  calCursor = new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
  renderCalendar();
}

// ---------- Vue « Historique » ----------
function statCard(label, value, unit, sub) {
  return el('div', { class: 'stat' },
    el('div', { class: 'label', text: label }),
    el('div', { class: 'value' }, value, unit ? el('small', { text: unit }) : null),
    sub ? el('div', { class: 'sub', text: sub }) : null);
}

function renderStats() {
  const { stats: s, cycles, periods } = state;
  const grid = $('#stat-grid');
  grid.replaceChildren();
  $('#stats-empty').hidden = s.basedOnHistory;

  const since = s.windowStart ? `depuis ${fmtMonth.format(parseISO(s.windowStart))}` : null;
  grid.append(
    statCard('Durée moyenne du cycle',
      s.avgCycleExact != null ? decimal(s.avgCycleExact) : String(s.avgCycle), 'j',
      s.basedOnHistory ? `${plural(s.cycleCount, 'cycle')} ${since}` : 'valeur par défaut'),
    statCard('Durée moyenne des règles',
      s.avgPeriodExact != null ? decimal(s.avgPeriodExact) : String(s.avgPeriod), 'j',
      s.periodCount ? `sur ${plural(s.periodCount, 'épisode')}` : 'valeur par défaut'),
    statCard('Régularité', s.regularity ? REGULARITY[s.regularity] : '–', null,
      s.regularity ? `écart-type ${decimal(s.stdDev)} j` : '3 cycles nécessaires'),
    statCard('Écart observé',
      s.basedOnHistory ? `${s.minCycle}–${s.maxCycle}` : '–', s.basedOnHistory ? 'j' : null,
      s.basedOnHistory ? 'cycle le plus court et le plus long' : null),
  );

  const recent = cycles.slice(-12);
  $('#chart-card').hidden = recent.length === 0;
  if (recent.length) {
    renderChart(recent, s.avgCycleExact ?? s.avgCycle);
    $('#chart-caption').textContent = 'Pointillés : moyenne des 6 derniers cycles. Les barres grises (moins de 15 j ou plus de 90 j) sont exclues des calculs.';
  }

  const body = $('#history-body');
  body.replaceChildren();
  const rows = [];
  const last = periods[periods.length - 1];
  if (state.current && last) {
    rows.push([last.start, last.ongoing ? 'en cours' : last.endKnown ? `${last.length} j` : '?', `en cours (J${state.current.cycleDay})`]);
  }
  for (const cy of [...cycles].reverse()) {
    rows.push([cy.start, cy.periodLength ? `${cy.periodLength} j` : '?', `${cy.length} j${cy.valid ? '' : ' (exclu)'}`]);
  }
  for (const [start, plen, clen] of rows) {
    body.append(el('tr', {}, el('td', { text: fmtFull.format(parseISO(start)) }), el('td', { text: plen }), el('td', { text: clen })));
  }
  $('#history-card').hidden = rows.length === 0;
}

function renderChart(cycles, avg) {
  const W = 320; const H = 150; const pad = { t: 18, b: 22, l: 4, r: 4 };
  const max = Math.max(...cycles.map((c) => c.length), avg) + 4;
  const bw = (W - pad.l - pad.r) / cycles.length;
  const yOf = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / max);

  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Durée des ${cycles.length} derniers cycles, moyenne ${Math.round(avg)} jours` });
  const defs = svg('defs');
  const grad = svg('linearGradient', { id: 'bar-grad', x1: '0', y1: '0', x2: '0', y2: '1' });
  grad.append(svg('stop', { offset: '0%', 'stop-color': '#f0457f' }), svg('stop', { offset: '100%', 'stop-color': '#ff8a5c' }));
  defs.append(grad);
  root.append(defs);
  const ya = yOf(avg);
  root.append(svg('line', { class: 'avg', x1: pad.l, x2: W - pad.r, y1: ya, y2: ya }));
  cycles.forEach((c, i) => {
    const x = pad.l + i * bw + bw * 0.18;
    const w = bw * 0.64;
    const y = yOf(c.length);
    root.append(svg('rect', { class: `bar${c.valid ? '' : ' out'}`, x, y, width: w, height: H - pad.b - y, rx: 4 }));
    const val = svg('text', { class: 'val', x: x + w / 2, y: y - 5, 'text-anchor': 'middle' });
    val.textContent = c.length;
    root.append(val);
    const lab = svg('text', { x: x + w / 2, y: H - 6, 'text-anchor': 'middle' });
    lab.textContent = fmtMonthShort.format(parseISO(c.start)).replace('.', '');
    root.append(lab);
  });
  $('#cycle-chart').replaceChildren(root);
}

// ---------- Contrôles réutilisables ----------
function buildSegmented(container, onPick) {
  container.replaceChildren();
  for (const [value, label] of FLOWS) {
    container.append(el('button', { type: 'button', class: `seg flow-${value}`, role: 'radio', 'aria-checked': 'false', 'data-value': value, text: label }));
  }
  container.addEventListener('click', (e) => {
    const b = e.target.closest('.seg');
    if (!b) return;
    const value = b.getAttribute('aria-checked') === 'true' ? '' : b.dataset.value;
    setSegmented(container, value);
    onPick?.(value);
  });
}

function setSegmented(container, value) {
  for (const b of container.querySelectorAll('.seg')) b.setAttribute('aria-checked', String(b.dataset.value === value));
}

function readSegmented(container) {
  return container.querySelector('.seg[aria-checked="true"]')?.dataset.value || '';
}

function buildChips(container, items, onToggle) {
  container.replaceChildren();
  for (const item of items) {
    container.append(el('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', 'data-value': item, text: item }));
  }
  container.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    if (onToggle) onToggle(chip.dataset.value);
    else chip.setAttribute('aria-pressed', String(chip.getAttribute('aria-pressed') !== 'true'));
  });
}

function setChips(container, values) {
  const set = new Set(values);
  for (const c of container.querySelectorAll('.chip')) c.setAttribute('aria-pressed', String(set.has(c.dataset.value)));
}

function readChips(container) {
  return [...container.querySelectorAll('.chip[aria-pressed="true"]')].map((c) => c.dataset.value);
}

// ---------- Éditeur d'une journée ----------
function openDay(date) {
  if (date > today) {
    toast('On ne peut pas encore noter une date future.');
    return;
  }
  editingDate = date;
  const entry = data.days[date] || {};
  $('#day-title').textContent = capitalize(longDate(date));
  setSegmented($('#flow-chips'), entry.flow || '');
  $('#day-end').checked = !!entry.periodEnd;
  setChips($('#symptom-chips'), entry.symptoms || []);
  $('#day-note').value = entry.note || '';
  $('#day-clear').hidden = !data.days[date];
  $('#day-dialog').showModal();
}

function saveDay() {
  const prev = data.days[editingDate] || {};
  // Conserver d'éventuels symptômes importés qui ne figurent pas dans la liste
  const extra = (prev.symptoms || []).filter((t) => !SYMPTOMS.includes(t));
  const entry = cleanEntry({
    flow: readSegmented($('#flow-chips')),
    periodEnd: $('#day-end').checked,
    symptoms: [...readChips($('#symptom-chips')), ...extra],
    note: $('#day-note').value,
  });
  if (entry) data.days[editingDate] = entry;
  else delete data.days[editingDate];
  $('#day-dialog').close();
  persist();
  toast('Journée enregistrée.');
}

function clearDay() {
  const date = editingDate;
  $('#day-dialog').close();
  editDays({ [date]: null }, 'Journée effacée.');
}

// ---------- Rappels ----------
async function syncReminderSchedule() {
  if (!('caches' in window)) return;
  try {
    const cache = await caches.open(REMINDER_CACHE);
    const previous = await cache.match(REMINDER_KEY).then((r) => (r ? r.json() : null)).catch(() => null);
    const schedule = buildSchedule(data, state, today);
    schedule.shown = previous?.shown || {};
    await cache.put(REMINDER_KEY, new Response(JSON.stringify(schedule), { headers: { 'Content-Type': 'application/json' } }));
  } catch (err) {
    console.warn('Planning des rappels non enregistré', err);
  }
}

function fillReminders() {
  const f = $('#reminders-form');
  const r = data.settings.reminders;
  f.elements.periodNotice.checked = r.periodNotice;
  f.elements.noticeDays.value = r.noticeDays;
  f.elements.noticeTime.value = r.noticeTime;
  f.elements.logReminder.value = r.logReminder;
  f.elements.logTime.value = r.logTime;
  f.elements.discreet.checked = r.discreet;
  updateReminderFields();
}

function updateReminderFields() {
  const f = $('#reminders-form');
  f.elements.noticeDays.disabled = !f.elements.periodNotice.checked;
  f.elements.noticeTime.disabled = !f.elements.periodNotice.checked;
  f.elements.logTime.disabled = f.elements.logReminder.value === 'off';
}

async function notificationSupport() {
  if (!('Notification' in window) || !('serviceWorker' in navigator)) {
    return { ok: false, text: 'Non disponibles dans ce navigateur. Utilisez l\'ajout à l\'agenda.' };
  }
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg || !('periodicSync' in reg)) {
    return { ok: false, text: 'Ce navigateur ne permet pas les rappels programmés sans serveur (c\'est le cas sur iPhone). Utilisez l\'ajout à l\'agenda.' };
  }
  if (Notification.permission === 'denied') {
    return { ok: false, text: 'Notifications bloquées dans les réglages du navigateur.' };
  }
  const tags = await reg.periodicSync.getTags().catch(() => []);
  if (Notification.permission === 'granted' && tags.includes('rappels')) {
    return { ok: true, active: true, text: 'Activées. Le navigateur vérifie les rappels plusieurs fois par jour ; l\'heure exacte n\'est pas garantie.' };
  }
  return { ok: true, active: false, text: 'Nécessite d\'installer l\'application (menu du navigateur → Installer). Chrome ou Edge.' };
}

async function renderNotificationStatus() {
  const st = await notificationSupport();
  $('#notif-status').textContent = st.text;
  const btn = $('#btn-notif');
  btn.disabled = !st.ok;
  btn.textContent = st.active ? 'Tester' : 'Activer';
  btn.dataset.active = st.active ? '1' : '';
}

async function enableNotifications() {
  const btn = $('#btn-notif');
  const reg = await navigator.serviceWorker.ready;
  if (btn.dataset.active) {
    await reg.showNotification('Mon Cycle', { body: 'Les notifications fonctionnent.', icon: 'icons/icon-192.png', tag: 'mon-cycle-test' });
    return;
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    toast('Notifications refusées.');
    return renderNotificationStatus();
  }
  try {
    const status = await navigator.permissions.query({ name: 'periodic-background-sync' });
    if (status.state !== 'granted') {
      toast('Installez d\'abord l\'application sur l\'écran d\'accueil, puis réessayez.');
      return renderNotificationStatus();
    }
    await reg.periodicSync.register('rappels', { minInterval: 4 * 60 * 60 * 1000 });
    await syncReminderSchedule();
    toast('Notifications activées.');
  } catch (err) {
    console.warn(err);
    toast('Activation impossible dans ce navigateur. Utilisez l\'ajout à l\'agenda.');
  }
  renderNotificationStatus();
}

function exportICS() {
  if (!state.current) {
    toast('Notez d\'abord le début de vos règles pour obtenir des prévisions.');
    return;
  }
  downloadFile('mon-cycle-rappels.ics', buildICS(data, state, today), 'text/calendar');
  toast('Fichier agenda téléchargé : ouvrez-le pour l\'ajouter à votre agenda.');
}

// ---------- Réglages et sauvegarde ----------
function fillSettings() {
  const f = $('#settings-form');
  for (const k of ['cycleLength', 'periodLength']) f.elements[k].value = data.settings[k];
  fillReminders();
}

function downloadFile(name, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function doExport() {
  const pw = $('#export-password').value;
  try {
    downloadFile(`suivi-cycle-${today}${pw ? '-chiffre' : ''}.json`, await exportBackup(data, pw));
    $('#export-password').value = '';
    toast(pw ? 'Export chiffré téléchargé.' : 'Export téléchargé (non chiffré).');
  } catch (err) {
    console.error(err);
    toast('Export impossible.');
  }
}

function applyImport(newData) {
  const n = Object.keys(newData.days).length;
  if (!confirm(`Remplacer les données actuelles par cette sauvegarde (${plural(n, 'jour')} saisi${n > 1 ? 's' : ''}) ?`)) return;
  data = newData;
  fillSettings();
  persist();
  toast('Sauvegarde importée.');
}

async function onImportFile(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const parsed = inspectBackup(await file.text());
    if (parsed.encrypted) {
      pendingImport = parsed;
      $('#import-password').value = '';
      $('#password-error').textContent = '';
      $('#password-dialog').showModal();
    } else {
      applyImport(await importBackup(parsed));
    }
  } catch (err) {
    toast(err.message);
  }
}

async function onPasswordClose() {
  const dlg = $('#password-dialog');
  if (dlg.returnValue !== 'ok' || !pendingImport) {
    pendingImport = null;
    return;
  }
  try {
    const newData = await importBackup(pendingImport, $('#import-password').value);
    pendingImport = null;
    applyImport(newData);
  } catch (err) {
    $('#password-error').textContent = err.message;
    dlg.returnValue = '';
    dlg.showModal();
  }
}

// ---------- Navigation ----------
const TABS = { today: '', calendar: 'calendrier', stats: 'historique', settings: 'reglages' };
const HASH_TO_TAB = Object.fromEntries(Object.entries(TABS).map(([k, v]) => [v, k]));

function showTab(tab) {
  for (const v of document.querySelectorAll('.view')) v.hidden = v.dataset.view !== tab;
  for (const b of document.querySelectorAll('.tabbar button')) {
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  if (tab === 'settings') renderNotificationStatus();
  window.scrollTo(0, 0);
}

function goTo(tab) {
  const hash = TABS[tab];
  if (hash) location.hash = hash;
  else history.pushState(null, '', location.pathname);
  route();
}

function route() {
  showTab(HASH_TO_TAB[location.hash.replace('#', '')] || 'today');
}

// ---------- Initialisation ----------
function init() {
  buildSegmented($('#today-flow'), (flow) => setTodayFlow(flow));
  buildSegmented($('#flow-chips'));
  buildChips($('#today-symptoms'), SYMPTOMS, toggleTodaySymptom);
  buildChips($('#symptom-chips'), SYMPTOMS);
  fillSettings();

  document.querySelector('.tabbar').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (b) goTo(b.dataset.tab);
  });
  window.addEventListener('hashchange', route);
  window.addEventListener('popstate', route);

  $('#btn-start').addEventListener('click', startPeriod);
  $('#btn-start-other').addEventListener('click', () => {
    goTo('calendar');
    toast('Touchez le premier jour de vos règles, puis choisissez le flux.');
  });
  $('#btn-end').addEventListener('click', () => endPeriod(false));
  $('#btn-end-yesterday').addEventListener('click', () => endPeriod(true));
  $('#btn-log-today').addEventListener('click', () => openDay(today));

  $('#cal-prev').addEventListener('click', () => shiftMonth(-1));
  $('#cal-next').addEventListener('click', () => shiftMonth(1));
  $('#cal-today').addEventListener('click', () => { calCursor = today.slice(0, 7); renderCalendar(); });
  $('#cal-grid').addEventListener('click', (e) => {
    const d = e.target.closest('.day');
    if (d) openDay(d.dataset.date);
  });

  $('#day-save').addEventListener('click', saveDay);
  $('#day-clear').addEventListener('click', clearDay);

  $('#reminders-form').addEventListener('change', updateReminderFields);
  $('#reminders-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    data.settings.reminders = normalizeReminders({
      periodNotice: f.elements.periodNotice.checked,
      noticeDays: f.elements.noticeDays.value,
      noticeTime: f.elements.noticeTime.value,
      logReminder: f.elements.logReminder.value,
      logTime: f.elements.logTime.value,
      discreet: f.elements.discreet.checked,
    });
    fillReminders();
    persist();
    toast('Rappels enregistrés. Pensez à réimporter le fichier agenda si vous l\'utilisez.');
  });
  $('#btn-notif').addEventListener('click', enableNotifications);
  $('#btn-ics').addEventListener('click', exportICS);

  $('#settings-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const next = normalize({ settings: { ...data.settings, ...Object.fromEntries(new FormData(e.target)) }, days: data.days });
    data.settings = next.settings;
    fillSettings();
    persist();
    toast('Réglages enregistrés.');
  });

  $('#btn-export').addEventListener('click', doExport);
  $('#btn-import').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', onImportFile);
  $('#password-dialog').addEventListener('close', onPasswordClose);

  $('#btn-wipe').addEventListener('click', () => {
    if (!confirm('Effacer définitivement toutes les données de cet appareil ? Pensez à exporter une sauvegarde avant.')) return;
    clearAll();
    data = load();
    fillSettings();
    refresh();
    toast('Toutes les données ont été effacées.');
  });

  // Recalcul au retour sur l'application (changement de jour possible)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && todayISO() !== today) refresh();
  });

  route();
  refresh();

  // Ouverture depuis la notification « Noter ma journée »
  if (new URLSearchParams(location.search).has('saisie')) {
    history.replaceState(null, '', location.pathname);
    openDay(today);
  }

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
    registerServiceWorker();
  }
}

// ---------- Mises à jour ----------
function registerServiceWorker() {
  // updateViaCache: 'none' : sw.js est toujours redemandé au serveur, jamais lu dans le cache HTTP.
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    // Une application installée peut rester ouverte des jours : on vérifie à chaque retour dessus.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch((err) => console.warn('Service worker non enregistré', err));

  // Quand une nouvelle version prend la main, on recharge la page pour l'afficher.
  let hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) { hadController = true; return; } // première installation : rien à recharger
    if (reloading) return;
    if (document.querySelector('dialog[open]')) {
      // Ne pas perdre une saisie en cours.
      toast('Nouvelle version disponible.', { label: 'Recharger', run: () => location.reload() });
      return;
    }
    reloading = true;
    location.reload();
  });
}

init();

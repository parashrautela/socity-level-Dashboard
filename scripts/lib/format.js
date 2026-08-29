/* ==========================================================================
   FORMATTING
   ---------------------------------------------------------------------------
   The old build stored display strings where it needed values:
     lastPing: "Just now"        — never aged, so a dead pod read as healthy
     slaHours: "8 hrs remaining" — never counted down
     "2026-08-27T18:30:00".replace('T',' ') — naive, no timezone
   Everything here derives display text from a real timestamp at render time.
   ========================================================================== */

export const TZ = 'Asia/Kolkata';
export const TZ_LABEL = 'IST';

const dtf = (opts) => new Intl.DateTimeFormat('en-IN', { timeZone: TZ, ...opts });

const FMT_TIME      = dtf({ hour: '2-digit', minute: '2-digit', hour12: true });
const FMT_DAY       = dtf({ day: '2-digit', month: 'short' });
const FMT_DAY_YEAR  = dtf({ day: '2-digit', month: 'short', year: 'numeric' });
const FMT_FULL      = dtf({ day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true });
const FMT_WEEKDAY   = dtf({ weekday: 'short' });

export const toDate = (v) => (v instanceof Date ? v : new Date(v));

/** "28 Aug, 06:15 am IST" — always carries the zone, because staff, couriers
 *  and Tuckit ops are not guaranteed to be in the same one. */
export function dateTime(v) {
  if (!v) return '—';
  return `${FMT_FULL.format(toDate(v))} ${TZ_LABEL}`;
}
export function timeOnly(v) { return v ? FMT_TIME.format(toDate(v)) : '—'; }
export function dayShort(v) { return v ? FMT_DAY.format(toDate(v)) : '—'; }
export function dayLong(v)  { return v ? FMT_DAY_YEAR.format(toDate(v)) : '—'; }
export function weekday(v)  { return v ? FMT_WEEKDAY.format(toDate(v)) : '—'; }

/** Relative age, past tense. "just now" / "12m ago" / "3h ago" / "2d ago" */
export function ago(v, now = Date.now()) {
  if (!v) return 'unknown';
  const mins = Math.floor((now - toDate(v).getTime()) / 60000);
  if (mins < 0) return 'just now';
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

/** Duration until a deadline. Negative reads as overdue, which is the state
 *  the ticket SLA most needs to communicate. */
export function until(v, now = Date.now()) {
  if (!v) return { text: 'no target', overdue: false, mins: null };
  const mins = Math.round((toDate(v).getTime() - now) / 60000);
  const overdue = mins < 0;
  const abs = Math.abs(mins);
  let text;
  if (abs < 60) text = `${abs}m`;
  else if (abs < 48 * 60) text = `${Math.floor(abs / 60)}h`;
  else text = `${Math.floor(abs / 1440)}d`;
  return { text: overdue ? `${text} overdue` : `${text} left`, overdue, mins };
}

/** Whole hours elapsed — the unit society parcel policy is written in. */
export function hoursSince(v, now = Date.now()) {
  if (!v) return 0;
  return Math.max(0, Math.floor((now - toDate(v).getTime()) / 3600000));
}

/** "59h" under two days, "2d 11h" beyond — 74h means nothing to a person. */
export function duration(hours) {
  if (hours == null) return '—';
  if (hours < 48) return `${hours}h`;
  const d = Math.floor(hours / 24);
  const h = hours % 24;
  return h ? `${d}d ${h}h` : `${d}d`;
}

export function isSameDay(a, b) {
  const key = dtf({ year: 'numeric', month: '2-digit', day: '2-digit' });
  return key.format(toDate(a)) === key.format(toDate(b));
}

export function dayKey(v) {
  const p = dtf({ year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(toDate(v));
  const get = (t) => p.find((x) => x.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function inr(n) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
}

export function pct(part, whole) {
  if (!whole) return null;
  return Math.round((part / whole) * 100);
}

export function initials(name) {
  return String(name || '?')
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

/** Show only the last four digits to anyone without full-contact permission. */
export function maskPhone(phone) {
  const s = String(phone || '');
  const digits = s.replace(/\D/g, '');
  if (digits.length < 4) return '••••';
  return `••• ••• ${digits.slice(-4)}`;
}

/* --- CSV ---------------------------------------------------------------- */

export function toCSV(rows, columns) {
  const cell = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = columns.map((c) => cell(c.label)).join(',');
  const body = rows.map((r) => columns.map((c) => cell(c.value(r))).join(',')).join('\n');
  return `${head}\n${body}`;
}

export function downloadCSV(filename, csv) {
  const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Tolerant CSV line parser — handles quoted fields containing commas. */
export function parseCSVLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

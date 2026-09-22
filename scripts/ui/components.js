/* ==========================================================================
   UI COMPONENTS
   ---------------------------------------------------------------------------
   The audit counted ~200 inline style attributes and no reusable components:
   every card, stat, pill and row was hand-assembled in each view, so two
   screens showing the same thing never looked the same. These are the shared
   pieces. Views compose them; they don't re-invent them.
   ========================================================================== */

import { html, raw, esc, icon } from '../lib/dom.js';
import { dateTime, ago, duration, pct } from '../lib/format.js';

/* --- Status vocabulary -----------------------------------------------------
   The audit found seven different names for one locker state (Jammed, Solenoid
   Fault, ERR-402, Offline, Hardware Fault, Hardware Diagnostic Alarm, JAMMED
   (Error 402)). One name per state, defined once, used everywhere. */
export const LOCKER_STATE = {
  available: { label: 'Free',           tone: 'ready',     glyph: '○' },
  occupied:  { label: 'In use',         tone: 'neutral',   glyph: '●' },
  overdue:   { label: 'Overdue',        tone: 'attention', glyph: '!' },
  ajar:      { label: 'Door open',      tone: 'open',      glyph: '◐' },
  fault:     { label: 'Out of service', tone: 'critical',  glyph: '×' },
};

export const TICKET_STATUS = {
  open:        { label: 'Needs review', tone: 'attention' },
  assigned:    { label: 'Sent to guard', tone: 'attention' },
  in_progress: { label: 'In progress', tone: 'neutral' },
  escalated:   { label: 'With Tuckit', tone: 'critical' },
  resolved:    { label: 'Resolved by guard', tone: 'ready' },
  closed:      { label: 'Closed', tone: 'neutral' },
};

export const SEVERITY = {
  high:   { label: 'Urgent', tone: 'critical' },
  medium: { label: 'Normal', tone: 'neutral' },
  low:    { label: 'Low',    tone: 'neutral' },
};

/* --- Atoms ---------------------------------------------------------------- */

export function pill(label, tone = 'neutral', glyph = null) {
  return html`<span class="pill pill--${raw(tone)}">${glyph ? raw(`<span class="pill__glyph">${esc(glyph)}</span>`) : ''}${label}</span>`;
}

export function dot(tone) { return raw(`<span class="dot dot--${esc(tone)}"></span>`); }

export function btn({ label, action, tone = 'secondary', size = 'sm', iconName = null, data = {}, disabled = false, title = null, type = 'button' }) {
  const attrs = Object.entries(data).map(([k, v]) => `data-${esc(k)}="${esc(v)}"`).join(' ');
  return raw(`<button type="${esc(type)}" class="btn btn--${esc(tone)}${size ? ` btn--${esc(size)}` : ''}"`
    + ` data-action="${esc(action)}" ${attrs}${disabled ? ' disabled' : ''}`
    + `${title ? ` title="${esc(title)}"` : ''}>${iconName ? icon(iconName, size === 'sm' ? 13 : 15) : ''}<span>${esc(label)}</span></button>`);
}

/* --- Page head ------------------------------------------------------------ */

export function pageHead({ title, sub, actions = [] }) {
  return html`
    <div class="page-head">
      <div class="stack g-1">
        <h1 class="t-page">${title}</h1>
        ${sub ? raw(`<p class="t-sub">${esc(sub)}</p>`) : ''}
      </div>
      ${actions.length ? raw(`<div class="page-head__actions">${actions.map((a) => a.str ?? a).join('')}</div>`) : ''}
    </div>`;
}

/* --- Banner --------------------------------------------------------------- */

export function banner({ tone = 'info', iconName = 'info', title, text, actions = [] }) {
  return html`
    <div class="banner banner--${raw(tone)}" role="${raw(tone === 'critical' ? 'alert' : 'status')}">
      <div class="banner__body">
        ${raw(icon(iconName, 16))}
        <div class="banner__text"><b>${title}</b>${text ? raw(` ${esc(text)}`) : ''}</div>
      </div>
      ${actions.length ? raw(`<div class="banner__actions">${actions.map((a) => a.str ?? a).join('')}</div>`) : ''}
    </div>`;
}

/* --- Stat tile ------------------------------------------------------------
   Takes explicit buckets so the bar is drawn to scale and the numbers always
   sum. The old tiles printed four counts that added to 47 of 48. */

export function stat({ label, value, unit = null, tone = null, badge = null, foot = null, bars = null }) {
  const total = bars ? bars.reduce((s, b) => s + b.count, 0) : 0;
  return html`
    <div class="stat">
      <div class="stat__head">
        <span class="t-label">${label}</span>
        ${badge ? raw(badge.str ?? badge) : ''}
      </div>
      <div class="stat__value${raw(tone ? ` stat__value--${tone}` : '')}">
        <span>${value}</span>${unit ? raw(`<span class="stat__unit">${esc(unit)}</span>`) : ''}
      </div>
      ${bars && total ? raw(`<div class="stat__bar" role="presentation">${bars
        .filter((b) => b.count > 0)
        .map((b) => `<span class="b-${esc(b.tone)}" style="width:${((b.count / total) * 100).toFixed(2)}%"></span>`)
        .join('')}</div>`) : ''}
      ${foot ? raw(`<div class="stat__foot">${foot.str ?? foot}</div>`) : ''}
    </div>`;
}

/* --- Card / panel --------------------------------------------------------- */

export function card({ title, sub, action = null, body, className = '' }) {
  return html`
    <section class="card ${raw(className)}">
      ${title ? raw(`<header class="card__head"><div class="card__title">
        <h2 class="t-card">${esc(title)}</h2>
        ${sub ? `<p class="t-sub">${esc(sub)}</p>` : ''}
      </div>${action ? (action.str ?? action) : ''}</header>`) : ''}
      ${raw(body.str ?? body)}
    </section>`;
}

export function panel({ barLeft = '', barRight = '', body, className = '' }) {
  return html`
    <section class="panel ${raw(className)}">
      ${barLeft || barRight ? raw(`<div class="panel__bar">
        <div class="row g-3 wrap">${barLeft.str ?? barLeft}</div>
        <div class="row g-2 wrap">${barRight.str ?? barRight}</div>
      </div>`) : ''}
      ${raw(body.str ?? body)}
    </section>`;
}

/* --- Empty states ---------------------------------------------------------
   Every list has one now. The old announcements view rendered literally
   nothing when the array was empty. */

export function empty({ iconName = 'box', title, text, action = null, inline = false }) {
  return html`
    <div class="empty ${raw(inline ? 'empty--inline' : '')}">
      <div class="empty__icon">${raw(icon(iconName, 28))}</div>
      <p class="empty__title">${title}</p>
      ${text ? raw(`<p class="empty__text">${esc(text)}</p>`) : ''}
      ${action ? raw(action.str ?? action) : ''}
    </div>`;
}

/** Shown wherever a chart has no telemetry to draw. Replaces a bar chart that
 *  was generated with Math.random() at render time. */
export function noData(message) {
  return html`<div class="nodata">${message}</div>`;
}

/* --- Table ---------------------------------------------------------------- */

export function table({ columns, rows, renderRow, emptyState }) {
  if (!rows.length) return empty(emptyState);
  return html`
    <div class="table-scroll">
      <table class="table">
        <thead><tr>${raw(columns.map((c) =>
          `<th${c.align === 'end' ? ' class="cell-end"' : ''}>${esc(c.label)}</th>`).join(''))}</tr></thead>
        <tbody>${raw(rows.map(renderRow).map((r) => r.str ?? r).join(''))}</tbody>
      </table>
    </div>`;
}

/* --- Activity feed --------------------------------------------------------
   One component, one data shape. The audited build had three overlapping logs
   with different markup and different fields. */

export function activityFeed(events, { showPod = true } = {}) {
  if (!events.length) {
    return empty({ iconName: 'clock', title: 'Nothing logged yet', text: 'Drop-offs, collections and staff actions appear here as they happen.', inline: true });
  }
  return html`<div class="feed">${raw(events.map((e) => html`
    <div class="feed__item">
      <div class="feed__rail">${dot(e.tone || 'neutral')}</div>
      <div class="feed__body">
        <div class="feed__top">
          <span class="feed__what">${e.summary}</span>
          <span class="feed__when" title="${raw(esc(dateTime(e.at)))}">${ago(e.at)}</span>
        </div>
        ${e.detail ? raw(`<p class="feed__detail">${esc(e.detail)}</p>`) : ''}
        <p class="feed__who">
          <b>${e.actor}</b>${e.actorVerified === false ? raw(' <span class="pill pill--attention"><span class="pill__glyph">!</span>unverified</span>') : ''}
          ${showPod && e.compartmentId ? raw(` · <span class="code">${esc(e.compartmentId)}</span>`) : ''}
        </p>
      </div>
    </div>`).map((r) => r.str ?? r).join(''))}</div>`;
}

/* --- Locker grid ----------------------------------------------------------
   Renders the pod's true rows and columns. The old grid used auto-fill, so it
   reflowed with the browser window and never matched the physical unit — a
   guard using it to find A08 on the wall was being misled. */

export function lockerGrid(pod, views, { asList = false } = {}) {
  const cells = views.map((v) => lockerCell(v, asList)).map((r) => r.str ?? r).join('');
  if (asList) return html`<div class="locker-list">${raw(cells)}</div>`;
  return html`
    <div class="pod-frame">
      <div class="pod-grid" style="grid-template-columns: repeat(${raw(String(pod.layout.cols))}, minmax(132px, 1fr));"
           role="group" aria-label="${raw(esc(pod.name))} lockers, ${raw(String(pod.layout.rows))} rows by ${raw(String(pod.layout.cols))} columns">
        ${raw(cells)}
      </div>
    </div>`;
}

function lockerCell(v, asList) {
  const label = `Locker ${v.id}, ${v.label}${v.parcel ? `, holding a parcel for ${v.parcel.residentName}, flat ${v.parcel.flat}, ${duration(v.ageHours)} in the pod` : ''}`;
  return html`
    <button type="button" class="locker locker--${raw(v.key === 'overdue' ? 'overdue' : v.state)}"
            data-action="inspect" data-pod="${raw(esc(v.pod.id))}" data-comp="${raw(esc(v.id))}"
            style="${raw(asList ? '' : `grid-row:${v.row};grid-column:${v.col};`)}"
            aria-label="${raw(esc(label))}">
      <span class="locker__top">
        <span class="locker__id">${v.id}</span>
        <span class="locker__size">${v.size}</span>
      </span>
      <span class="locker__mid">
        ${v.parcel
          ? raw(`<span class="locker__who">${esc(v.parcel.residentName)}</span><span class="locker__flat">${esc(v.parcel.flat)}</span>`)
          : v.state === 'fault'
            ? raw('<span class="locker__err">Out of service</span>')
            : raw('<span class="locker__free">Free</span>')}
      </span>
      <span class="locker__bot">
        ${pill(v.label, v.tone, v.glyph)}
        ${v.parcel ? raw(`<span class="locker__age${v.overdue ? ' locker__age--overdue' : ''}">${esc(duration(v.ageHours))}</span>`) : ''}
      </span>
    </button>`;
}

/* --- Charts ---------------------------------------------------------------
   Data in, bars out. Nothing is generated here. */

export function barChart({ series, max, axis = [], height = 110 }) {
  if (!series.length) return noData('No telemetry for this period yet.');
  const cap = max || Math.max(...series.flatMap((c) => c.bars.map((b) => b.value)), 1);
  return html`
    <div class="chart" style="height:${raw(String(height))}px" role="img" aria-label="Bar chart">
      ${raw(series.map((col) => `<div class="chart__col" title="${esc(col.title || '')}">${
        col.bars.map((b) => `<div class="chart__bar chart__bar--${esc(b.tone || 'neutral')}" style="height:${((b.value / cap) * 100).toFixed(1)}%"></div>`).join('')
      }</div>`).join(''))}
    </div>
    ${axis.length ? raw(`<div class="chart__axis">${axis.map((a) => `<span>${esc(a)}</span>`).join('')}</div>`) : ''}`;
}

export function chartLegend(keys) {
  return html`<div class="chart-legend">${raw(keys.map((k) =>
    `<span class="chart-legend__key"><span class="chart-legend__sw" style="background:var(--${esc(k.tone)})"></span>${esc(k.label)}</span>`).join(''))}</div>`;
}

/** Marks any figure that comes from seeded demo data rather than a live pod.
 *  The audit's point stands: an unlabelled fake number is worse than none. */
export function demoDataNote(what = 'this chart') {
  return html`<p class="t-meta" style="margin-top:8px">Demo data — ${what} is from the sample dataset, not a live pod feed.</p>`;
}

/* --- Capacity ------------------------------------------------------------- */

export function capacityBars(rows) {
  return html`<div class="capacity">${raw(rows.map((r) => {
    const used = r.holding + r.fault;
    const share = pct(used, r.total) || 0;
    const cls = share >= 100 ? 'capacity__fill--full' : share >= 75 ? 'capacity__fill--tight' : '';
    return html`
      <div class="capacity__row">
        <span class="capacity__label">Size ${r.size}</span>
        <span class="capacity__track" role="img" aria-label="${raw(esc(`${r.available} of ${r.total} size ${r.size} lockers free`))}">
          <span class="capacity__fill ${raw(cls)}" style="width:${raw(String(share))}%"></span>
        </span>
        <span class="capacity__num">${r.available} of ${r.total} free</span>
      </div>`;
  }).map((r) => r.str ?? r).join(''))}</div>`;
}

/* --- Key/value block ------------------------------------------------------ */

export function kv(items) {
  return html`<div class="kv">${raw(items.map((i) => `
    <div class="kv__item">
      <span class="t-label">${esc(i.label)}</span>
      <span class="kv__value">${i.html ? i.html : esc(i.value)}</span>
      ${i.note ? `<span class="t-meta">${esc(i.note)}</span>` : ''}
    </div>`).join(''))}</div>`;
}

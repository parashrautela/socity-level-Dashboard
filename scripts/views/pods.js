/* ==========================================================================
   PODS & HARDWARE
   ---------------------------------------------------------------------------
   • Pod health is derived from lastPingAt, so a pod that stops reporting says
     so. The old build hardcoded lastPing: "Just now" and had no offline state
     at all — losing 4G, the most likely hardware event, read as healthy.
   • The locker grid renders the pod's real rows and columns instead of
     reflowing with the window.
   • Legend counts are mutually exclusive. The old legend summed to 22 of 20
     because overdue was counted both inside occupied and again on its own.
   • The uptime chart reads stored daily records. It used to be Math.random(),
     re-rolled on every render, on a surface §4.1 justifies as *evidence*.
   ========================================================================== */

import { store } from '../store.js';
import { html, raw, esc, icon } from '../lib/dom.js';
import { ago, dateTime, dayShort } from '../lib/format.js';
import {
  pageHead, banner, card, panel, btn, pill, lockerGrid, barChart,
  chartLegend, demoDataNote, capacityBars, empty, LOCKER_STATE,
} from '../ui/components.js';

export function renderPods(routeId, query) {
  const now = Date.now();
  const pod = store.pod(routeId) || store.data.pods[0];
  const status = store.podStatus(pod, now);
  const views = pod.compartments.map((c) => store.compartmentView(pod, c, now));

  const counts = { available: 0, occupied: 0, overdue: 0, ajar: 0, fault: 0 };
  views.forEach((v) => { counts[v.key] += 1; });
  /* occupied excludes overdue here, so the five legend numbers sum to total. */
  const total = views.length;

  const isNarrow = window.matchMedia('(max-width: 720px)').matches;

  return html`
    ${pageHead({
      title: pod.name,
      sub: `${pod.location} · ${pod.code}`,
      actions: [
        store.can('pods.unlock')
          ? btn({ label: 'Open a locker', action: 'open-unlock', tone: 'primary', iconName: 'unlock', data: { pod: pod.id } })
          : '',
        store.can('reports.export')
          ? btn({ label: 'Export lockers', action: 'export-lockers', iconName: 'download', data: { pod: pod.id } })
          : '',
      ].filter(Boolean),
    })}

    <div class="seg" role="tablist" aria-label="Choose a pod" style="margin-bottom:var(--s-4)">
      ${raw(store.data.pods.map((p) => {
        const s = store.podStatus(p, now);
        const bad = s.key !== 'online';
        return `<button type="button" class="seg__btn" role="tab" aria-selected="${p.id === pod.id}"
                  data-action="select-pod" data-pod="${esc(p.id)}">
                  ${bad ? `<span class="dot dot--${esc(s.tone)}"></span>` : ''}${esc(p.name)}
                </button>`;
      }).join(''))}
    </div>

    ${status.key !== 'online' ? raw(banner({
      tone: status.key === 'stale' ? 'attention' : 'critical',
      iconName: 'wifiOff',
      title: `${pod.name} last checked in ${ago(pod.lastPingAt, now)}.`,
      text: status.key === 'stale'
        ? 'Everything below is the last known state, not live. Give it a few minutes before acting on it.'
        : 'This pod is not reachable. Lockers may be unusable and couriers may be turning up to a dead unit. Everything below is the last known state.',
      actions: store.can('tickets.create')
        ? [btn({ label: 'Report it', action: 'open-new-ticket', tone: 'secondary', data: { pod: pod.id, type: 'hardware', severity: 'high' } })]
        : [],
    }).str ?? '') : ''}

    ${raw(telemetry(pod, status, counts, total, now).str ?? '')}

    <div class="row between wrap g-3" style="margin:var(--s-5) 0 var(--s-3)">
      <div class="legend" role="list" aria-label="Locker states">
        ${raw(Object.entries(LOCKER_STATE).map(([key, meta]) =>
          `<span class="legend__item" role="listitem">
             <span class="dot dot--${esc(meta.tone)}"></span>${esc(meta.label)} <b>${counts[key]}</b>
           </span>`).join(''))}
        <span class="legend__item t-meta">${total} lockers in total</span>
      </div>
      <span class="t-sub">${isNarrow ? 'Tap a locker to inspect it.' : 'The grid matches the physical unit. Click a locker to inspect it.'}</span>
    </div>

    ${lockerGrid(pod, views, { asList: isNarrow })}

    <div class="grid grid--split section-gap">
      ${card({
        title: 'Space by locker size',
        sub: 'The constraint is almost never total lockers — it’s the small ones.',
        body: capacityBars(sizeRows(views)),
      })}

      ${card({
        title: 'Daily uptime, last 30 days',
        sub: 'Percentage of the day this pod was reporting.',
        action: store.can('reports.export')
          ? btn({ label: 'Export', action: 'export-uptime', iconName: 'download', data: { pod: pod.id } })
          : null,
        body: uptimeChart(pod),
      })}
    </div>`;
}

function telemetry(pod, status, counts, total, now) {
  const free = counts.available;
  const stale = status.key !== 'online';
  /* When a pod is not reporting, live-ish readings are shown as unknown rather
     than as the last value dressed up as current. */
  const unknown = (label) => raw(`<span class="telemetry__value telemetry__value--unknown">${esc(label)}</span>`);

  return html`
    <div class="telemetry ${raw(status.key === 'offline' ? 'telemetry--offline' : '')}">
      <div class="telemetry__item">
        <span class="t-label">Status</span>
        <span class="telemetry__value"><span class="dot dot--${raw(status.tone)}"></span>${status.label}</span>
      </div>
      <div class="telemetry__item">
        <span class="t-label">Last check-in</span>
        <span class="telemetry__value" title="${raw(esc(dateTime(pod.lastPingAt)))}">${ago(pod.lastPingAt, now)}</span>
      </div>
      <div class="telemetry__item">
        <span class="t-label">Connection</span>
        ${stale ? unknown('Unknown') : raw(`<span class="telemetry__value">${esc(pod.link.label)} · ${esc(String(pod.link.bars))}/4</span>`)}
      </div>
      <div class="telemetry__item">
        <span class="t-label">Power</span>
        ${stale ? unknown('Unknown') : raw(`<span class="telemetry__value">${esc(pod.power === 'mains' ? 'Mains' : pod.power)}</span>`)}
      </div>
      <div class="telemetry__item">
        <span class="t-label">Firmware</span>
        <span class="telemetry__value">${pod.firmware}</span>
      </div>
      <div class="telemetry__item">
        <span class="t-label">Free right now</span>
        <span class="telemetry__value">${free} of ${total}</span>
      </div>
    </div>`;
}

function sizeRows(views) {
  const map = new Map();
  views.forEach((v) => {
    if (!map.has(v.size)) map.set(v.size, { size: v.size, total: 0, available: 0, holding: 0, fault: 0 });
    const row = map.get(v.size);
    row.total += 1;
    if (v.state === 'available') row.available += 1;
    else if (v.state === 'fault') row.fault += 1;
    else row.holding += 1;
  });
  return Array.from(map.values());
}

function uptimeChart(pod) {
  if (!pod.history || !pod.history.length) {
    return empty({ iconName: 'clock', title: 'No uptime history yet', text: 'Daily records start appearing once the pod has been reporting for a full day.', inline: true });
  }
  const series = pod.history.map((d) => ({
    title: `${dayShort(d.date)} — ${d.uptimePct}% reporting${d.incidents ? `, ${d.incidents} incident` : ''}`,
    bars: [{ value: d.uptimePct, tone: d.uptimePct < 95 ? 'critical' : 'ready' }],
  }));
  const worst = pod.history.reduce((a, b) => (b.uptimePct < a.uptimePct ? b : a));
  return html`
    ${barChart({ series, max: 100, axis: ['30 days ago', '15 days ago', 'Today'] })}
    ${chartLegend([{ tone: 'ready', label: 'Reporting normally' }, { tone: 'critical', label: 'Below 95%' }])}
    <p class="t-sub" style="margin-top:var(--s-2)">
      Worst day: ${dayShort(worst.date)} at ${worst.uptimePct}%.
    </p>
    ${demoDataNote('uptime history')}`;
}

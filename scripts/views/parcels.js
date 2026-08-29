/* ==========================================================================
   DELIVERY & PARCELS
   ---------------------------------------------------------------------------
   • The live table is searchable. §4.3 says the most common question in the
     building is "is my parcel here" — the audited build had no search on this
     screen at all.
   • The table scrolls horizontally instead of clipping. Send Nudge used to be
     physically unreachable at 1280px.
   • The courier log has a date range, a search and an export, and shows whether
     the agent was a registered one (Part 3). The old log couldn't tell a
     verified agent from an unknown person and showed only what fit on screen.
   • Reminder history is visible, so "did chasing them work?" is answerable.
   ========================================================================== */

import { store } from '../store.js';
import { html, raw, esc, icon } from '../lib/dom.js';
import { ago, duration, dateTime, dayShort, timeOnly } from '../lib/format.js';
import {
  pageHead, panel, card, table, btn, pill, empty, barChart,
  chartLegend, demoDataNote, capacityBars,
} from '../ui/components.js';

export function renderParcels(_id, query) {
  const tab = query.tab || 'live';
  const now = Date.now();
  const live = store.liveParcels(now);
  const overdueCount = live.filter((p) => p.overdue).length;

  return html`
    ${pageHead({
      title: 'Delivery & parcels',
      sub: 'What’s sitting in the pods right now, who dropped it, and who still needs to collect.',
      actions: store.can('reports.export')
        ? [btn({ label: 'Export', action: 'export-parcels', iconName: 'download', data: { tab } })]
        : [],
    })}

    <div class="seg" role="tablist" aria-label="Parcel views" style="margin-bottom:var(--s-4)">
      ${raw([
        ['live', `In the pods (${live.length})`],
        ['couriers', 'Delivery log'],
        ['trends', 'Volume'],
      ].map(([key, label]) =>
        `<button type="button" class="seg__btn" role="tab" aria-selected="${key === tab}"
           data-action="set-query" data-key="tab" data-value="${esc(key)}">${esc(label)}</button>`).join(''))}
    </div>

    ${raw((tab === 'couriers' ? courierLog(query, now)
         : tab === 'trends'   ? trends(now)
         : liveTable(live, overdueCount, query, now)).str ?? '')}`;
}

/* ==========================================================================
   LIVE
   ========================================================================== */

function liveTable(all, overdueCount, query, now) {
  const q = (query.q || '').toLowerCase();
  const filter = query.filter || 'all';

  let rows = all;
  if (filter === 'overdue') rows = rows.filter((p) => p.overdue);
  if (filter === 'ajar') rows = rows.filter((p) => p.ajar);
  if (filter === 'hold') rows = rows.filter((p) => p.onHold);
  if (q) {
    rows = rows.filter((p) => `${p.residentName} ${p.flat} ${p.id} ${p.compartmentId} ${p.courier} ${p.pod.name}`
      .toLowerCase().includes(q));
  }

  const threshold = store.data.society.policy.overdueHours;

  return panel({
    barLeft: raw(`
      <div class="search" style="min-width:min(320px, 60vw)">
        <span class="search__icon">${icon('search', 14)}</span>
        <input type="search" class="input" id="parcelSearch" placeholder="Flat, name, locker or parcel ID"
               value="${esc(query.q || '')}" data-live-search="q" aria-label="Search parcels in pods">
      </div>`),
    barRight: raw(`
      <div class="seg">
        ${[['all', `All (${all.length})`],
           ['overdue', `Overdue (${overdueCount})`],
           ['ajar', `Door open (${all.filter((p) => p.ajar).length})`],
           ['hold', `On hold (${all.filter((p) => p.onHold).length})`]]
          .map(([key, label]) => `<button type="button" class="seg__btn ${key === filter ? 'is-active' : ''}"
            data-action="set-query" data-key="filter" data-value="${esc(key)}">${esc(label)}</button>`).join('')}
      </div>`),
    body: table({
      columns: [
        { label: 'Locker' }, { label: 'For' }, { label: 'Courier' },
        { label: 'In the pod' }, { label: 'Reminders' }, { label: 'State' },
        { label: 'Action', align: 'end' },
      ],
      rows,
      emptyState: q || filter !== 'all'
        ? { iconName: 'search', title: 'Nothing matches', text: 'Try a different flat number, name or locker ID, or clear the filter.', inline: true }
        : { iconName: 'box', title: 'Every locker is empty', text: 'Parcels appear here the moment a courier drops one in.', inline: true },
      renderRow: (p) => html`
        <tr class="${raw(p.overdue ? 'is-flagged' : '')}">
          <td>
            <span class="code">${p.compartmentId}</span>
            <div class="t-meta">${p.pod.name}</div>
          </td>
          <td>
            <div class="cell-strong">${p.residentName}</div>
            <div class="t-meta">${p.flat} · ${p.id}</div>
          </td>
          <td>
            <div>${p.courier}</div>
            ${p.agentVerified ? '' : raw(`<div class="t-meta">${esc('Unregistered courier')}</div>`)}
          </td>
          <td class="cell-num" title="${raw(esc(`Dropped ${dateTime(p.droppedAt)}`))}">
            <span class="${raw(p.overdue ? 'cell-strong' : '')}">${duration(p.ageHours)}</span>
            <div class="t-meta">${dayShort(p.droppedAt)}, ${timeOnly(p.droppedAt)}</div>
          </td>
          <td class="cell-num">
            ${p.remindersSent
              ? raw(`${p.remindersSent}<div class="t-meta">last ${esc(ago(p.lastReminderAt))}</div>`)
              : raw('<span class="t-meta">none</span>')}
          </td>
          <td>
            ${p.onHold ? pill('On hold', 'neutral', '⏸')
              : p.overdue ? pill(`Over ${threshold}h`, 'attention', '!')
              : p.ajar ? pill('Door open', 'open', '◐')
              : pill('In use', 'neutral', '●')}
          </td>
          <td class="cell-end">
            <div class="btn-group" style="justify-content:flex-end">
              ${store.can('parcels.remind') && !p.onHold
                ? btn({ label: 'Remind', action: 'remind', iconName: 'bell', tone: p.overdue ? 'primary' : 'secondary', data: { parcel: p.id } })
                : ''}
              ${btn({ label: 'Details', action: 'inspect', data: { pod: p.podId, comp: p.compartmentId } })}
            </div>
          </td>
        </tr>`,
    }),
  });
}

/* ==========================================================================
   DELIVERY LOG
   ========================================================================== */

function courierLog(query, now) {
  const from = query.from || '';
  const to = query.to || '';
  const q = query.q || '';
  const onlyUnverified = query.unverified === '1';

  let events = store.activity({ kinds: ['drop', 'collect'], from: from || null, to: to || null, query: q }, now);
  if (onlyUnverified) events = events.filter((e) => e.actorVerified === false);

  return html`
    ${panel({
      barLeft: raw(`
        <div class="search" style="min-width:min(280px, 60vw)">
          <span class="search__icon">${icon('search', 14)}</span>
          <input type="search" class="input" placeholder="Agent, flat, locker or parcel ID"
                 value="${esc(q)}" data-live-search="q" aria-label="Search the delivery log">
        </div>`),
      barRight: raw(`
        <label class="t-meta" style="display:flex;align-items:center;gap:6px">From
          <input type="date" class="input" style="width:auto;min-height:30px" value="${esc(from)}"
                 data-action="set-date" data-key="from" aria-label="From date"></label>
        <label class="t-meta" style="display:flex;align-items:center;gap:6px">To
          <input type="date" class="input" style="width:auto;min-height:30px" value="${esc(to)}"
                 data-action="set-date" data-key="to" aria-label="To date"></label>
        <label class="check"><input type="checkbox" ${onlyUnverified ? 'checked' : ''}
          data-action="set-query" data-key="unverified" data-value="${onlyUnverified ? '' : '1'}">
          <span>Unregistered only</span></label>
        ${store.can('reports.export')
          ? `<button type="button" class="btn btn--secondary btn--sm" data-action="export-log">${icon('download', 13)}<span>Export</span></button>`
          : ''}`),
      body: table({
        columns: [{ label: 'When' }, { label: 'What' }, { label: 'Who' }, { label: 'Locker' }, { label: 'For' }, { label: 'Detail' }],
        rows: events.slice(0, 200),
        emptyState: { iconName: 'file', title: 'No deliveries in this range', text: 'Widen the dates, or clear the search to see everything.', inline: true },
        renderRow: (e) => html`
          <tr>
            <td class="cell-num" style="white-space:nowrap">
              ${dayShort(e.at)}<div class="t-meta">${timeOnly(e.at)}</div>
            </td>
            <td>${e.kind === 'drop' ? pill('Dropped', 'neutral', '↓') : pill('Collected', 'ready', '↑')}</td>
            <td>
              <div class="cell-strong">${e.actor}</div>
              ${e.actorVerified === false
                ? raw(`<div>${pill('Not a registered agent', 'attention', '!').str ?? pill('Not a registered agent', 'attention', '!')}</div>`)
                : e.actorVerified === true ? raw('<div class="t-meta">Registered agent</div>') : ''}
            </td>
            <td><span class="code">${e.compartmentId || '—'}</span></td>
            <td>${e.subject}</td>
            <td class="t-sub" style="min-width:240px">${e.detail}</td>
          </tr>`,
      }),
    })}
    ${events.length > 200 ? raw(`<p class="t-sub" style="margin-top:var(--s-3)">Showing the 200 most recent of ${events.length} matching entries. Narrow the dates, or export the full range.</p>`) : ''}`;
}

/* ==========================================================================
   VOLUME
   ========================================================================== */

function trends(now) {
  /* Built from the stored daily records on each pod. The audited build had a
     hardcoded 14-day array that was identical for every society, forever. */
  const days = new Map();
  store.data.pods.forEach((pod) => {
    (pod.history || []).forEach((d) => {
      if (!days.has(d.date)) days.set(d.date, { date: d.date, drops: 0, pickups: 0 });
      const row = days.get(d.date);
      row.drops += d.drops;
      row.pickups += d.pickups;
    });
  });
  const rows = Array.from(days.values()).sort((a, b) => a.date.localeCompare(b.date)).slice(-14);

  if (!rows.length) {
    return card({
      title: 'Delivery volume',
      body: empty({ iconName: 'clock', title: 'Not enough history yet', text: 'Daily volume appears once the pods have been running for a few days.', inline: true }),
    });
  }

  const totalDrops = rows.reduce((s, r) => s + r.drops, 0);
  const totalPickups = rows.reduce((s, r) => s + r.pickups, 0);
  const gap = totalDrops - totalPickups;

  return html`
    ${card({
      title: 'Drops and collections, last 14 days',
      sub: 'Across all three pods.',
      body: html`
        ${barChart({
          series: rows.map((r) => ({
            title: `${dayShort(r.date)} — ${r.drops} dropped, ${r.pickups} collected`,
            bars: [{ value: r.drops, tone: 'brand' }, { value: r.pickups, tone: 'ready' }],
          })),
          axis: [dayShort(rows[0].date), dayShort(rows[Math.floor(rows.length / 2)].date), 'Today'],
          height: 150,
        })}
        ${chartLegend([{ tone: 'brand', label: 'Dropped by couriers' }, { tone: 'ready', label: 'Collected by residents' }])}
        <p class="t-sub" style="margin-top:var(--s-3)">
          ${totalDrops} dropped, ${totalPickups} collected.
          ${gap > 0
            ? raw(`<b>${gap} more went in than came out</b> — that gap is what fills the lockers up.`)
            : 'Collections are keeping pace with deliveries.'}
        </p>
        ${demoDataNote('daily volume')}`,
    })}

    <div class="section-gap">
      ${card({
        title: 'Space by locker size',
        sub: 'Right now, across all pods.',
        body: capacityBars(store.capacityBySize(now)),
      })}
    </div>`;
}

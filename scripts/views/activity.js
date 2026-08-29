/* ==========================================================================
   ACTIVITY LOG
   ---------------------------------------------------------------------------
   The evidence surface. §4.3 is explicit that the visit log is "evidence, not
   just information", and §4.1 says the reason-code log protects the supervisor
   and Tuckit in a dispute. The audited build could not deliver on either: it
   rendered whatever fit on screen with no date range, no search, no filter and
   no export, and every manual action was attributed to the string "Security
   Guard" while two guards were on the account.

   Everything here is filterable by date, kind, person and free text, and the
   filtered set is exactly what exports.
   ========================================================================== */

import { store } from '../store.js';
import { html, raw, esc, icon } from '../lib/dom.js';
import { ago, dateTime, dayShort, timeOnly } from '../lib/format.js';
import { UNLOCK_REASONS } from '../data/seed.js';
import { pageHead, panel, table, btn, pill, empty } from '../ui/components.js';

const KINDS = [
  ['all', 'Everything'],
  ['unlock', 'Manual unlocks'],
  ['drop', 'Drop-offs'],
  ['collect', 'Collections'],
  ['reminder', 'Reminders'],
  ['fault', 'Faults'],
  ['ticket', 'Tickets'],
  ['resident', 'Resident changes'],
  ['staff', 'Staff access'],
  ['announcement', 'Announcements'],
  ['settings', 'Settings'],
];

export function renderActivity(_id, query) {
  const now = Date.now();
  const kind = query.kind || 'all';
  const q = query.q || '';
  const from = query.from || '';
  const to = query.to || '';
  const actor = query.actor || 'all';

  let events = store.activity({
    kinds: kind === 'all' ? null : [kind],
    from: from || null,
    to: to || null,
    query: q,
  }, now);

  if (actor !== 'all') {
    const name = store.userName(actor);
    events = events.filter((e) => e.actor && e.actor.startsWith(name));
  }

  const unlocks = events.filter((e) => e.kind === 'unlock');

  return html`
    ${pageHead({
      title: 'Activity log',
      sub: 'Every drop-off, collection, manual unlock and staff action — who did it, when, and why.',
      actions: store.can('reports.export')
        ? [btn({ label: 'Export what’s shown', action: 'export-activity', iconName: 'download' })]
        : [],
    })}

    ${unlocks.length ? raw(`
      <div class="banner banner--info">
        <div class="banner__body">${icon('unlock', 16)}
          <div class="banner__text">
            <b>${unlocks.length} manual unlock${unlocks.length > 1 ? 's' : ''} in this view.</b>
            Every one records who opened the locker, the reason they chose, and what was inside at the time.
          </div>
        </div>
      </div>`) : ''}

    ${panel({
      barLeft: raw(`
        <div class="search" style="min-width:min(280px, 55vw)">
          <span class="search__icon">${icon('search', 14)}</span>
          <input type="search" class="input" placeholder="Name, locker, flat or parcel ID"
                 value="${esc(q)}" data-live-search="q" aria-label="Search the activity log">
        </div>
        <label class="sr-only" for="kindFilter">Filter by type</label>
        <select class="select" id="kindFilter" style="width:auto" data-action="set-select" data-key="kind">
          ${KINDS.map(([k, label]) => `<option value="${esc(k)}"${k === kind ? ' selected' : ''}>${esc(label)}</option>`).join('')}
        </select>
        <label class="sr-only" for="actorFilter">Filter by person</label>
        <select class="select" id="actorFilter" style="width:auto" data-action="set-select" data-key="actor">
          <option value="all"${actor === 'all' ? ' selected' : ''}>Anyone</option>
          ${store.data.users.map((u) => `<option value="${esc(u.id)}"${actor === u.id ? ' selected' : ''}>${esc(u.name)}</option>`).join('')}
        </select>`),
      barRight: raw(`
        <label class="t-meta" style="display:flex;align-items:center;gap:6px">From
          <input type="date" class="input" style="width:auto;min-height:30px" value="${esc(from)}"
                 data-action="set-date" data-key="from" aria-label="From date"></label>
        <label class="t-meta" style="display:flex;align-items:center;gap:6px">To
          <input type="date" class="input" style="width:auto;min-height:30px" value="${esc(to)}"
                 data-action="set-date" data-key="to" aria-label="To date"></label>
        <span class="t-meta">${events.length} entries</span>`),
      body: table({
        columns: [{ label: 'When' }, { label: 'What happened' }, { label: 'Who' }, { label: 'Where' }, { label: 'Reason & detail' }],
        rows: events.slice(0, 250),
        emptyState: {
          iconName: 'file',
          title: 'Nothing matches those filters',
          text: 'Widen the date range, choose a different type, or clear the search.',
          inline: true,
        },
        renderRow: (e) => html`
          <tr>
            <td class="cell-num" style="white-space:nowrap" title="${raw(esc(dateTime(e.at)))}">
              ${dayShort(e.at)}<div class="t-meta">${timeOnly(e.at)}</div>
            </td>
            <td>
              <div class="cell-strong">${e.summary}</div>
              ${e.subject ? raw(`<div class="t-meta">${esc(e.subject)}</div>`) : ''}
            </td>
            <td>
              <div>${e.actor}</div>
              ${e.actorVerified === false
                ? raw(`<div>${(pill('Unregistered', 'attention', '!').str ?? pill('Unregistered', 'attention', '!'))}</div>`)
                : ''}
            </td>
            <td>
              ${e.compartmentId ? raw(`<span class="code">${esc(e.compartmentId)}</span>`) : raw('<span class="t-meta">—</span>')}
              ${e.podId ? raw(`<div class="t-meta">${esc(store.pod(e.podId)?.name || e.podId)}</div>`) : ''}
            </td>
            <td class="t-sub" style="min-width:260px">
              ${e.reasonCode ? raw(`<b>${esc(reasonLabel(e.reasonCode))}</b><br>`) : ''}
              ${e.detail}
            </td>
          </tr>`,
      }),
    })}

    ${events.length > 250 ? raw(`<p class="t-sub" style="margin-top:var(--s-3)">Showing the 250 most recent of ${events.length}. Narrow the range, or export the full set.</p>`) : ''}`;
}

function reasonLabel(code) {
  const found = UNLOCK_REASONS.find((r) => r.code === code);
  return found ? found.label : code;
}

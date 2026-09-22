/* Requests are the hand-off between the society admin and the guard team. */

import { store } from '../store.js';
import { html, raw, esc, icon } from '../lib/dom.js';
import { ago, until, dateTime } from '../lib/format.js';
import { pageHead, card, btn, pill, empty, TICKET_STATUS, SEVERITY } from '../ui/components.js';

export function renderTickets(_routeId, query = {}) {
  const now = Date.now();
  const all = store.ticketViews(now);
  const admin = store.isAdmin;
  const filter = query.q || (admin ? 'new' : 'mine');
  const mine = all.filter((ticket) => ticket.assigneeId === store.user.id);
  const filters = admin
    ? [
        ['new', `New (${all.filter((ticket) => ticket.status === 'open').length})`],
        ['active', `With guards (${all.filter((ticket) => ['assigned', 'in_progress', 'escalated'].includes(ticket.status)).length})`],
        ['resolved', `Resolved (${all.filter((ticket) => ticket.status === 'resolved').length})`],
        ['closed', `Closed (${all.filter((ticket) => ticket.status === 'closed').length})`],
        ['all', `All (${all.length})`],
      ]
    : [
        ['mine', `My tasks (${mine.filter((ticket) => !['resolved', 'closed'].includes(ticket.status)).length})`],
        ['resolved', `Resolved (${mine.filter((ticket) => ticket.status === 'resolved').length})`],
        ['all', `All assigned (${mine.length})`],
      ];

  let rows = admin ? all : mine;
  if (filter === 'new') rows = rows.filter((ticket) => ticket.status === 'open');
  else if (filter === 'active') rows = rows.filter((ticket) => ['assigned', 'in_progress', 'escalated'].includes(ticket.status));
  else if (filter === 'mine') rows = rows.filter((ticket) => !['resolved', 'closed'].includes(ticket.status));
  else if (filter !== 'all') rows = rows.filter((ticket) => ticket.status === filter);

  rows = rows.slice().sort((a, b) => {
    const rank = { open: 0, assigned: 1, in_progress: 2, escalated: 3, resolved: 4, closed: 5 };
    return rank[a.status] - rank[b.status] || new Date(b.raisedAt) - new Date(a.raisedAt);
  });

  return html`
    ${pageHead({
      title: admin ? 'Resident requests' : 'Requests assigned to you',
      sub: admin
        ? 'Review incoming resident reports, send physical work to a guard, then close the request with a clear record.'
        : 'Accept a task, inspect the pod or locker, then submit a note and photo evidence before marking it resolved.',
      actions: !admin && store.can('tickets.create') ? [btn({ label: 'Report issue', action: 'open-new-ticket', tone: 'secondary', iconName: 'alert' })] : [],
    })}

    <div class="seg" role="tablist" aria-label="Filter requests" style="margin-bottom:var(--s-4)">
      ${raw(filters.map(([key, label]) => `<button type="button" class="seg__btn" role="tab" aria-selected="${key === filter}"
        data-action="set-query" data-key="q" data-value="${esc(key)}">${esc(label)}</button>`).join(''))}
    </div>

    ${rows.length
      ? html`<div class="stack g-4">${raw(rows.map((ticket) => requestCard(ticket, now)).map((row) => row.str ?? row).join(''))}</div>`
      : empty({ iconName: 'checkCir', title: 'Nothing here', text: admin ? 'New resident reports will appear here when they need a routing decision.' : 'Tasks sent to you will appear here immediately.' })}`;
}

function requestCard(ticket, now) {
  const status = TICKET_STATUS[ticket.status] || TICKET_STATUS.open;
  const severity = SEVERITY[ticket.severity];
  const sla = until(ticket.slaDueAt, now);
  const tone = ticket.status === 'resolved' ? 'ready'
    : ticket.status === 'closed' ? 'neutral'
      : ticket.breached || ticket.status === 'escalated' ? 'critical'
        : ticket.status === 'open' || ticket.status === 'assigned' ? 'attention' : 'neutral';

  return card({
    className: `ticket ticket--${tone}`,
    body: html`
      <div class="row between wrap g-3" style="margin-bottom:var(--s-3)">
        <div class="ticket__meta">
          <span class="code">${ticket.id}</span>
          ${pill(status.label, status.tone)}
          ${severity ? pill(severity.label, severity.tone) : ''}
          <span class="t-label">${ticket.typeLabel}</span>
        </div>
        ${ticket.isOpen ? raw(`<span class="t-meta ${sla.overdue ? 'is-critical' : ''}" title="${esc(`Target: ${dateTime(ticket.slaDueAt)}`)}">${icon('clock', 12)} ${esc(sla.text)}</span>`) : raw(`<span class="t-meta">${ticket.status === 'closed' ? 'Closed' : 'Resolved'} ${esc(ago(ticket.closedAt || ticket.resolvedAt || ticket.raisedAt))}</span>`)}
      </div>

      <h2 class="t-section" style="margin-bottom:5px">${ticket.title}</h2>
      <p class="t-body">${ticket.description}</p>

      <div class="request-location">
        <span>${icon('box', 14)} ${ticket.pod ? esc(ticket.pod.name) : 'Pod not specified'}${ticket.compartmentId ? raw(` · Locker <span class="code">${esc(ticket.compartmentId)}</span>`) : ''}</span>
        <span>Reported by <b>${ticket.raisedByName}</b> ${ago(ticket.raisedAt, now)}</span>
      </div>

      ${ticket.resolution ? html`<div class="resolution-evidence">
        <span class="t-label">Guard resolution evidence</span>
        <p>${ticket.resolution.note || 'No written note added.'}</p>
        <span class="t-meta">Before: ${ticket.resolution.beforePhoto || 'not attached'} · After: ${ticket.resolution.afterPhoto || 'not attached'}</span>
      </div>` : ''}

      <div class="ticket__foot">
        <span>${ticket.assigneeName ? raw(`Sent to <b>${esc(ticket.assigneeName)}</b>`) : raw('<b style="color:var(--attention)">Waiting for admin routing</b>')}</span>
        ${btn({ label: store.isAdmin ? 'Review request' : 'Open task', action: 'open-ticket', data: { id: ticket.id } })}
      </div>`,
  });
}

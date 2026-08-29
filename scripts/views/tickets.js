/* ==========================================================================
   INCIDENTS & TICKETS
   ---------------------------------------------------------------------------
   • The SLA counts down from a real deadline and says "overdue" when it is.
     The audited build stored the sentence "8 hrs remaining", which never moved
     — defeating the one thing §4.4 says this surface is for.
   • Tickets have an owner, a note thread, and can be reopened. Previously the
     only transitions were resolve and escalate, with no assignee and no thread.
   • Resolving a hardware ticket puts the locker back into service, which was
     otherwise a permanent fault with no route out.
   ========================================================================== */

import { store } from '../store.js';
import { html, raw, esc, icon } from '../lib/dom.js';
import { ago, until, dateTime } from '../lib/format.js';
import { pageHead, card, btn, pill, empty, TICKET_STATUS, SEVERITY } from '../ui/components.js';

export function renderTickets(routeId, query) {
  const now = Date.now();
  const all = store.ticketViews(now);
  const filter = query.q || 'open';

  const counts = {
    open: all.filter((t) => t.isOpen).length,
    escalated: all.filter((t) => t.status === 'escalated').length,
    resolved: all.filter((t) => t.status === 'resolved').length,
    all: all.length,
  };

  let rows = all;
  if (filter === 'open') rows = all.filter((t) => t.isOpen);
  else if (filter === 'escalated') rows = all.filter((t) => t.status === 'escalated');
  else if (filter === 'resolved') rows = all.filter((t) => t.status === 'resolved');
  else if (filter === 'mine') rows = all.filter((t) => t.assigneeId === store.user.id);

  rows = rows.slice().sort((a, b) => {
    if (a.breached !== b.breached) return a.breached ? -1 : 1;
    return new Date(b.raisedAt) - new Date(a.raisedAt);
  });

  const breached = all.filter((t) => t.breached);

  return html`
    ${pageHead({
      title: 'Incidents & tickets',
      sub: 'Hardware faults, resident complaints and courier problems — in one place, with an owner and a response target.',
      actions: [
        btn({ label: 'Raise a ticket', action: 'open-new-ticket', tone: 'primary', iconName: 'plus' }),
        store.can('reports.export') ? btn({ label: 'Export', action: 'export-tickets', iconName: 'download' }) : '',
      ].filter(Boolean),
    })}

    ${breached.length ? raw(`
      <div class="banner banner--critical" role="alert">
        <div class="banner__body">${icon('clock', 16)}
          <div class="banner__text"><b>${breached.length} ticket${breached.length > 1 ? 's are' : ' is'} past the response target.</b>
          ${esc(breached.map((t) => t.id).join(', '))}</div>
        </div>
      </div>`) : ''}

    <div class="seg" role="tablist" aria-label="Filter tickets" style="margin-bottom:var(--s-4)">
      ${raw([
        ['open', `Open (${counts.open})`],
        ['mine', `Assigned to me (${all.filter((t) => t.assigneeId === store.user.id).length})`],
        ['escalated', `With Tuckit (${counts.escalated})`],
        ['resolved', `Resolved (${counts.resolved})`],
        ['all', `All (${counts.all})`],
      ].map(([key, label]) =>
        `<button type="button" class="seg__btn" role="tab" aria-selected="${key === filter}"
           data-action="set-query" data-key="q" data-value="${esc(key)}">${esc(label)}</button>`).join(''))}
    </div>

    ${rows.length
      ? html`<div class="stack g-4">${raw(rows.map((t) => ticketCard(t, now)).map((r) => r.str ?? r).join(''))}</div>`
      : empty({
          iconName: 'checkCir',
          title: filter === 'open' ? 'No open tickets' : 'Nothing here',
          text: filter === 'open'
            ? 'Everything raised so far has been dealt with. New hardware faults open a ticket automatically.'
            : 'Try a different filter.',
        })}`;
}

function ticketCard(t, now) {
  const status = TICKET_STATUS[t.status];
  const sev = SEVERITY[t.severity];
  const sla = until(t.slaDueAt, now);
  const tone = t.status === 'resolved' ? 'ready'
    : t.breached || t.status === 'escalated' ? 'critical'
    : t.severity === 'high' ? 'attention' : 'neutral';

  return card({
    className: `ticket ticket--${tone}`,
    body: html`
      <div class="row between wrap g-3" style="margin-bottom:var(--s-3)">
        <div class="ticket__meta">
          <span class="code">${t.id}</span>
          ${pill(status.label, status.tone)}
          ${t.severity === 'high' ? pill(sev.label, sev.tone, '!') : pill(sev.label, sev.tone)}
          <span class="t-label">${t.typeLabel}</span>
        </div>
        <div class="row g-3 wrap">
          ${t.isOpen
            ? raw(`<span class="t-meta ${sla.overdue ? 'is-critical' : ''}" style="${sla.overdue ? 'color:var(--critical);font-weight:600' : ''}"
                     title="${esc(`Target: ${dateTime(t.slaDueAt)}`)}">
                     ${icon('clock', 12)} ${esc(sla.text)} <span style="opacity:.7">(${esc(String(t.slaTargetHours))}h target)</span>
                   </span>`)
            : raw(`<span class="t-meta">Closed ${esc(ago(t.resolvedAt || t.raisedAt))}</span>`)}
          ${btn({ label: 'Open', action: 'open-ticket', data: { id: t.id } })}
        </div>
      </div>

      <h3 class="t-section" style="margin-bottom:5px">${t.title}</h3>
      <p class="t-body">${t.description}</p>

      <div class="ticket__foot">
        <span>
          Raised by <b>${t.raisedByName}</b> ${ago(t.raisedAt, now)}
          ${t.pod ? raw(` · <b>${esc(t.pod.name)}</b>`) : ''}
          ${t.compartmentId ? raw(` · <span class="code">${esc(t.compartmentId)}</span>`) : ''}
        </span>
        <span>
          ${t.assigneeName
            ? raw(`Owner: <b>${esc(t.assigneeName)}</b>`)
            : t.isOpen ? raw('<b style="color:var(--attention)">No owner yet</b>') : ''}
          ${t.notes.length ? raw(` · ${t.notes.length} note${t.notes.length > 1 ? 's' : ''}`) : ''}
        </span>
      </div>`,
  });
}

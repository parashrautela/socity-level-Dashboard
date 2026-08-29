/* ==========================================================================
   OVERVIEW — triage, not a summary of the other tabs
   ---------------------------------------------------------------------------
   Guards get a different overview entirely. §4.8 describes their job as "view
   status, manual unlock"; the audited build handed them a shrunk-down desktop
   console with the full resident directory in it.
   ========================================================================== */

import { store } from '../store.js';
import { html, raw, esc, icon } from '../lib/dom.js';
import { ago, duration, dateTime } from '../lib/format.js';
import {
  pageHead, banner, stat, card, empty, activityFeed, btn, pill, capacityBars,
} from '../ui/components.js';

export function renderOverview() {
  return store.isGuard ? guardConsole() : adminOverview();
}

/* ==========================================================================
   ADMIN
   ========================================================================== */

function adminOverview() {
  const now = Date.now();
  const m = store.metrics(now);
  const overdue = store.liveParcels(now).filter((p) => p.overdue);
  const degradedPods = store.data.pods
    .map((p) => ({ pod: p, status: store.podStatus(p, now) }))
    .filter((x) => x.status.key !== 'online');
  const faults = store.allCompartments(now).filter((c) => c.state === 'fault');
  const breached = store.ticketViews(now).filter((t) => t.breached);

  return html`
    ${pageHead({
      title: 'Today at Greenwood Palms',
      sub: `${m.podsTotal} pods, ${m.total} lockers, ${m.activeResidents} residents on the app.`,
      actions: [
        btn({ label: 'Open a locker', action: 'open-unlock', tone: 'primary', iconName: 'unlock' }),
        btn({ label: 'Report a problem', action: 'open-new-ticket', iconName: 'alert' }),
      ],
    })}

    ${raw(attentionBanner({ degradedPods, faults, overdue, breached, pending: m.pendingApprovals }).str ?? '')}

    <div class="grid grid--stats">
      ${stat({
        label: 'Lockers',
        value: m.available,
        unit: `of ${m.total} free`,
        tone: m.available === 0 ? 'critical' : null,
        bars: [
          { tone: 'ready', count: m.available },
          { tone: 'neutral', count: m.occupied - m.overdue },
          { tone: 'attention', count: m.overdue },
          { tone: 'open', count: m.ajar },
          { tone: 'critical', count: m.fault },
        ],
        foot: raw(`<b>${m.holding}</b> holding a parcel`
          + `<span class="stat__sep">·</span>`
          + (m.overdue ? `<span class="is-attention">${m.overdue} overdue</span><span class="stat__sep">·</span>` : '')
          + (m.fault ? `<span class="is-critical">${m.fault} out of service</span>` : 'all working')),
      })}

      ${stat({
        label: 'Pods reporting',
        value: `${m.podsOnline}/${m.podsTotal}`,
        tone: m.podsDegraded ? 'critical' : null,
        foot: raw(m.podsDegraded
          ? `<span class="is-critical">${m.podsDegraded} pod${m.podsDegraded > 1 ? 's' : ''} not reporting</span>`
          : 'All pods checked in within the last 5 minutes'),
      })}

      ${stat({
        label: 'Today',
        value: m.todayDrops,
        unit: 'dropped',
        foot: raw(`<b>${m.todayPickups}</b> collected today`),
      })}

      ${stat({
        label: 'Needs a decision',
        value: m.pendingApprovals + m.openTickets,
        tone: breached.length ? 'critical' : null,
        foot: raw(`<b>${m.pendingApprovals}</b> to verify<span class="stat__sep">·</span>`
          + `<b>${m.openTickets}</b> open ticket${m.openTickets === 1 ? '' : 's'}`
          + (breached.length ? `<span class="stat__sep">·</span><span class="is-critical">${breached.length} past target</span>` : '')),
      })}
    </div>

    <div class="grid grid--split section-gap">
      ${card({
        title: 'Parcels past the collection window',
        sub: `Uncollected for more than ${store.data.society.policy.overdueHours} hours. Every one of these is a locker someone else can’t use.`,
        action: overdue.length ? btn({ label: 'See all parcels', action: 'goto', data: { view: 'parcels' } }) : null,
        body: overdue.length
          ? overdueList(overdue)
          : empty({
              iconName: 'checkCir',
              title: 'Nothing overdue',
              text: `Every parcel in a pod has been there less than ${store.data.society.policy.overdueHours} hours.`,
              inline: true,
            }),
      })}

      ${card({
        title: 'Locker space by size',
        sub: 'Small lockers usually run out first. This is what a courier will find when they arrive.',
        action: btn({ label: 'Pod detail', action: 'goto', data: { view: 'pods' } }),
        body: capacityBars(store.capacityBySize(now)),
      })}
    </div>

    <div class="section-gap">
      ${card({
        title: 'Recent activity',
        sub: 'Drop-offs, collections, staff actions and hardware events, newest first.',
        action: btn({ label: 'Full log', action: 'goto', data: { view: 'activity' } }),
        body: activityFeed(store.activity({ limit: 8 }, now)),
      })}
    </div>`;
}

/* One banner, ordered by how much it costs to ignore. The old build hardcoded
   "(Pod A-10)" and a literal pod count of 3 into its alert text. */
function attentionBanner({ degradedPods, faults, overdue, breached, pending }) {
  if (degradedPods.length) {
    const p = degradedPods[0];
    return banner({
      tone: 'critical', iconName: 'wifiOff',
      title: `${p.pod.name} stopped reporting ${ago(p.pod.lastPingAt)}.`,
      text: `Deliveries to it may be failing without anyone being told.${degradedPods.length > 1 ? ` ${degradedPods.length - 1} other pod also affected.` : ''}`,
      actions: [btn({ label: 'Check the pod', action: 'goto', tone: 'secondary', data: { view: 'pods', id: p.pod.id } })],
    });
  }
  if (breached.length) {
    return banner({
      tone: 'critical', iconName: 'clock',
      title: `${breached.length} ticket${breached.length > 1 ? 's are' : ' is'} past the response target.`,
      text: 'These are the ones residents chase in the WhatsApp group.',
      actions: [btn({ label: 'Open tickets', action: 'goto', tone: 'secondary', data: { view: 'tickets', q: 'open' } })],
    });
  }
  if (faults.length) {
    return banner({
      tone: 'attention', iconName: 'alert',
      title: `${faults.length} locker${faults.length > 1 ? 's are' : ' is'} out of service.`,
      text: `${faults.map((f) => `${f.id} in ${f.pod.name}`).join(', ')}.`,
      actions: [btn({ label: 'Inspect', action: 'goto', tone: 'secondary', data: { view: 'pods', id: faults[0].pod.id, locker: faults[0].id } })],
    });
  }
  if (overdue.length) {
    return banner({
      tone: 'attention', iconName: 'clock',
      title: `${overdue.length} parcel${overdue.length > 1 ? 's have' : ' has'} been sitting for more than ${store.data.society.policy.overdueHours} hours.`,
      text: 'Chasing these frees up lockers for the evening delivery run.',
      actions: [btn({ label: 'Review them', action: 'goto', tone: 'secondary', data: { view: 'parcels' } })],
    });
  }
  if (pending) {
    return banner({
      tone: 'info', iconName: 'users',
      title: `${pending} resident${pending > 1 ? 's are' : ' is'} waiting to be verified.`,
      text: 'They can’t receive parcels until you approve them.',
      actions: [btn({ label: 'Review requests', action: 'goto', tone: 'secondary', data: { view: 'residents', q: 'pending' } })],
    });
  }
  return banner({
    tone: 'ready', iconName: 'checkCir',
    title: 'Nothing needs you right now.',
    text: 'All pods are reporting, no lockers are out of service, and nothing is overdue.',
  });
}

function overdueList(parcels) {
  return html`<div class="list-rows">${raw(parcels.map((p) => html`
    <div class="list-row">
      <div class="list-row__main">
        <span class="list-row__badge list-row__badge--attention">${p.compartmentId}</span>
        <div class="stack g-1" style="min-width:0">
          <span class="t-item">${p.residentName} <span class="code">${p.flat}</span></span>
          <span class="t-meta">
            ${p.courier} · ${duration(p.ageHours)} in the pod ·
            ${p.remindersSent
              ? raw(`${p.remindersSent} reminder${p.remindersSent > 1 ? 's' : ''} sent, last ${esc(ago(p.lastReminderAt))}`)
              : 'no reminders sent yet'}
          </span>
        </div>
      </div>
      <div class="row g-2">
        ${p.onHold ? pill('On hold', 'neutral', '⏸') : ''}
        ${btn({ label: 'Remind', action: 'remind', iconName: 'bell', data: { parcel: p.id } })}
        ${btn({ label: 'Open locker', action: 'open-unlock', data: { pod: p.podId, comp: p.compartmentId } })}
      </div>
    </div>`).map((r) => r.str ?? r).join(''))}</div>`;
}

/* ==========================================================================
   GUARD CONSOLE
   ---------------------------------------------------------------------------
   Phone-first. A guard is standing at a gate, at night, one-handed, with a
   resident waiting. They need pod status, the locker in front of them, and a
   way to open it. Not a 9-column table and not 284 phone numbers.
   ========================================================================== */

function guardConsole() {
  const now = Date.now();
  const m = store.metrics(now);
  const pods = store.data.pods.map((p) => ({ pod: p, status: store.podStatus(p, now) }));
  const overdue = store.liveParcels(now).filter((p) => p.overdue);
  const faults = store.allCompartments(now).filter((c) => c.state === 'fault');
  const ajar = store.allCompartments(now).filter((c) => c.state === 'ajar');

  return html`
    ${pageHead({
      title: `Gate console`,
      sub: `Signed in as ${store.user.name}. Everything you do here is recorded against your name.`,
    })}

    <div class="stack g-3" style="margin-bottom:var(--s-6)">
      ${btn({ label: 'Open a locker for a resident', action: 'open-unlock', tone: 'primary', size: 'lg', iconName: 'unlock' })}
      <div class="btn-group">
        ${btn({ label: 'Find a parcel', action: 'open-search', size: 'lg', iconName: 'search' })}
        ${btn({ label: 'Report a problem', action: 'open-new-ticket', size: 'lg', iconName: 'alert' })}
      </div>
    </div>

    ${ajar.length ? raw(banner({
      tone: 'open', iconName: 'alert',
      title: `${ajar.length} locker door${ajar.length > 1 ? 's are' : ' is'} open.`,
      text: `${ajar.map((c) => `${c.id} in ${c.pod.name}`).join(', ')}. Worth walking past.`,
    }).str ?? '') : ''}

    <div class="grid grid--stats" style="margin-bottom:var(--s-6)">
      ${stat({ label: 'Free lockers', value: m.available, unit: `of ${m.total}` })}
      ${stat({
        label: 'Pods reporting', value: `${m.podsOnline}/${m.podsTotal}`,
        tone: m.podsDegraded ? 'critical' : null,
        foot: m.podsDegraded ? raw('<span class="is-critical">Check the offline pod</span>') : 'All fine',
      })}
      ${stat({ label: 'Out of service', value: m.fault, tone: m.fault ? 'critical' : null })}
      ${stat({ label: 'Overdue parcels', value: overdue.length, tone: overdue.length ? 'attention' : null })}
    </div>

    ${card({
      title: 'Pods',
      sub: 'Tap a pod to see its lockers.',
      body: html`<div class="list-rows">${raw(pods.map(({ pod, status }) => html`
        <div class="list-row">
          <div class="list-row__main">
            <span class="list-row__badge ${raw(status.key === 'online' ? '' : 'list-row__badge--critical')}">${raw(icon('box', 16))}</span>
            <div class="stack g-1">
              <span class="t-item">${pod.name}</span>
              <span class="t-meta">${pod.location}</span>
            </div>
          </div>
          <div class="row g-2">
            ${pill(status.label, status.tone, status.key === 'online' ? '●' : '!')}
            ${btn({ label: 'Lockers', action: 'goto', data: { view: 'pods', id: pod.id } })}
          </div>
        </div>`).map((r) => r.str ?? r).join(''))}</div>`,
    })}

    ${faults.length ? html`<div class="section-gap">${card({
      title: 'Lockers out of service',
      sub: 'Don’t direct couriers or residents to these.',
      body: html`<div class="list-rows">${raw(faults.map((c) => html`
        <div class="list-row">
          <div class="list-row__main">
            <span class="list-row__badge list-row__badge--critical">${c.id}</span>
            <div class="stack g-1">
              <span class="t-item">${c.pod.name}</span>
              <span class="t-meta">${c.fault ? c.fault.detail : 'Reported faulty'} · reported ${ago(c.fault?.detectedAt)}</span>
            </div>
          </div>
          ${btn({ label: 'Details', action: 'inspect', data: { pod: c.pod.id, comp: c.id } })}
        </div>`).map((r) => r.str ?? r).join(''))}</div>`,
    })}</div>` : ''}

    <div class="section-gap">
      ${card({
        title: 'What happened recently',
        sub: 'Across all pods.',
        body: activityFeed(store.activity({ limit: 6 }, now)),
      })}
    </div>`;
}

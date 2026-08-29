/* ==========================================================================
   SOCIETY SETTINGS
   ---------------------------------------------------------------------------
   • Pod policy is configurable. The 48-hour rule was asserted in six places
     and hardcoded in all of them.
   • Staff can be revoked. §4.6 names deprovisioning explicitly and the audited
     build had no version of it, so a departed guard kept access until someone
     called Tuckit. Accounts are revoked, never deleted, so their audit history
     survives.
   • New staff are "invited", not "active" — the old button said "Create Staff
     Login" and created no login, set no credential and sent no invite.
   • Billing says the model is still being agreed, because Part 6 Q3 is open.
     The audited build shipped a settled contract value, invoice history and an
     SLA tier for a commercial arrangement nobody had signed off.
   • There is a monthly report. §4.7 spec'd it; it did not exist in any form.
   ========================================================================== */

import { store } from '../store.js';
import { html, raw, esc, icon } from '../lib/dom.js';
import { ago, dayLong, dateTime } from '../lib/format.js';
import { pageHead, card, table, btn, pill, kv, empty } from '../ui/components.js';

export function renderSettings(_id, query) {
  if (!store.can('settings.view')) {
    return html`
      ${pageHead({ title: 'Society settings' })}
      ${empty({
        iconName: 'shield',
        title: 'Not part of your access',
        text: 'Society settings cover resident policy, staff accounts and the Tuckit agreement. They’re limited to society admins.',
        action: btn({ label: 'Go to pods', action: 'goto', tone: 'primary', data: { view: 'pods' } }),
      })}`;
  }

  const soc = store.data.society;
  const tab = query.tab || 'society';

  return html`
    ${pageHead({
      title: 'Society settings',
      sub: 'Deployment details, the rules the pods follow, and who can sign in.',
    })}

    <div class="seg" role="tablist" aria-label="Settings sections" style="margin-bottom:var(--s-5)">
      ${raw([['society', 'Society & policy'], ['staff', 'Staff access'], ['reports', 'Reports'], ['agreement', 'Tuckit agreement']]
        .map(([key, label]) => `<button type="button" class="seg__btn" role="tab" aria-selected="${key === tab}"
          data-action="set-query" data-key="tab" data-value="${esc(key)}">${esc(label)}</button>`).join(''))}
    </div>

    ${raw((tab === 'staff' ? staffSection()
         : tab === 'reports' ? reportsSection()
         : tab === 'agreement' ? agreementSection(soc)
         : societySection(soc)).str ?? '')}`;
}

/* ==========================================================================
   SOCIETY & POLICY
   ========================================================================== */

function societySection(soc) {
  const p = soc.policy;
  return html`
    <div class="grid grid--split">
      ${card({
        title: 'The society',
        sub: 'Used on delivery labels, resident notices and support tickets.',
        action: btn({ label: 'Edit', action: 'open-edit-society', iconName: 'edit' }),
        body: html`
          ${kv([
            { label: 'Name', value: soc.name, note: soc.address },
            { label: 'Towers', value: `${soc.towers.length} towers`, note: soc.towers.map((t) => `${t.name} (${t.alias})`).join(', ') },
            { label: 'Flats', value: `${soc.totalFlats} flats`, note: `${store.metrics().activeResidents} residents on the app` },
            { label: 'Main contact', value: soc.contactPerson, note: `${soc.contactRole} · ${soc.contactPhone}` },
          ])}
          <hr class="divider">
          <p class="t-sub">With Tuckit since ${dayLong(soc.onboardedAt)}.</p>`,
      })}

      ${card({
        title: 'Pod rules',
        sub: 'These drive the reminders residents get and what counts as overdue. Changing them changes what the dashboard flags.',
        action: btn({ label: 'Edit', action: 'open-edit-policy', iconName: 'edit' }),
        body: html`
          ${kv([
            { label: 'First reminder after', value: `${p.reminderAfterHours} hours` },
            { label: 'Counts as overdue after', value: `${p.overdueHours} hours` },
            { label: 'Escalate to the society after', value: `${p.escalateAfterHours} hours` },
            { label: 'No reminders between', value: `${p.quietHoursStart} and ${p.quietHoursEnd}` },
          ])}
          <hr class="divider">
          <p class="t-sub">
            Right now ${store.metrics().overdue} parcel(s) are past ${p.overdueHours} hours.
            Raising the threshold would flag fewer; lowering it would chase residents sooner.
          </p>`,
      })}
    </div>`;
}

/* ==========================================================================
   STAFF
   ========================================================================== */

function staffSection() {
  const users = store.data.users;
  const active = users.filter((u) => u.status !== 'revoked');
  const revoked = users.filter((u) => u.status === 'revoked');

  return html`
    ${card({
      className: 'card--flush',
      body: html`
        <div class="panel__bar">
          <div class="stack g-1">
            <span class="t-card">Who can sign in</span>
            <span class="t-sub">${active.length} active, ${revoked.length} revoked.</span>
          </div>
          ${btn({ label: 'Invite someone', action: 'open-add-staff', tone: 'primary', iconName: 'plus' })}
        </div>
        ${table({
          columns: [{ label: 'Person' }, { label: 'Access level' }, { label: 'Contact' }, { label: 'Last signed in' }, { label: '', align: 'end' }],
          rows: users,
          emptyState: { iconName: 'users', title: 'No staff accounts', text: 'Invite the people who run the pods day to day.', inline: true },
          renderRow: (u) => html`
            <tr>
              <td>
                <div class="cell-strong">${u.name}</div>
                <div class="t-meta">${u.title}</div>
              </td>
              <td>
                ${u.role === 'admin'
                  ? pill('Society admin', 'neutral')
                  : pill('Security', 'neutral')}
                ${u.status === 'invited' ? raw(` ${(pill('Invite not accepted', 'attention', '!').str ?? '')}`) : ''}
                ${u.status === 'revoked' ? raw(` ${(pill('Revoked', 'critical', '×').str ?? '')}`) : ''}
                <div class="t-meta" style="margin-top:3px">${capabilities(u.role)}</div>
              </td>
              <td class="t-sub">${u.phone}<div class="t-meta">${u.email}</div></td>
              <td class="cell-num">
                ${u.status === 'revoked'
                  ? raw(`<span class="t-meta">Revoked ${esc(ago(u.revokedAt))}</span>`)
                  : u.lastActiveAt ? ago(u.lastActiveAt) : raw('<span class="t-meta">never</span>')}
              </td>
              <td class="cell-end">
                ${u.status === 'revoked'
                  ? btn({ label: 'Restore', action: 'restore-staff', data: { id: u.id } })
                  : raw(`<div class="btn-group" style="justify-content:flex-end">
                      ${btn({ label: 'Edit', action: 'open-edit-staff', iconName: 'edit', data: { id: u.id } }).str}
                      ${u.id === store.user.id
                        ? '<span class="t-meta">That’s you</span>'
                        : btn({ label: 'Revoke', action: 'open-revoke-staff', tone: 'danger-quiet', data: { id: u.id } }).str}
                    </div>`)}
              </td>
            </tr>`,
        })}`,
    })}

    <div class="section-gap">
      ${card({
        title: 'What each level can do',
        body: html`
          ${table({
            columns: [{ label: 'Can' }, { label: 'Society admin' }, { label: 'Security' }],
            rows: [
              ['See pod and locker status', true, true],
              ['Open a locker remotely (recorded with a reason)', true, true],
              ['Report a fault or raise a ticket', true, true],
              ['Send a resident a collection reminder', true, true],
              ['See who a parcel in a locker belongs to', true, true],
              ['See the full resident directory and phone numbers', true, false],
              ['Approve, edit or deactivate residents', true, false],
              ['Send announcements to the society', true, false],
              ['Resolve and escalate tickets', true, false],
              ['Change society settings and staff access', true, false],
              ['Export reports', true, false],
            ],
            emptyState: { title: '', text: '' },
            renderRow: ([label, a, g]) => html`
              <tr>
                <td>${label}</td>
                <td>${a ? raw(`<span style="color:var(--ready)">${icon('check', 15)}</span>`) : raw('<span class="t-meta">—</span>')}</td>
                <td>${g ? raw(`<span style="color:var(--ready)">${icon('check', 15)}</span>`) : raw('<span class="t-meta">—</span>')}</td>
              </tr>`,
          })}`,
      })}
    </div>`;
}

function capabilities(role) {
  return role === 'admin'
    ? 'Everything, including residents, settings and reports'
    : 'Pods, lockers, reminders and tickets';
}

/* ==========================================================================
   REPORTS — §4.7. Did not exist at all in the audited build.
   ========================================================================== */

function reportsSection() {
  const now = Date.now();
  const m = store.metrics(now);
  const month = new Date(now).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });

  return html`
    ${card({
      title: `Monthly summary — ${month}`,
      sub: 'Built for RWA committee meetings: what the pods did, what went wrong, and what needed a person.',
      action: btn({ label: 'Download PDF', action: 'print-report', tone: 'primary', iconName: 'file' }),
      body: html`
        ${kv([
          { label: 'Deliveries handled', value: String(store.data.parcels.length) },
          { label: 'Collected by residents', value: String(store.data.parcels.filter((p) => p.collectedBy === 'resident').length) },
          { label: 'Opened by staff', value: String(store.data.parcels.filter((p) => p.forceOpen).length) },
          { label: 'Currently overdue', value: String(m.overdue) },
          { label: 'Lockers out of service', value: String(m.fault) },
          { label: 'Tickets raised', value: String(store.data.tickets.length) },
        ])}
        <hr class="divider">
        <p class="t-sub">
          The PDF prints the summary above plus the current locker state and the month’s activity log.
          Use the CSV exports below if the committee wants the underlying rows.
        </p>`,
    })}

    <div class="section-gap">
      ${card({
        title: 'Raw exports',
        sub: 'CSV, opens in Excel or Google Sheets. Each export contains exactly what the matching screen is showing.',
        body: html`
          <div class="list-rows">
            ${raw([
              ['export-activity', 'Activity log', 'Every drop-off, collection, unlock and staff action, with who and why.'],
              ['export-parcels', 'Parcels in pods', 'What’s sitting in a locker right now, and for how long.'],
              ['export-residents', 'Resident directory', 'Names, flats, contact details and account status.'],
              ['export-tickets', 'Tickets', 'All incidents with their response targets and outcomes.'],
              ['export-lockers', 'Locker states', 'Every locker across every pod, with its current state.'],
            ].map(([action, title, sub]) => `
              <div class="list-row">
                <div class="list-row__main">
                  <span class="list-row__badge">${icon('file', 15)}</span>
                  <div class="stack g-1">
                    <span class="t-item">${esc(title)}</span>
                    <span class="t-meta">${esc(sub)}</span>
                  </div>
                </div>
                <button type="button" class="btn btn--secondary btn--sm" data-action="${esc(action)}">
                  ${icon('download', 13)}<span>Download</span>
                </button>
              </div>`).join(''))}
          </div>`,
      })}
    </div>`;
}

/* ==========================================================================
   AGREEMENT
   ========================================================================== */

function agreementSection(soc) {
  return html`
    ${card({
      title: 'Tuckit agreement',
      sub: 'What this society has with Tuckit.',
      body: html`
        <div class="banner banner--attention" style="margin-bottom:var(--s-4)">
          <div class="banner__body">
            ${raw(icon('info', 16))}
            <div class="banner__text">
              <b>The billing arrangement isn’t settled yet.</b>
              ${soc.billing.note} Nothing shown here is a commitment — talk to
              <a href="mailto:${raw(esc(soc.billing.contactForBilling))}">${soc.billing.contactForBilling}</a> before quoting figures to your committee.
            </div>
          </div>
        </div>

        ${kv([
          { label: 'Deployment', value: soc.billing.plan, note: `${store.data.pods.length} pods, ${store.metrics().total} lockers` },
          { label: 'Billing status', value: 'Being agreed', note: 'No invoices have been issued through this dashboard' },
          { label: 'Support', value: 'Tuckit ops', note: 'Escalate from any ticket to reach the field engineering team' },
        ])}

        <hr class="divider">

        <h3 class="t-card" style="margin-bottom:var(--s-2)">What Tuckit handles</h3>
        <ul class="stack g-2" style="list-style:none;font-size:var(--text-base)">
          ${raw([
            'Repairs to pod hardware, including lock mechanisms and doors',
            'Firmware updates and scheduled preventive servicing',
            'The 4G connection each pod uses to report in',
          ].map((t) => `<li class="row g-2" style="align-items:flex-start">
            <span style="color:var(--ready);flex:none">${icon('check', 15)}</span><span>${esc(t)}</span></li>`).join(''))}
        </ul>

        <h3 class="t-card" style="margin:var(--s-4) 0 var(--s-2)">What the society handles</h3>
        <ul class="stack g-2" style="list-style:none;font-size:var(--text-base)">
          ${raw([
            'Verifying that a person applying for pod access actually lives here',
            'Deciding when to open a locker manually, and recording why',
            'Chasing residents whose parcels are blocking lockers',
          ].map((t) => `<li class="row g-2" style="align-items:flex-start">
            <span style="color:var(--ready);flex:none">${icon('check', 15)}</span><span>${esc(t)}</span></li>`).join(''))}
        </ul>`,
    })}

    <div class="section-gap">
      ${card({
        title: 'Reset the demo',
        sub: 'Puts every pod, parcel, resident and ticket back to the starting sample data. Nothing here is real.',
        body: btn({ label: 'Reset all demo data', action: 'reset-demo', tone: 'danger-quiet' }),
      })}
    </div>`;
}

/* ==========================================================================
   RESIDENTS & ACCESS
   ---------------------------------------------------------------------------
   • Admin only. Guards never had a reason to hold 284 phone numbers.
   • Rejections are kept and reversible. They used to be spliced out of the
     array and lost, with no record and no way to undo a mistake.
   • Editing a flat mapping exists — §4.2 spec'd it for exactly the typo case,
     and the audited build's only path was deactivate + re-add.
   • Accounts created outside the verification queue are labelled as such,
     rather than being indistinguishable from verified ones.
   • Search filters without re-rendering the page, so the caret stays put.
   ========================================================================== */

import { store } from '../store.js';
import { html, raw, esc, icon } from '../lib/dom.js';
import { ago, dayLong, dateTime, maskPhone } from '../lib/format.js';
import { REJECT_REASONS } from '../data/seed.js';
import { pageHead, panel, card, table, btn, pill, empty } from '../ui/components.js';

export function renderResidents(_id, query) {
  if (!store.can('residents.directory')) {
    return html`
      ${pageHead({ title: 'Residents & access' })}
      ${empty({
        iconName: 'shield',
        title: 'Not part of your access',
        text: 'The resident directory holds names, flats and phone numbers for the whole society, so it’s limited to society admins. You can still see who a parcel belongs to on the pod screen.',
        action: btn({ label: 'Go to pods', action: 'goto', tone: 'primary', data: { view: 'pods' } }),
      })}`;
  }

  const now = Date.now();
  const tab = query.tab || 'active';
  const q = (query.q || '').trim().toLowerCase();
  const tower = query.tower || 'all';
  const pending = store.data.pendingApprovals;
  const rejected = store.data.rejectedApprovals;
  const all = store.residentViews(now);

  let rows = all.filter((r) => (tab === 'inactive' ? r.status === 'inactive' : r.status === 'active'));
  if (tower !== 'all') rows = rows.filter((r) => r.towerId === tower);
  if (q) rows = rows.filter((r) => `${r.name} ${r.flat} ${r.phone} ${r.email}`.toLowerCase().includes(q));

  return html`
    ${pageHead({
      title: 'Residents & access',
      sub: `${all.filter((r) => r.status === 'active').length} active accounts across ${store.data.society.totalFlats} flats.`,
      actions: [
        btn({ label: 'Import a list', action: 'open-import', iconName: 'upload' }),
        btn({ label: 'Add a resident', action: 'open-add-resident', tone: 'primary', iconName: 'plus' }),
        store.can('reports.export') ? btn({ label: 'Export', action: 'export-residents', iconName: 'download' }) : '',
      ].filter(Boolean),
    })}

    ${pending.length ? raw(approvalQueue(pending, now).str ?? '') : ''}

    ${rejected.length ? raw(rejectedList(rejected, query).str ?? '') : ''}

    ${panel({
      barLeft: raw(`
        <div class="seg">
          ${[['active', `Active (${all.filter((r) => r.status === 'active').length})`],
             ['inactive', `Deactivated (${all.filter((r) => r.status === 'inactive').length})`]]
            .map(([key, label]) => `<button type="button" class="seg__btn ${key === tab ? 'is-active' : ''}"
              data-action="set-query" data-key="tab" data-value="${esc(key)}">${esc(label)}</button>`).join('')}
        </div>
        <div class="search" style="min-width:min(280px, 55vw)">
          <span class="search__icon">${icon('search', 14)}</span>
          <input type="search" class="input" placeholder="Name, flat, phone or email"
                 value="${esc(query.q || '')}" data-live-search="q" aria-label="Search residents">
        </div>`),
      barRight: raw(`
        <label class="sr-only" for="towerFilter">Filter by tower</label>
        <select class="select" id="towerFilter" style="width:auto" data-action="set-select" data-key="tower">
          <option value="all"${tower === 'all' ? ' selected' : ''}>All towers</option>
          ${store.data.society.towers.map((t) =>
            `<option value="${esc(t.id)}"${tower === t.id ? ' selected' : ''}>${esc(t.name)} (${esc(t.alias)})</option>`).join('')}
        </select>
        <span class="t-meta">${rows.length} shown</span>`),
      body: table({
        columns: [
          { label: 'Resident' }, { label: 'Flat' }, { label: 'Phone' },
          { label: 'With Tuckit since' }, { label: 'Deliveries' },
          { label: 'In a locker now' }, { label: '', align: 'end' },
        ],
        rows,
        emptyState: q || tower !== 'all'
          ? { iconName: 'search', title: 'Nobody matches', text: 'Try a different name or flat number, or clear the tower filter.', inline: true }
          : tab === 'inactive'
            ? { iconName: 'users', title: 'No deactivated accounts', text: 'Residents who move out appear here, with the reason and who recorded it.', inline: true }
            : { iconName: 'users', title: 'No residents yet', text: 'Import your society’s resident list, or approve the requests as they arrive.', inline: true },
        renderRow: (r) => html`
          <tr>
            <td>
              <div class="cell-strong">${r.name}</div>
              <div class="t-meta">
                ${r.email || 'no email'}
                ${r.verification === 'added_by_admin' || r.verification === 'bulk_import'
                  ? raw(` · ${(pill('Not verified', 'attention', '!').str ?? pill('Not verified', 'attention', '!'))}`)
                  : ''}
              </div>
            </td>
            <td><span class="code">${r.flat}</span><div class="t-meta">${r.tower}</div></td>
            <td class="cell-num">${r.phone}</td>
            <td class="cell-num" title="${raw(esc(dateTime(r.joinedAt)))}">${dayLong(r.joinedAt)}</td>
            <td class="cell-num">${r.totalDeliveries}</td>
            <td>
              ${r.activeParcels
                ? pill(`${r.activeParcels} in a locker`, r.overdueParcels ? 'attention' : 'neutral', r.overdueParcels ? '!' : '●')
                : raw('<span class="t-meta">none</span>')}
            </td>
            <td class="cell-end">
              ${r.status === 'active'
                ? raw(`<div class="btn-group" style="justify-content:flex-end">
                    ${btn({ label: 'Edit', action: 'open-edit-resident', iconName: 'edit', data: { id: r.id } }).str}
                    ${btn({ label: 'Deactivate', action: 'open-deactivate', tone: 'danger-quiet', data: { id: r.id } }).str}
                  </div>`)
                : raw(`<div class="stack g-1" style="align-items:flex-end">
                    <span class="t-meta">${esc(reasonLabel(r.deactivatedReason))} · ${esc(ago(r.deactivatedAt))}</span>
                    ${btn({ label: 'Reactivate', action: 'reactivate', data: { id: r.id } }).str}
                  </div>`)}
            </td>
          </tr>`,
      }),
    })}`;
}

function reasonLabel(code) {
  const map = { MOVED_OUT: 'Moved out', TENANCY_ENDED: 'Tenancy ended', REQUESTED: 'Asked to be removed', DUPLICATE: 'Duplicate', OTHER: 'Other' };
  return map[code] || code || 'No reason recorded';
}

/* --- Verification queue ---------------------------------------------------
   §4.2 calls this the core trust mechanism of the society model, so it sits
   above the directory rather than inside a tab. */

function approvalQueue(pending, now) {
  return card({
    className: 'section-gap',
    title: `${pending.length} ${pending.length === 1 ? 'person is' : 'people are'} waiting to be verified`,
    sub: 'Check the proof against your own records before approving. Once approved, they can receive parcels at any pod.',
    body: html`<div class="list-rows">${raw(pending.map((req) => html`
      <div class="list-row">
        <div class="list-row__main">
          <span class="avatar">${req.name.charAt(0)}</span>
          <div class="stack g-1" style="min-width:0">
            <span class="t-item">${req.name} <span class="code">${req.flat}</span></span>
            <span class="t-meta">${req.phone} · ${req.email}</span>
            <span class="t-meta">Proof: <b>${req.proof}</b> — ${req.note}</span>
            <span class="t-meta">Requested ${ago(req.requestedAt, now)}</span>
          </div>
        </div>
        <div class="btn-group">
          ${btn({ label: 'Reject', action: 'open-reject', tone: 'danger-quiet', data: { id: req.id } })}
          ${btn({ label: 'Approve', action: 'approve', tone: 'primary', iconName: 'check', data: { id: req.id } })}
        </div>
      </div>`).map((r) => r.str ?? r).join(''))}</div>`,
  });
}

function rejectedList(rejected, query) {
  const open = query.rejected === '1';
  return html`
    <details class="card section-gap" ${raw(open ? 'open' : '')} style="padding:var(--s-4) var(--s-5)">
      <summary style="cursor:pointer" class="t-card">
        Rejected requests (${rejected.length})
        <span class="t-sub" style="font-weight:400"> — kept so a mistake can be undone</span>
      </summary>
      <div class="list-rows" style="margin-top:var(--s-4)">
        ${raw(rejected.map((r) => html`
          <div class="list-row">
            <div class="list-row__main">
              <div class="stack g-1">
                <span class="t-item">${r.name} <span class="code">${r.flat}</span></span>
                <span class="t-meta">
                  ${(REJECT_REASONS.find((x) => x.code === r.reasonCode) || {}).label || r.reasonCode}
                  ${r.note ? raw(` — ${esc(r.note)}`) : ''}
                </span>
                <span class="t-meta">Rejected by ${store.userName(r.rejectedById)} · ${ago(r.rejectedAt)}</span>
              </div>
            </div>
            ${btn({ label: 'Move back to pending', action: 'restore-request', iconName: 'undo', data: { id: r.id } })}
          </div>`).map((x) => x.str ?? x).join(''))}
      </div>
    </details>`;
}

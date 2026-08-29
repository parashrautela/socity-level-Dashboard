/* ==========================================================================
   TUCKIT SOCIETY DASHBOARD — APP SHELL
   ---------------------------------------------------------------------------
   Routing, chrome, delegated events, toasts, exports.

   Notable fixes carried here:
   · Navigation is a real tablist of buttons with keyboard support. The old nav
     used <a onclick> with no href, which is not focusable — the entire primary
     navigation was unreachable by keyboard.
   · State lives in the URL, so refresh, back and shared links work.
   · Search filters without stealing the caret. The old handler re-rendered the
     page on every keyup and forced the cursor to the end of the input.
   · Relative times and pod staleness refresh on a timer, so a dashboard left
     open doesn't quietly go stale while claiming to be live.
   ========================================================================== */

import { store } from './store.js';
import { route } from './lib/router.js';
import { $, $$, html, raw, esc, icon, delegate, render } from './lib/dom.js';
import { ago, dateTime, dayLong, duration, toCSV, downloadCSV, dayKey } from './lib/format.js';
import { UNLOCK_REASONS } from './data/seed.js';

import { renderOverview } from './views/overview.js';
import { renderPods } from './views/pods.js';
import { renderParcels } from './views/parcels.js';
import { renderResidents } from './views/residents.js';
import { renderTickets } from './views/tickets.js';
import { renderAnnouncements } from './views/announcements.js';
import { renderActivity } from './views/activity.js';
import { renderSettings } from './views/settings.js';

import * as flows from './ui/flows.js';
import { closeModal, closeDrawer, confirmAction } from './ui/modal.js';

/* Nav is permission-filtered. A guard has no reason to see a tab they can't
   open — the audited build showed every tab to everyone and then explained
   the restriction in a banner. */
const TABS = [
  { id: 'overview',      label: 'Overview',   icon: 'grid',      perm: null },
  { id: 'pods',          label: 'Pods',       icon: 'server',    perm: 'pods.view' },
  { id: 'parcels',       label: 'Parcels',    icon: 'box',       perm: 'parcels.view' },
  { id: 'residents',     label: 'Residents',  icon: 'users',     perm: 'residents.directory' },
  { id: 'tickets',       label: 'Tickets',    icon: 'ticket',    perm: 'tickets.view' },
  { id: 'announcements', label: 'Notices',    icon: 'megaphone', perm: 'announcements.view' },
  { id: 'activity',      label: 'Activity',   icon: 'activity',  perm: 'activity.view' },
  { id: 'settings',      label: 'Settings',   icon: 'settings',  perm: 'settings.view' },
];

const VIEWS = {
  overview: renderOverview,
  pods: renderPods,
  parcels: renderParcels,
  residents: renderResidents,
  tickets: renderTickets,
  announcements: renderAnnouncements,
  activity: renderActivity,
  settings: renderSettings,
};

class App {
  constructor() {
    this.searchTimer = null;
    this.mount();
    store.subscribe(() => this.render());
    route.subscribe(() => this.render());
    window.addEventListener('resize', () => this.debouncedRender());
    this.startClock();
    this.render();
  }

  /* ---------------------------------------------------------------- chrome */

  mount() {
    this.sidebar = $('#sidebar');
    this.appbar = $('#appbar');
    this.main = $('#main');
    this.toasts = $('#toasts');

    flows.wireFlows({
      onToast: (msg, tone, opts) => this.toast(msg, tone, opts),
      onNavigate: (view, opts) => route.go(view, opts),
    });

    delegate(document.body, 'click', this.actions());
    delegate(document.body, 'change', {
      'set-select': (el) => route.setQuery({ [el.dataset.key]: el.value }),
      'set-date': (el) => route.setQuery({ [el.dataset.key]: el.value }),
      'set-query': (el) => route.setQuery({ [el.dataset.key]: el.dataset.value }),
    });

    document.body.addEventListener('input', (ev) => {
      const el = ev.target.closest('[data-live-search]');
      if (el) this.liveSearch(el);
    });

    /* Keyboard: arrow-key movement across the tablist, and a search shortcut. */
    document.addEventListener('keydown', (ev) => {
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(ev.key) && this.sidebar?.contains(document.activeElement)) {
        const tabs = $$('.sidebar__tab', this.sidebar);
        const i = tabs.indexOf(document.activeElement);
        if (i !== -1) {
          ev.preventDefault();
          const next = ev.key === 'Home' ? 0
            : ev.key === 'End' ? tabs.length - 1
            : ev.key === 'ArrowDown' ? (i + 1) % tabs.length
            : (i - 1 + tabs.length) % tabs.length;
          tabs[next].focus();
          tabs[next].click();
        }
      }

      if ((ev.key === 'k' && (ev.metaKey || ev.ctrlKey)) || ev.key === '/') {
        if (ev.target.matches('input, textarea, select')) return;
        ev.preventDefault();
        flows.openSearchFlow();
      }
    });
  }

  actions() {
    return {
      goto: (el, d) => {
        const sb = $('#sidebar');
        const bd = $('#sidebar-backdrop');
        if (sb) sb.classList.remove('is-open');
        if (bd) bd.classList.remove('is-open');
        route.go(d.view, { id: d.id || null, query: d.q ? { q: d.q } : (d.locker ? { locker: d.locker } : {}) });
      },
      'toggle-sidebar': () => {
        const sb = $('#sidebar');
        const bd = $('#sidebar-backdrop');
        if (sb) sb.classList.toggle('is-open');
        if (bd) bd.classList.toggle('is-open');
      },
      'select-pod': (el, d) => route.go('pods', { id: d.pod }),
      'set-query': (el, d) => route.setQuery({ [d.key]: d.value }),

      'open-search': () => flows.openSearchFlow(),
      'open-identity': () => flows.openIdentityFlow(),

      'open-unlock': (el, d) => { closeDrawer(); flows.openUnlockFlow({ podId: d?.pod || null, compartmentId: d?.comp || null }); },
      inspect: (el, d) => { closeModal(); flows.openLockerDrawer(d.pod, d.comp); },
      'open-report-fault': (el, d) => flows.openReportFaultFlow(d.pod, d.comp),

      remind: (el, d) => flows.sendReminder(d.parcel),
      'open-hold': (el, d) => { closeDrawer(); flows.openHoldFlow(d.parcel); },
      'clear-hold': (el, d) => { store.clearHold(d.parcel); closeDrawer(); this.toast('Reminders resumed.', 'success'); },

      approve: (el, d) => flows.approveResident(d.id),
      'open-reject': (el, d) => flows.openRejectFlow(d.id),
      'restore-request': (el, d) => { store.restoreRejected(d.id); this.toast('Moved back to the verification queue.', 'success'); },
      'open-add-resident': () => flows.openAddResidentFlow(),
      'open-edit-resident': (el, d) => flows.openEditResidentFlow(d.id),
      'open-deactivate': (el, d) => flows.openDeactivateFlow(d.id),
      reactivate: (el, d) => {
        const r = store.reactivateResident(d.id);
        this.toast(r.ok ? 'Resident reactivated.' : r.error, r.ok ? 'success' : 'error');
      },
      'open-import': () => flows.openImportFlow(),

      'open-new-ticket': (el, d) => flows.openNewTicketFlow({ pod: d.pod, comp: d.comp, type: d.type, severity: d.severity }),
      'open-ticket': (el, d) => flows.openTicketFlow(d.id),

      'open-announce': () => flows.openAnnounceFlow(),

      'open-edit-society': () => flows.openEditSocietyFlow(),
      'open-edit-policy': () => flows.openEditPolicyFlow(),
      'open-add-staff': () => flows.openAddStaffFlow(),
      'open-edit-staff': (el, d) => flows.openEditStaffFlow(d.id),
      'open-revoke-staff': (el, d) => flows.openRevokeStaffFlow(d.id),
      'restore-staff': (el, d) => {
        store.updateStaff(d.id, { status: 'active' });
        this.toast('Access restored.', 'success');
      },

      'export-activity':  () => this.exportActivity(),
      'export-parcels':   () => this.exportParcels(),
      'export-residents': () => this.exportResidents(),
      'export-tickets':   () => this.exportTickets(),
      'export-lockers':   () => this.exportLockers(),
      'export-log':       () => this.exportActivity(),
      'export-uptime':    (el, d) => this.exportUptime(d.pod),
      'print-report':     () => window.print(),

      'reset-demo': () => confirmAction({
        title: 'Reset the demo?',
        tone: 'danger',
        confirmLabel: 'Reset everything',
        body: '<p class="t-body">Every pod, parcel, resident, ticket and log entry goes back to the starting sample data. Anything you changed in this session is lost.</p>',
        onConfirm: () => { store.reset(); this.toast('Demo data reset.', 'success'); },
      }),
    };
  }

  /* -------------------------------------------------------------- rendering */

  render() {
    const { view, id, query } = route.current;
    const tab = TABS.find((t) => t.id === view) || TABS[0];

    /* A guard landing on an admin-only URL gets the overview, not a blank page
       or a leak — and the address bar is corrected so it matches what's shown. */
    const allowed = !tab.perm || store.can(tab.perm);
    const activeId = allowed ? tab.id : 'overview';
    if (!allowed) { route.go('overview', { replace: true }); return; }

    this.renderSidebar(activeId);
    this.renderAppbar(tab.label);

    const renderFn = VIEWS[activeId] || renderOverview;
    this.main.innerHTML = render(renderFn(id, query));
    document.title = `${tab.label} · Tuckit — ${store.data.society.name}`;

    /* Deep link into a locker: #/pods/POD-A?locker=A05 */
    if (activeId === 'pods' && query.locker && !this.lastLocker) {
      this.lastLocker = query.locker;
      flows.openLockerDrawer(id || store.data.pods[0].id, query.locker);
    } else if (!query.locker) {
      this.lastLocker = null;
    }
    if (activeId === 'tickets' && id && this.lastTicket !== id) {
      this.lastTicket = id;
      flows.openTicketFlow(id);
    } else if (!id) {
      this.lastTicket = null;
    }
  }

  debouncedRender() {
    clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => this.render(), 200);
  }

  renderSidebar(activeId) {
    if (!this.sidebar) return;
    const soc = store.data.society;
    const u = store.user;
    const m = store.metrics();
    const badges = {
      residents: m.pendingApprovals ? { n: m.pendingApprovals, tone: 'neutral' } : null,
      tickets: m.openTickets ? { n: m.openTickets, tone: m.breachedTickets ? 'critical' : 'critical' } : null,
      pods: m.fault ? { n: m.fault, tone: 'critical' } : null,
      parcels: m.overdue ? { n: m.overdue, tone: 'attention' } : null,
    };

    const allowedTabs = TABS.filter((t) => !t.perm || store.can(t.perm));

    this.sidebar.innerHTML = render(html`
      <div class="sidebar__top">
        <button type="button" class="sidebar__brand" data-action="goto" data-view="overview" aria-label="Tuckit Home">
          <span class="sidebar__brand-mark" aria-hidden="true">T</span>
          <div class="sidebar__brand-meta">
            <span class="sidebar__brand-name">Tuckit</span>
            <span class="sidebar__brand-soc" title="${raw(esc(soc.address))}">${soc.name}</span>
          </div>
        </button>
      </div>

      <nav class="sidebar__nav" role="tablist" aria-label="Dashboard sections">
        <div class="sidebar__nav-title">Menu</div>
        ${raw(allowedTabs.map((t) => {
          const b = badges[t.id];
          const isActive = t.id === activeId;
          return `
            <button type="button" class="sidebar__tab${isActive ? ' is-active' : ''}" role="tab" id="tab-${t.id}"
                    aria-selected="${isActive}" tabindex="${isActive ? '0' : '-1'}"
                    data-action="goto" data-view="${t.id}">
              <span class="sidebar__tab-left">
                <span class="sidebar__tab-icon">${icon(t.icon, 16)}</span>
                <span class="sidebar__tab-label">${esc(t.label)}</span>
              </span>
              ${b ? `<span class="sidebar__count sidebar__count--${b.tone || 'neutral'}"
                            aria-label="${b.n} items">${b.n}</span>` : ''}
            </button>
          `;
        }).join(''))}
      </nav>

      <div class="sidebar__bottom">
        <button type="button" class="sidebar__user" data-action="open-identity" aria-label="Switch signed-in user">
          <span class="sidebar__user-av ${raw(u.role === 'guard' ? 'sidebar__user-av--guard' : '')}" aria-hidden="true">
            ${u.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}
          </span>
          <span class="sidebar__user-meta">
            <span class="sidebar__user-name">${u.name}</span>
            <span class="sidebar__user-role">${u.role === 'admin' ? 'Society admin' : 'Security'}</span>
          </span>
        </button>
      </div>
    `);
  }

  renderAppbar(activeTitle) {
    const soc = store.data.society;
    const worst = store.data.pods
      .map((p) => store.podStatus(p))
      .sort((a, b) => ({ online: 0, stale: 1, offline: 2, unknown: 2 }[b.key] - { online: 0, stale: 1, offline: 2, unknown: 2 }[a.key]))[0];

    const syncClass = worst.key === 'online' ? '' : worst.key === 'stale' ? 'sync--stale' : 'sync--offline';
    const syncText = worst.key === 'online' ? 'All pods reporting'
      : worst.key === 'stale' ? 'A pod is late reporting' : 'A pod is offline';

    this.appbar.innerHTML = render(html`
      <div class="appbar__left">
        <button type="button" class="sidebar-toggle-btn" data-action="toggle-sidebar" aria-label="Toggle navigation menu">
          ${raw(icon('menu', 16))}
        </button>
        <span class="appbar__title">${esc(activeTitle)}</span>
        <div class="society">
          <span class="society__name" title="${raw(esc(soc.address))}">${soc.name}</span>
          <span class="society__meta t-meta">${store.data.pods.length} pods</span>
        </div>
      </div>

      <div class="appbar__center">
        <button type="button" class="appbar__search-btn" data-action="open-search" title="Search (press / )" aria-label="Search dashboard">
          <span class="appbar__search-left">
            ${raw(icon('search', 14))}
            <span class="appbar__search-placeholder">Search...</span>
          </span>
          <kbd class="appbar__kbd">/</kbd>
        </button>
      </div>

      <div class="appbar__right">
        <span class="sync ${raw(syncClass)}" title="${raw(esc(`Checked ${dateTime(Date.now())}`))}">
          <span class="sync__dot"></span><span class="sync__text">${syncText}</span>
        </span>
      </div>`);
  }

  /* ---------------------------------------------------------- live search */

  /**
   * Debounced, and the caret is restored to where it actually was. The audited
   * handler re-rendered on every keyup then called setSelectionRange(len, len),
   * so you could not arrow back to fix a typo, could not select text, and IME
   * composition broke — which matters for a product deployed in India.
   */
  liveSearch(el) {
    const key = el.dataset.liveSearch;
    const value = el.value;
    const start = el.selectionStart;
    const end = el.selectionEnd;

    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      route.setQuery({ [key]: value });
      const next = document.querySelector(`[data-live-search="${key}"]`);
      if (next) {
        next.focus();
        try { next.setSelectionRange(start, end); } catch { /* not all inputs support it */ }
      }
    }, 220);
  }

  /* --------------------------------------------------------------- toasts */

  toast(message, tone = 'success', { undo = false } = {}) {
    const el = document.createElement('div');
    el.className = `toast toast--${tone}`;
    el.setAttribute('role', tone === 'error' ? 'alert' : 'status');

    const glyph = tone === 'error' ? icon('alert', 15) : tone === 'attention' ? icon('info', 15) : icon('checkCir', 15);
    el.innerHTML = `${glyph}<span class="grow">${esc(message)}</span>`;

    if (undo && store.undoEntry) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast__undo';
      btn.textContent = 'Undo';
      btn.addEventListener('click', () => {
        const label = store.undo();
        el.remove();
        if (label) this.toast(`${label} undone.`, 'success');
      });
      el.appendChild(btn);
    }

    this.toasts.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity .2s, transform .2s';
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      setTimeout(() => el.remove(), 220);
    }, undo ? 8000 : 4200);
  }

  /* ---------------------------------------------------------------- clock
     Relative times and pod staleness are derived at render time, so the view
     has to be re-derived periodically or a dashboard left open on a wall
     screen slowly starts lying. Skipped while the user is typing or a dialog
     is open, so it never steals focus. */

  startClock() {
    setInterval(() => {
      if (document.querySelector('dialog[open]')) return;
      if (document.activeElement && document.activeElement.matches('input, textarea, select')) return;
      this.render();
    }, 45000);
  }

  /* --------------------------------------------------------------- exports
     §4.7. The audited build had no export of any kind — no CSV, no PDF, no
     print styles — despite §4.9 saying the supervisor is accountable to people
     who never open the dashboard. Each export contains exactly what the
     matching screen is currently showing. */

  stamp() { return dayKey(Date.now()); }

  exportActivity() {
    const { query } = route.current;
    const rows = store.activity({
      kinds: query.kind && query.kind !== 'all' ? [query.kind] : null,
      from: query.from || null, to: query.to || null, query: query.q || '',
    });
    downloadCSV(`tuckit-activity-${this.stamp()}.csv`, toCSV(rows, [
      { label: 'When (IST)', value: (r) => dateTime(r.at) },
      { label: 'Type', value: (r) => r.kind },
      { label: 'What happened', value: (r) => r.summary },
      { label: 'Who', value: (r) => r.actor },
      { label: 'Registered agent', value: (r) => (r.actorVerified === undefined ? '' : r.actorVerified ? 'yes' : 'no') },
      { label: 'Pod', value: (r) => (r.podId ? store.pod(r.podId)?.name || r.podId : '') },
      { label: 'Locker', value: (r) => r.compartmentId || '' },
      { label: 'Parcel', value: (r) => r.parcelId || '' },
      { label: 'Reason', value: (r) => (r.reasonCode ? (UNLOCK_REASONS.find((x) => x.code === r.reasonCode)?.label || r.reasonCode) : '') },
      { label: 'Detail', value: (r) => r.detail },
    ]));
    this.toast(`${rows.length} activity rows exported.`, 'success');
  }

  exportParcels() {
    const rows = store.liveParcels();
    downloadCSV(`tuckit-parcels-${this.stamp()}.csv`, toCSV(rows, [
      { label: 'Parcel', value: (r) => r.id },
      { label: 'Pod', value: (r) => r.pod.name },
      { label: 'Locker', value: (r) => r.compartmentId },
      { label: 'For', value: (r) => r.residentName },
      { label: 'Flat', value: (r) => r.flat },
      { label: 'Courier', value: (r) => r.courier },
      { label: 'Registered agent', value: (r) => (r.agentVerified ? 'yes' : 'no') },
      { label: 'Dropped (IST)', value: (r) => dateTime(r.droppedAt) },
      { label: 'Hours in pod', value: (r) => r.ageHours },
      { label: 'Overdue', value: (r) => (r.overdue ? 'yes' : 'no') },
      { label: 'On hold', value: (r) => (r.onHold ? 'yes' : 'no') },
      { label: 'Reminders sent', value: (r) => r.remindersSent },
    ]));
    this.toast(`${rows.length} parcels exported.`, 'success');
  }

  exportResidents() {
    const rows = store.residentViews();
    downloadCSV(`tuckit-residents-${this.stamp()}.csv`, toCSV(rows, [
      { label: 'Name', value: (r) => r.name },
      { label: 'Flat', value: (r) => r.flat },
      { label: 'Tower', value: (r) => r.tower },
      { label: 'Phone', value: (r) => r.phone },
      { label: 'Email', value: (r) => r.email },
      { label: 'Status', value: (r) => r.status },
      { label: 'Verified through queue', value: (r) => (r.verification ? 'no' : 'yes') },
      { label: 'Joined', value: (r) => dayLong(r.joinedAt) },
      { label: 'Total deliveries', value: (r) => r.totalDeliveries },
      { label: 'In a locker now', value: (r) => r.activeParcels },
    ]));
    this.toast(`${rows.length} residents exported.`, 'success');
  }

  exportTickets() {
    const rows = store.ticketViews();
    downloadCSV(`tuckit-tickets-${this.stamp()}.csv`, toCSV(rows, [
      { label: 'Ticket', value: (r) => r.id },
      { label: 'Title', value: (r) => r.title },
      { label: 'Type', value: (r) => r.typeLabel },
      { label: 'Urgency', value: (r) => r.severity },
      { label: 'Status', value: (r) => r.status },
      { label: 'Raised by', value: (r) => r.raisedByName },
      { label: 'Raised (IST)', value: (r) => dateTime(r.raisedAt) },
      { label: 'Response target (IST)', value: (r) => dateTime(r.slaDueAt) },
      { label: 'Past target', value: (r) => (r.breached ? 'yes' : 'no') },
      { label: 'Owner', value: (r) => r.assigneeName || '' },
      { label: 'Pod', value: (r) => r.pod?.name || '' },
      { label: 'Locker', value: (r) => r.compartmentId || '' },
      { label: 'Resolved (IST)', value: (r) => (r.resolvedAt ? dateTime(r.resolvedAt) : '') },
    ]));
    this.toast(`${rows.length} tickets exported.`, 'success');
  }

  exportLockers() {
    const rows = store.allCompartments();
    downloadCSV(`tuckit-lockers-${this.stamp()}.csv`, toCSV(rows, [
      { label: 'Pod', value: (r) => r.pod.name },
      { label: 'Locker', value: (r) => r.id },
      { label: 'Size', value: (r) => r.size },
      { label: 'Row', value: (r) => r.row },
      { label: 'Column', value: (r) => r.col },
      { label: 'State', value: (r) => r.label },
      { label: 'Holding parcel', value: (r) => (r.parcel ? r.parcel.id : '') },
      { label: 'For', value: (r) => (r.parcel ? `${r.parcel.residentName} (${r.parcel.flat})` : '') },
      { label: 'Hours held', value: (r) => (r.ageHours ?? '') },
      { label: 'Fault', value: (r) => (r.fault ? r.fault.detail : '') },
    ]));
    this.toast(`${rows.length} lockers exported.`, 'success');
  }

  exportUptime(podId) {
    const pod = store.pod(podId);
    if (!pod) return;
    downloadCSV(`tuckit-uptime-${pod.code}-${this.stamp()}.csv`, toCSV(pod.history, [
      { label: 'Date', value: (r) => r.date },
      { label: 'Reporting %', value: (r) => r.uptimePct },
      { label: 'Drops', value: (r) => r.drops },
      { label: 'Collections', value: (r) => r.pickups },
      { label: 'Incidents', value: (r) => r.incidents },
    ]));
    this.toast(`${pod.name} uptime exported.`, 'success');
  }
}

new App();

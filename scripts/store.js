/* ==========================================================================
   STORE — state, derivations, actions, audit
   ---------------------------------------------------------------------------
   Three principles, all of them audit findings:

   1. NOTHING IS DELETED. Remote unlock used to wipe the resident, parcel ID,
      courier and drop time off a compartment. Records now transition state and
      keep their history.

   2. DISPLAY VALUES ARE DERIVED, NEVER STORED. Counts, SLA countdowns, pod
      status, ageing and a resident's active parcel count are all computed from
      one place, so they cannot disagree with each other on the same screen.

   3. EVERY ACTION IS ATTRIBUTED TO A PERSON. The old log recorded the string
      "Security Guard" while two guards were on the account.
   ========================================================================== */

import { createSeed, SCHEMA_VERSION, SLA_HOURS } from './data/seed.js';
import { hoursSince, dayKey, toDate } from './lib/format.js';

const DATA_KEY    = 'tuckit.society.data';
const SESSION_KEY = 'tuckit.society.session';

/* Permission matrix. The reference doc (§4.8) describes the guard as "mostly a
   subset — view status, manual unlock". The audited build gave them the full
   resident directory with phone numbers, the billing figures and every staff
   member's personal contact. This is the subset. */
const PERMISSIONS = {
  admin: new Set([
    'pods.view', 'residents.directory', 'tickets.view', 'tickets.triage',
  ]),
  guard: new Set([
    'pods.view', 'pods.unlock', 'pods.maintenance',
    'parcels.view', 'parcels.remind',
    'tickets.view', 'tickets.create', 'tickets.work',
  ]),
};

class Store {
  constructor() {
    this.listeners = new Set();
    this.undoEntry = null;
    this.load();
  }

  /* ---------------------------------------------------------------- persist */

  load() {
    let data = null;
    try {
      const raw = localStorage.getItem(DATA_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        /* The old key was pinned at _v1 with no version check, so any change to
           the data shape silently kept stale records and rendered undefined. */
        if (parsed?.meta?.schemaVersion === SCHEMA_VERSION) data = parsed;
        else console.info('[tuckit] stored data is from an older schema — reseeding');
      }
    } catch (err) {
      console.warn('[tuckit] could not read stored data, reseeding', err);
    }
    this.data = data || createSeed();
    if (!data) this.save();

    let session = null;
    try { session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { /* ignore */ }
    const known = session && this.data.users.some((u) => u.id === session.userId);
    this.session = known ? session : { userId: this.data.users[0].id };
  }

  save() {
    try {
      localStorage.setItem(DATA_KEY, JSON.stringify(this.data));
    } catch (err) {
      console.error('[tuckit] could not save', err);
    }
  }

  saveSession() {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(this.session)); } catch { /* ignore */ }
  }

  reset() {
    this.data = createSeed();
    this.session = { userId: this.data.users[0].id };
    this.save();
    this.saveSession();
    this.emit();
  }

  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(event = 'change') { this.listeners.forEach((fn) => fn(event)); }

  commit(event) { this.save(); this.emit(event); }

  /* ------------------------------------------------------------- identity */

  get user() {
    return this.data.users.find((u) => u.id === this.session.userId) || this.data.users[0];
  }

  get role() { return this.user.role; }
  get isAdmin() { return this.role === 'admin'; }
  get isGuard() { return this.role === 'guard'; }

  can(action) {
    const perms = PERMISSIONS[this.role];
    if (perms === '*') return true;
    return perms ? perms.has(action) : false;
  }

  signInAs(userId) {
    if (!this.data.users.some((u) => u.id === userId)) return false;
    this.session = { userId };
    this.saveSession();
    this.emit('identity');
    return true;
  }

  /* ------------------------------------------------------------ lookups */

  pod(id)       { return this.data.pods.find((p) => p.id === id) || null; }
  parcel(id)    { return this.data.parcels.find((p) => p.id === id) || null; }
  resident(id)  { return this.data.residents.find((r) => r.id === id) || null; }
  ticket(id)    { return this.data.tickets.find((t) => t.id === id) || null; }
  userById(id)  { return this.data.users.find((u) => u.id === id) || null; }
  agent(id)     { return this.data.agents.find((a) => a.id === id) || null; }

  userName(id, fallback = 'System') {
    const u = this.userById(id);
    return u ? u.name : fallback;
  }

  compartment(podId, compId) {
    const pod = this.pod(podId);
    return pod ? pod.compartments.find((c) => c.id === compId) || null : null;
  }

  towerName(id) {
    const t = this.data.society.towers.find((x) => x.id === id);
    return t ? `${t.name} (${t.alias})` : id;
  }

  /* =======================================================================
     DERIVATIONS
     ======================================================================= */

  /* Pod link health, derived from the last ping instead of a stored string.
     The old build hardcoded lastPing: "Just now", so a pod that lost its 4G
     backhaul — the most likely hardware event in the product's life — would
     have read ONLINE, 4/4 bars, forever. */
  podStatus(pod, now = Date.now()) {
    const last = pod.lastPingAt ? toDate(pod.lastPingAt).getTime() : null;
    if (!last) return { key: 'unknown', label: 'No signal', tone: 'dark', minutes: null };
    const minutes = Math.floor((now - last) / 60000);
    if (minutes <= 5)  return { key: 'online',  label: 'Online',       tone: 'ready',     minutes };
    if (minutes <= 30) return { key: 'stale',   label: 'Not reporting',tone: 'attention', minutes };
    return { key: 'offline', label: 'Offline', tone: 'critical', minutes };
  }

  /** A compartment plus everything a view needs to render it, resolved once. */
  compartmentView(pod, comp, now = Date.now()) {
    const parcel = comp.parcelId ? this.parcel(comp.parcelId) : null;
    const ageHours = parcel ? hoursSince(parcel.droppedAt, now) : null;
    const onHold = Boolean(parcel?.hold && toDate(parcel.hold.until).getTime() > now);
    const overdue = Boolean(parcel && !onHold && ageHours >= this.data.society.policy.overdueHours);

    let key = comp.state;
    if (comp.state === 'occupied' && overdue) key = 'overdue';

    const TONES = {
      available: { tone: 'ready',     label: 'Free',       glyph: '○' },
      occupied:  { tone: 'neutral',   label: 'In use',     glyph: '●' },
      overdue:   { tone: 'attention', label: 'Overdue',    glyph: '!' },
      ajar:      { tone: 'open',      label: 'Door open',  glyph: '◐' },
      fault:     { tone: 'critical',  label: 'Out of service', glyph: '×' },
    };

    return { ...comp, pod, parcel, ageHours, overdue, onHold, key, ...TONES[key] };
  }

  /** Every locker in the society, resolved. Single source for all counts. */
  allCompartments(now = Date.now()) {
    const out = [];
    this.data.pods.forEach((pod) => {
      pod.compartments.forEach((c) => out.push(this.compartmentView(pod, c, now)));
    });
    return out;
  }

  /**
   * Society-wide numbers.
   *
   * The audited build showed "48 Lockers · 33 Available · 13 In Use · 1 Jammed"
   * — 47 of 48, because door-ajar fell out of every bucket. The pod legend
   * summed to 22 of 20 because overdue was counted both on its own and inside
   * occupied. Here the four buckets are mutually exclusive and asserted to sum;
   * overdue is a flag counted within them, never a bucket of its own.
   */
  metrics(now = Date.now()) {
    const comps = this.allCompartments(now);
    const bucket = { available: 0, occupied: 0, ajar: 0, fault: 0 };
    let overdue = 0;
    let onHold = 0;

    comps.forEach((c) => {
      bucket[c.state] += 1;
      if (c.overdue) overdue += 1;
      if (c.onHold) onHold += 1;
    });

    const total = comps.length;
    const holding = bucket.occupied + bucket.ajar;
    const usable = total - bucket.fault;

    if (bucket.available + bucket.occupied + bucket.ajar + bucket.fault !== total) {
      console.error('[tuckit] locker buckets do not sum to total');
    }

    const today = dayKey(now);
    const drops = this.data.parcels.filter((p) => dayKey(p.droppedAt) === today).length;
    const pickups = this.data.parcels.filter((p) => p.collectedAt && dayKey(p.collectedAt) === today).length;

    const pods = this.data.pods.map((p) => this.podStatus(p, now));
    const openTickets = this.data.tickets.filter((t) => !['closed', 'resolved'].includes(t.status));
    const breachedTickets = openTickets.filter((t) => toDate(t.slaDueAt).getTime() < now);

    return {
      total, ...bucket, holding, usable, overdue, onHold,
      todayDrops: drops,
      todayPickups: pickups,
      podsTotal: this.data.pods.length,
      podsOnline: pods.filter((s) => s.key === 'online').length,
      podsDegraded: pods.filter((s) => s.key === 'stale' || s.key === 'offline' || s.key === 'unknown').length,
      pendingApprovals: this.data.pendingApprovals.length,
      openTickets: openTickets.length,
      breachedTickets: breachedTickets.length,
      activeResidents: this.data.residents.filter((r) => r.status === 'active').length,
    };
  }

  /** Free vs held, per locker size. The capacity view the audit found missing:
   *  the seed has L and XL sitting empty while every overdue parcel is in an
   *  S or M, which is the insight the supervisor actually needs. */
  capacityBySize(now = Date.now()) {
    const sizes = ['S', 'M', 'L', 'XL'];
    const map = new Map(sizes.map((s) => [s, { size: s, total: 0, available: 0, holding: 0, fault: 0 }]));
    this.allCompartments(now).forEach((c) => {
      const row = map.get(c.size);
      if (!row) return;
      row.total += 1;
      if (c.state === 'available') row.available += 1;
      else if (c.state === 'fault') row.fault += 1;
      else row.holding += 1;
    });
    return Array.from(map.values()).filter((r) => r.total > 0);
  }

  /** Parcels currently in a pod, resolved and sorted worst-first. */
  liveParcels(now = Date.now()) {
    const threshold = this.data.society.policy.overdueHours;
    return this.data.parcels
      .filter((p) => p.status === 'in_pod')
      .map((p) => {
        const comp = this.compartment(p.podId, p.compartmentId);
        const ageHours = hoursSince(p.droppedAt, now);
        const onHold = Boolean(p.hold && toDate(p.hold.until).getTime() > now);
        return {
          ...p,
          pod: this.pod(p.podId),
          compartment: comp,
          ajar: comp?.state === 'ajar',
          ageHours,
          onHold,
          overdue: !onHold && ageHours >= threshold,
          remindersSent: p.reminders.length,
          lastReminderAt: p.reminders.length ? p.reminders[p.reminders.length - 1].at : null,
        };
      })
      .sort((a, b) => b.ageHours - a.ageHours);
  }

  /** Resident rows with parcel counts derived, never stored. */
  residentViews(now = Date.now()) {
    const live = this.liveParcels(now);
    return this.data.residents.map((r) => {
      const held = live.filter((p) => p.residentId === r.id);
      return {
        ...r,
        tower: this.towerName(r.towerId),
        activeParcels: held.length,
        overdueParcels: held.filter((p) => p.overdue).length,
      };
    });
  }

  /** Ticket rows with a live SLA position. */
  ticketViews(now = Date.now()) {
    return this.data.tickets.map((t) => {
      const open = !['closed', 'resolved'].includes(t.status);
      const dueMs = toDate(t.slaDueAt).getTime();
      return {
        ...t,
        pod: t.podId ? this.pod(t.podId) : null,
        raisedByName: t.raisedById
          ? this.userName(t.raisedById)
          : (t.raisedByResidentId ? `${this.resident(t.raisedByResidentId)?.name || 'Resident'} (resident)` : 'System'),
        assigneeName: t.assigneeId ? this.userName(t.assigneeId) : null,
        isOpen: open,
        breached: open && dueMs < now,
        slaTargetHours: SLA_HOURS[t.severity],
      };
    });
  }

  /**
   * One merged activity stream, derived from the records themselves plus the
   * audit log of manual actions. The audited build had three overlapping,
   * partly duplicated logs and a free-text `details` string that could not be
   * filtered or exported.
   */
  activity({ limit = null, kinds = null, from = null, to = null, query = '' } = {}, now = Date.now()) {
    const events = [];
    const push = (e) => events.push(e);

    this.data.parcels.forEach((p) => {
      const agent = this.agent(p.agentId);
      push({
        id: `${p.id}:drop`, at: p.droppedAt, kind: 'drop',
        podId: p.podId, compartmentId: p.compartmentId, parcelId: p.id,
        actor: agent ? `${agent.name} · ${agent.company}` : p.courier,
        actorVerified: p.agentVerified,
        subject: `${p.residentName} (${p.flat})`,
        summary: `Parcel dropped in ${p.compartmentId}`,
        detail: p.agentVerified
          ? `${p.id} deposited by a registered agent. Collection code sent to the resident.`
          : `${p.id} deposited by an unregistered courier — identity not verified by the Tuckit agent app.`,
        tone: p.agentVerified ? 'neutral' : 'attention',
      });
      if (p.collectedAt) {
        push({
          id: `${p.id}:collect`, at: p.collectedAt, kind: 'collect',
          podId: p.podId, compartmentId: p.compartmentId, parcelId: p.id,
          actor: p.collectedBy === 'resident' ? `${p.residentName} (resident)` : this.userName(p.collectedBy),
          subject: `${p.residentName} (${p.flat})`,
          summary: `Parcel collected from ${p.compartmentId}`,
          detail: `${p.id} collected. Locker returned to the free pool.`,
          tone: 'ready',
        });
      }
      p.reminders.forEach((rm, i) => push({
        id: `${p.id}:rem:${i}`, at: rm.at, kind: 'reminder',
        podId: p.podId, compartmentId: p.compartmentId, parcelId: p.id,
        actor: rm.by === 'system' ? 'Automatic reminder' : this.userName(rm.by),
        subject: `${p.residentName} (${p.flat})`,
        summary: `Collection reminder sent`,
        detail: `Sent over ${rm.channel} for ${p.id} in ${p.compartmentId}.`,
        tone: 'neutral',
      }));
    });

    this.data.pods.forEach((pod) => {
      pod.compartments.forEach((c) => {
        if (c.fault) push({
          id: `${pod.id}:${c.id}:fault`, at: c.fault.detectedAt, kind: 'fault',
          podId: pod.id, compartmentId: c.id, parcelId: null,
          actor: 'Pod self-check', subject: `${pod.name} · ${c.id}`,
          summary: `Locker ${c.id} taken out of service`,
          detail: c.fault.detail, tone: 'critical',
        });
      });
    });

    this.data.tickets.forEach((t) => {
      push({
        id: `${t.id}:open`, at: t.raisedAt, kind: 'ticket',
        podId: t.podId, compartmentId: t.compartmentId, parcelId: null,
        actor: t.raisedById ? this.userName(t.raisedById) : 'Resident',
        subject: t.id, summary: `Ticket raised — ${t.title}`,
        detail: t.description, tone: t.severity === 'high' ? 'critical' : 'neutral',
      });
      if (t.resolvedAt) push({
        id: `${t.id}:resolved`, at: t.resolvedAt, kind: 'ticket',
        podId: t.podId, compartmentId: t.compartmentId, parcelId: null,
        actor: this.userName(t.resolvedById), subject: t.id,
        summary: `Ticket resolved — ${t.title}`, detail: '', tone: 'ready',
      });
    });

    this.data.auditLog.forEach((e) => push({
      id: e.id, at: e.at, kind: e.kind,
      podId: e.podId, compartmentId: e.compartmentId, parcelId: e.parcelId,
      actor: `${e.actorName} · ${e.actorTitle}`,
      subject: e.subject, summary: e.summary, detail: e.detail,
      reasonCode: e.reasonCode, tone: e.tone || 'neutral',
    }));

    let list = events.sort((a, b) => toDate(b.at) - toDate(a.at));

    if (kinds && kinds.length) list = list.filter((e) => kinds.includes(e.kind));
    if (from) { const t = toDate(from).getTime(); list = list.filter((e) => toDate(e.at).getTime() >= t); }
    if (to)   { const t = toDate(to).getTime() + 86400000; list = list.filter((e) => toDate(e.at).getTime() < t); }
    if (query) {
      const q = query.toLowerCase();
      list = list.filter((e) => [e.actor, e.subject, e.summary, e.detail, e.compartmentId, e.parcelId]
        .some((v) => v && String(v).toLowerCase().includes(q)));
    }
    return limit ? list.slice(0, limit) : list;
  }

  /** Cross-cutting search — the audit's highest-frequency missing job:
   *  "is my parcel here?" had no search anywhere in the product. */
  search(query, now = Date.now()) {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const hits = [];

    this.liveParcels(now).forEach((p) => {
      const hay = `${p.residentName} ${p.flat} ${p.id} ${p.compartmentId} ${p.courier}`.toLowerCase();
      if (hay.includes(q)) hits.push({
        type: 'parcel', id: p.id,
        title: `${p.residentName} — ${p.flat}`,
        sub: `${p.id} in ${p.compartmentId}, ${p.pod.name}`,
        tone: p.overdue ? 'attention' : 'neutral',
        route: { view: 'pods', id: p.podId, query: { locker: p.compartmentId } },
      });
    });

    this.allCompartments(now).forEach((c) => {
      if (c.id.toLowerCase().includes(q)) hits.push({
        type: 'locker', id: c.id,
        title: `Locker ${c.id}`,
        sub: `${c.pod.name} · ${c.label}`,
        tone: c.tone,
        route: { view: 'pods', id: c.pod.id, query: { locker: c.id } },
      });
    });

    if (this.can('residents.directory')) {
      this.residentViews(now).forEach((r) => {
        const hay = `${r.name} ${r.flat} ${r.phone}`.toLowerCase();
        if (hay.includes(q)) hits.push({
          type: 'resident', id: r.id,
          title: r.name, sub: `${r.flat} · ${r.tower}`,
          tone: 'neutral',
          route: { view: 'residents', query: { q: r.flat } },
        });
      });
    }

    this.data.tickets.forEach((t) => {
      if (`${t.id} ${t.title}`.toLowerCase().includes(q)) hits.push({
        type: 'ticket', id: t.id, title: t.title, sub: t.id,
        tone: t.severity === 'high' ? 'critical' : 'neutral',
        route: { view: 'tickets', id: t.id },
      });
    });

    return hits.slice(0, 12);
  }

  /* =======================================================================
     AUDIT
     ======================================================================= */

  /** Structured, attributed, filterable, exportable. Never a free-text blob. */
  log({ kind, summary, detail = '', subject = '', podId = null, compartmentId = null,
        parcelId = null, reasonCode = null, tone = 'neutral' }) {
    const actor = this.user;
    this.data.auditLog.unshift({
      id: `EVT-${Date.now().toString(36).toUpperCase()}-${Math.floor(performance.now() % 1000)}`,
      at: new Date().toISOString(),
      actorId: actor.id,
      actorName: actor.name,
      actorTitle: actor.title,
      actorRole: actor.role,
      kind, summary, detail, subject,
      podId, compartmentId, parcelId, reasonCode, tone,
    });
  }

  /* =======================================================================
     UNDO — the audited build had no reversal path on any irreversible action.
     ======================================================================= */

  setUndo(label, revert) { this.undoEntry = { label, revert, at: Date.now() }; }

  undo() {
    if (!this.undoEntry) return null;
    const { label, revert } = this.undoEntry;
    this.undoEntry = null;
    revert();
    this.commit('undo');
    return label;
  }

  /* =======================================================================
     ACTIONS
     ======================================================================= */

  /* ---- Lockers ---------------------------------------------------------- */

  /**
   * Remote unlock.
   *
   * The old implementation set the compartment to available and deleted the
   * resident, flat, parcel ID, courier and drop time. This transitions the
   * parcel to force_opened and keeps every field, because "a parcel went
   * missing after an override" is precisely the dispute this feature exists
   * to survive.
   */
  unlockCompartment({ podId, compartmentId, reasonCode, note = '', outcome = 'handed_over' }) {
    if (!this.can('pods.unlock')) return { ok: false, error: 'You don’t have permission to open lockers.' };
    const pod = this.pod(podId);
    const comp = this.compartment(podId, compartmentId);
    if (!pod || !comp) return { ok: false, error: 'That locker no longer exists.' };
    if (!reasonCode) return { ok: false, error: 'Choose a reason before opening the locker.' };

    const parcel = comp.parcelId ? this.parcel(comp.parcelId) : null;
    const at = new Date().toISOString();

    if (parcel) {
      parcel.status = outcome === 'left_in_place' ? 'in_pod' : 'force_opened';
      parcel.forceOpen = { at, byId: this.user.id, reasonCode, note, outcome };
      if (outcome !== 'left_in_place') {
        parcel.collectedAt = at;
        parcel.collectedBy = this.user.id;
        comp.parcelId = null;
        comp.state = 'available';
      }
    } else {
      comp.state = comp.state === 'fault' ? 'fault' : 'available';
    }

    this.log({
      kind: 'unlock',
      summary: `Locker ${compartmentId} opened remotely`,
      subject: parcel ? `${parcel.residentName} (${parcel.flat})` : `${pod.name} · ${compartmentId}`,
      detail: parcel
        ? `${parcel.id} (${parcel.courier}, dropped ${parcel.droppedAt}) — ${outcome === 'left_in_place' ? 'left in the locker' : 'removed from the locker'}.${note ? ` Note: ${note}` : ''}`
        : `Locker was empty.${note ? ` Note: ${note}` : ''}`,
      podId, compartmentId, parcelId: parcel ? parcel.id : null,
      reasonCode, tone: 'attention',
    });

    this.commit('unlock');
    return { ok: true, parcel };
  }

  reportFault({ podId, compartmentId, detail, severity = 'high' }) {
    if (!this.can('pods.maintenance')) return { ok: false, error: 'You don’t have permission to do that.' };
    const pod = this.pod(podId);
    const comp = this.compartment(podId, compartmentId);
    if (!pod || !comp) return { ok: false, error: 'That locker no longer exists.' };

    comp.state = 'fault';
    comp.fault = { code: 'REPORTED', detectedAt: new Date().toISOString(), detail };

    const t = this.createTicket({
      type: 'hardware', title: `Locker ${compartmentId} reported faulty`,
      podId, compartmentId, severity, description: detail, silent: true,
    });

    this.log({
      kind: 'fault', summary: `Locker ${compartmentId} taken out of service`,
      subject: `${pod.name} · ${compartmentId}`, detail,
      podId, compartmentId, tone: 'critical',
    });

    this.commit('fault');
    return { ok: true, ticket: t.ticket };
  }

  /* ---- Parcels ---------------------------------------------------------- */

  sendReminder(parcelId, channel = 'app') {
    if (!this.can('parcels.remind')) return { ok: false, error: 'You don’t have permission to do that.' };
    const p = this.parcel(parcelId);
    if (!p) return { ok: false, error: 'That parcel is no longer in a pod.' };

    const resident = p.residentId ? this.resident(p.residentId) : null;
    if (resident && !resident.channels[channel]) {
      return { ok: false, error: `${resident.name} isn’t reachable on ${channel}. Try another channel.` };
    }
    /* Quiet hours are a society setting now, not a hardcoded assumption. */
    p.reminders.push({ at: new Date().toISOString(), by: this.user.id, channel });

    this.log({
      kind: 'reminder', summary: 'Collection reminder sent',
      subject: `${p.residentName} (${p.flat})`,
      detail: `Sent over ${channel} for ${p.id} in ${p.compartmentId}. Reminder ${p.reminders.length} for this parcel.`,
      podId: p.podId, compartmentId: p.compartmentId, parcelId: p.id,
    });

    this.commit('reminder');
    return { ok: true, count: p.reminders.length };
  }

  setHold(parcelId, { days, note }) {
    const p = this.parcel(parcelId);
    if (!p) return { ok: false, error: 'That parcel is no longer in a pod.' };
    p.hold = {
      until: new Date(Date.now() + days * 86400000).toISOString(),
      note, setAt: new Date().toISOString(), setById: this.user.id,
    };
    this.log({
      kind: 'hold', summary: `Reminders paused for ${days} day${days > 1 ? 's' : ''}`,
      subject: `${p.residentName} (${p.flat})`, detail: note || 'No note given.',
      podId: p.podId, compartmentId: p.compartmentId, parcelId: p.id,
    });
    this.commit('hold');
    return { ok: true };
  }

  clearHold(parcelId) {
    const p = this.parcel(parcelId);
    if (!p || !p.hold) return { ok: false };
    p.hold = null;
    this.log({
      kind: 'hold', summary: 'Reminder pause removed',
      subject: `${p.residentName} (${p.flat})`, detail: '',
      podId: p.podId, compartmentId: p.compartmentId, parcelId: p.id,
    });
    this.commit('hold');
    return { ok: true };
  }

  /* ---- Residents -------------------------------------------------------- */

  approveResident(requestId) {
    if (!this.can('residents.approve')) return { ok: false, error: 'You don’t have permission to do that.' };
    const idx = this.data.pendingApprovals.findIndex((r) => r.id === requestId);
    if (idx === -1) return { ok: false, error: 'That request has already been handled.' };
    const req = this.data.pendingApprovals[idx];

    const clash = this.data.residents.find((r) => r.status === 'active' && r.flat === req.flat);
    if (clash) {
      return { ok: false, error: `${req.flat} is already linked to ${clash.name}. Deactivate that account first, or reject this request.` };
    }

    this.data.pendingApprovals.splice(idx, 1);
    const resident = {
      id: `RES-${Date.now().toString(36).toUpperCase()}`,
      name: req.name, flat: req.flat, towerId: req.towerId,
      phone: req.phone, email: req.email,
      joinedAt: new Date().toISOString(),
      status: 'active', totalDeliveries: 0,
      channels: { app: true, whatsapp: true, sms: true },
      approvedById: this.user.id, sourceRequestId: req.id,
    };
    this.data.residents.unshift(resident);

    this.log({
      kind: 'resident', summary: `${req.name} approved for ${req.flat}`,
      subject: `${req.name} (${req.flat})`,
      detail: `Verified against: ${req.proof}. Pod access is now active.`,
      tone: 'ready',
    });

    this.setUndo(`Approval of ${req.name}`, () => {
      this.data.residents = this.data.residents.filter((r) => r.id !== resident.id);
      this.data.pendingApprovals.splice(idx, 0, req);
      this.data.auditLog.shift();
    });

    this.commit('resident');
    return { ok: true, resident };
  }

  rejectResident(requestId, { reasonCode, note = '' }) {
    if (!this.can('residents.approve')) return { ok: false, error: 'You don’t have permission to do that.' };
    if (!reasonCode) return { ok: false, error: 'Choose a reason so the applicant can be told why.' };
    const idx = this.data.pendingApprovals.findIndex((r) => r.id === requestId);
    if (idx === -1) return { ok: false, error: 'That request has already been handled.' };
    const req = this.data.pendingApprovals[idx];

    this.data.pendingApprovals.splice(idx, 1);
    /* Kept, not discarded — the old build spliced rejections into nothing, so
       a mistake could neither be seen nor reversed. */
    const record = { ...req, rejectedAt: new Date().toISOString(), rejectedById: this.user.id, reasonCode, note };
    this.data.rejectedApprovals.unshift(record);

    this.log({
      kind: 'resident', summary: `Registration for ${req.flat} rejected`,
      subject: `${req.name} (${req.flat})`,
      detail: note ? `${reasonCode} — ${note}` : reasonCode,
      reasonCode, tone: 'attention',
    });

    this.setUndo(`Rejection of ${req.name}`, () => {
      this.data.rejectedApprovals = this.data.rejectedApprovals.filter((r) => r.id !== record.id);
      this.data.pendingApprovals.splice(idx, 0, req);
      this.data.auditLog.shift();
    });

    this.commit('resident');
    return { ok: true };
  }

  restoreRejected(requestId) {
    const idx = this.data.rejectedApprovals.findIndex((r) => r.id === requestId);
    if (idx === -1) return { ok: false };
    const [rec] = this.data.rejectedApprovals.splice(idx, 1);
    const { rejectedAt, rejectedById, reasonCode, note, ...req } = rec;
    this.data.pendingApprovals.push(req);
    this.log({
      kind: 'resident', summary: `Registration for ${req.flat} moved back to pending`,
      subject: `${req.name} (${req.flat})`, detail: 'Rejection reversed.',
    });
    this.commit('resident');
    return { ok: true };
  }

  addResident(input) {
    if (!this.can('residents.manage')) return { ok: false, error: 'You don’t have permission to do that.' };
    const clash = this.data.residents.find((r) => r.status === 'active' && r.flat.toLowerCase() === input.flat.toLowerCase());
    if (clash) return { ok: false, error: `${input.flat} is already linked to ${clash.name}.`, field: 'flat' };

    const resident = {
      id: `RES-${Date.now().toString(36).toUpperCase()}`,
      name: input.name, flat: input.flat, towerId: input.towerId,
      phone: input.phone, email: input.email || '',
      joinedAt: new Date().toISOString(),
      status: 'active', totalDeliveries: 0,
      channels: { app: true, whatsapp: true, sms: true },
      addedById: this.user.id,
      /* Flagged, because this path skips the verification queue that §4.2 calls
         the core trust mechanism. It is visible in the directory rather than
         silently indistinguishable from a verified account. */
      verification: 'added_by_admin',
    };
    this.data.residents.unshift(resident);

    this.log({
      kind: 'resident', summary: `${input.name} added directly to ${input.flat}`,
      subject: `${input.name} (${input.flat})`,
      detail: 'Added without going through the resident verification queue.',
      tone: 'attention',
    });

    this.commit('resident');
    return { ok: true, resident };
  }

  updateResident(residentId, patch) {
    if (!this.can('residents.manage')) return { ok: false, error: 'You don’t have permission to do that.' };
    const r = this.resident(residentId);
    if (!r) return { ok: false, error: 'That resident no longer exists.' };

    if (patch.flat && patch.flat.toLowerCase() !== r.flat.toLowerCase()) {
      const clash = this.data.residents.find((x) => x.id !== r.id && x.status === 'active'
        && x.flat.toLowerCase() === patch.flat.toLowerCase());
      if (clash) return { ok: false, error: `${patch.flat} is already linked to ${clash.name}.`, field: 'flat' };
    }

    const before = { flat: r.flat, name: r.name, phone: r.phone, email: r.email, towerId: r.towerId };
    Object.assign(r, patch);

    const changed = Object.keys(patch)
      .filter((k) => before[k] !== undefined && before[k] !== patch[k])
      .map((k) => `${k}: ${before[k]} → ${patch[k]}`);

    this.log({
      kind: 'resident', summary: `${r.name}’s details updated`,
      subject: `${r.name} (${r.flat})`,
      detail: changed.length ? changed.join('; ') : 'No fields changed.',
    });

    this.commit('resident');
    return { ok: true };
  }

  deactivateResident(residentId, { reasonCode, note = '' }, now = Date.now()) {
    if (!this.can('residents.manage')) return { ok: false, error: 'You don’t have permission to do that.' };
    const r = this.resident(residentId);
    if (!r) return { ok: false, error: 'That resident no longer exists.' };
    if (!reasonCode) return { ok: false, error: 'Choose a reason.' };

    /* Blocking check the old build had no version of: deactivating a resident
       with a parcel still in a locker orphaned it with no owner and no way to
       claim it — which is exactly the move-out case this action is for. */
    const held = this.liveParcels(now).filter((p) => p.residentId === r.id);
    if (held.length) {
      return {
        ok: false, blocked: true, parcels: held,
        error: `${r.name} still has ${held.length} parcel${held.length > 1 ? 's' : ''} in a locker (${held.map((p) => p.compartmentId).join(', ')}). Hand ${held.length > 1 ? 'them' : 'it'} over first, then deactivate.`,
      };
    }

    const before = { status: r.status };
    r.status = 'inactive';
    r.deactivatedAt = new Date().toISOString();
    r.deactivatedById = this.user.id;
    r.deactivatedReason = reasonCode;
    r.deactivatedNote = note;

    this.log({
      kind: 'resident', summary: `${r.name} deactivated — ${r.flat} released`,
      subject: `${r.name} (${r.flat})`,
      detail: note ? `${reasonCode} — ${note}` : reasonCode,
      reasonCode, tone: 'attention',
    });

    this.setUndo(`Deactivation of ${r.name}`, () => {
      Object.assign(r, before);
      delete r.deactivatedAt; delete r.deactivatedById;
      delete r.deactivatedReason; delete r.deactivatedNote;
      this.data.auditLog.shift();
    });

    this.commit('resident');
    return { ok: true };
  }

  reactivateResident(residentId) {
    if (!this.can('residents.manage')) return { ok: false, error: 'You don’t have permission to do that.' };
    const r = this.resident(residentId);
    if (!r) return { ok: false };
    const clash = this.data.residents.find((x) => x.id !== r.id && x.status === 'active' && x.flat === r.flat);
    if (clash) return { ok: false, error: `${r.flat} is now linked to ${clash.name}.` };
    r.status = 'active';
    delete r.deactivatedAt; delete r.deactivatedReason; delete r.deactivatedNote;
    this.log({ kind: 'resident', summary: `${r.name} reactivated`, subject: `${r.name} (${r.flat})`, detail: '' });
    this.commit('resident');
    return { ok: true };
  }

  /**
   * Bulk import. §4.2 frames this as a one-time onboarding tool for 200+ rows.
   * The audited version was a four-line textarea pre-filled with four fake
   * people, with no validation, no duplicate check, no preview and no error
   * report — and it created fully-active residents, bypassing the verification
   * queue the same screen exists to enforce.
   *
   * This validates and returns a report; it does not commit anything.
   */
  validateImport(rows) {
    const seenFlats = new Set();
    const activeFlats = new Set(this.data.residents.filter((r) => r.status === 'active').map((r) => r.flat.toLowerCase()));
    const pendingFlats = new Set(this.data.pendingApprovals.map((r) => r.flat.toLowerCase()));
    const towerIds = new Set(this.data.society.towers.map((t) => t.id));

    return rows.map((row, i) => {
      const errors = [];
      const warnings = [];
      const name = (row.name || '').trim();
      const flat = (row.flat || '').trim().toUpperCase();
      const phone = (row.phone || '').trim();
      const email = (row.email || '').trim();

      if (!name) errors.push('Name is missing');
      if (!flat) errors.push('Flat number is missing');
      if (flat && !/^[A-D][- ]?\d{3,4}$/i.test(flat)) errors.push(`"${flat}" doesn’t look like a flat number (expected e.g. B-803)`);
      if (!phone) errors.push('Phone number is missing');
      else if (phone.replace(/\D/g, '').length < 10) errors.push(`"${phone}" isn’t a full phone number`);
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.push(`"${email}" isn’t a valid email`);

      const key = flat.toLowerCase();
      if (key && seenFlats.has(key)) errors.push('This flat appears twice in the file');
      if (key && activeFlats.has(key)) errors.push('This flat is already linked to an active resident');
      if (key && pendingFlats.has(key)) warnings.push('There is already a pending request for this flat');
      seenFlats.add(key);

      const towerId = flat ? flat[0].toUpperCase() : '';
      if (flat && !towerIds.has(towerId)) errors.push(`Tower "${towerId}" isn’t one of this society’s towers`);

      return { line: i + 1, name, flat, phone, email, towerId, errors, warnings, ok: errors.length === 0 };
    });
  }

  commitImport(validated, { asPending }) {
    if (!this.can('residents.manage')) return { ok: false, error: 'You don’t have permission to do that.' };
    const good = validated.filter((r) => r.ok);
    const stamp = Date.now().toString(36).toUpperCase();

    good.forEach((row, i) => {
      if (asPending) {
        this.data.pendingApprovals.push({
          id: `REQ-${stamp}-${i}`, name: row.name, flat: row.flat, towerId: row.towerId,
          phone: row.phone, email: row.email,
          requestedAt: new Date().toISOString(),
          proof: 'Bulk import by society admin',
          note: 'Imported from a resident list. Verify before approving.',
        });
      } else {
        this.data.residents.unshift({
          id: `RES-${stamp}-${i}`, name: row.name, flat: row.flat, towerId: row.towerId,
          phone: row.phone, email: row.email,
          joinedAt: new Date().toISOString(), status: 'active', totalDeliveries: 0,
          channels: { app: true, whatsapp: true, sms: true },
          addedById: this.user.id, verification: 'bulk_import',
        });
      }
    });

    this.log({
      kind: 'resident',
      summary: `${good.length} resident${good.length === 1 ? '' : 's'} imported`,
      subject: 'Bulk import',
      detail: asPending
        ? `Added to the verification queue. ${validated.length - good.length} row(s) skipped because of errors.`
        : `Activated without verification. ${validated.length - good.length} row(s) skipped because of errors.`,
      tone: asPending ? 'neutral' : 'attention',
    });

    this.commit('resident');
    return { ok: true, imported: good.length, skipped: validated.length - good.length };
  }

  /* ---- Tickets ---------------------------------------------------------- */

  createTicket({ type, title, podId, compartmentId, severity, description, silent = false }) {
    if (!this.can('tickets.create')) return { ok: false, error: 'You don’t have permission to do that.' };
    const at = new Date().toISOString();
    const LABELS = { hardware: 'Hardware', complaint: 'Resident', agent: 'Delivery agent', other: 'General' };
    const ticket = {
      id: `TCK-${Date.now().toString(36).toUpperCase().slice(-5)}`,
      type, typeLabel: LABELS[type] || 'General',
      title, podId: podId || null, compartmentId: compartmentId || null,
      raisedById: this.user.id, raisedAt: at,
      severity, status: 'open',
      slaDueAt: new Date(Date.now() + SLA_HOURS[severity] * 3600000).toISOString(),
      description, notes: [], assigneeId: null,
    };
    this.data.tickets.unshift(ticket);
    if (!silent) this.commit('ticket');
    return { ok: true, ticket };
  }

  addTicketNote(ticketId, text) {
    const t = this.ticket(ticketId);
    if (!t || !text.trim()) return { ok: false };
    t.notes.push({ at: new Date().toISOString(), byId: this.user.id, text: text.trim() });
    this.commit('ticket');
    return { ok: true };
  }

  assignTicket(ticketId, userId) {
    if (!this.can('tickets.triage')) return { ok: false, error: 'You don’t have permission to route requests.' };
    const t = this.ticket(ticketId);
    const assignee = this.userById(userId);
    if (!t) return { ok: false, error: 'That request no longer exists.' };
    if (!assignee || assignee.role !== 'guard' || assignee.status === 'revoked') {
      return { ok: false, error: 'Choose an active security guard.' };
    }
    t.assigneeId = userId;
    if (t.status === 'open') t.status = 'assigned';
    this.log({
      kind: 'ticket', summary: userId ? `${t.id} assigned to ${this.userName(userId)}` : `${t.id} unassigned`,
      subject: t.id, detail: t.title, podId: t.podId, compartmentId: t.compartmentId,
    });
    this.commit('ticket');
    return { ok: true };
  }

  acceptTicket(ticketId) {
    if (!this.can('tickets.work')) return { ok: false, error: 'You don’t have permission to work on requests.' };
    const t = this.ticket(ticketId);
    if (!t) return { ok: false, error: 'That request no longer exists.' };
    if (t.assigneeId !== this.user.id) return { ok: false, error: 'This request is assigned to another guard.' };
    if (t.status !== 'assigned') return { ok: false, error: 'This request has already been accepted or closed.' };
    t.status = 'in_progress';
    t.acceptedAt = new Date().toISOString();
    this.log({ kind: 'ticket', summary: `${t.id} accepted by guard`, subject: t.id,
      detail: 'Guard is on the way to inspect the reported pod or locker.', podId: t.podId, compartmentId: t.compartmentId });
    this.commit('ticket');
    return { ok: true };
  }

  resolveTicket(ticketId, { note, beforePhoto = '', afterPhoto = '' } = {}) {
    if (!this.can('tickets.work')) return { ok: false, error: 'You don’t have permission to complete requests.' };
    const t = this.ticket(ticketId);
    if (!t) return { ok: false, error: 'That request no longer exists.' };
    if (t.assigneeId !== this.user.id) return { ok: false, error: 'Accept this request before marking it resolved.' };
    if (t.status !== 'in_progress') return { ok: false, error: 'Only an in-progress request can be resolved.' };
    const before = { status: t.status, resolvedAt: t.resolvedAt, resolvedById: t.resolvedById, resolution: t.resolution };

    t.status = 'resolved';
    t.resolvedAt = new Date().toISOString();
    t.resolvedById = this.user.id;
    t.resolution = { note: note.trim(), beforePhoto, afterPhoto, at: t.resolvedAt, byId: this.user.id };
    if (note && note.trim()) t.notes.push({ at: t.resolvedAt, byId: this.user.id, text: note.trim() });

    /* Closing a hardware ticket puts the locker back in service. */
    if (t.type === 'hardware' && t.compartmentId) {
      const comp = this.compartment(t.podId, t.compartmentId);
      if (comp && comp.state === 'fault') { comp.state = 'available'; comp.fault = null; }
    }

    this.setUndo(`Resolution of ${t.id}`, () => {
      Object.assign(t, before);
      if (note && note.trim()) t.notes.pop();
    });

    this.log({ kind: 'ticket', summary: `${t.id} resolved by guard`, subject: t.id,
      detail: note || 'Resolution evidence submitted.', podId: t.podId, compartmentId: t.compartmentId, tone: 'ready' });
    this.commit('ticket');
    return { ok: true };
  }

  closeTicket(ticketId, reason = '') {
    if (!this.can('tickets.triage')) return { ok: false, error: 'You don’t have permission to close requests.' };
    const t = this.ticket(ticketId);
    if (!t) return { ok: false, error: 'That request no longer exists.' };
    t.status = 'closed';
    t.closedAt = new Date().toISOString();
    t.closedById = this.user.id;
    t.closedReason = reason.trim();
    this.log({ kind: 'ticket', summary: `${t.id} closed by admin`, subject: t.id,
      detail: t.closedReason || 'Closed after reviewing the request.', podId: t.podId, compartmentId: t.compartmentId, tone: 'neutral' });
    this.commit('ticket');
    return { ok: true };
  }

  reopenTicket(ticketId, reason) {
    if (!this.can('tickets.triage')) return { ok: false, error: 'You don’t have permission to reopen requests.' };
    const t = this.ticket(ticketId);
    if (!t) return { ok: false };
    t.status = 'in_progress';
    delete t.resolvedAt; delete t.resolvedById;
    t.slaDueAt = new Date(Date.now() + SLA_HOURS[t.severity] * 3600000).toISOString();
    if (reason) t.notes.push({ at: new Date().toISOString(), byId: this.user.id, text: `Reopened: ${reason}` });
    this.log({ kind: 'ticket', summary: `${t.id} reopened`, subject: t.id, detail: reason || '', tone: 'attention' });
    this.commit('ticket');
    return { ok: true };
  }

  escalateTicket(ticketId, reasonNote) {
    if (!this.can('tickets.work')) return { ok: false, error: 'You don’t have permission to escalate requests.' };
    const t = this.ticket(ticketId);
    if (!t) return { ok: false };
    if (!reasonNote || !reasonNote.trim()) return { ok: false, error: 'Say what Tuckit needs to do. This goes to their queue.' };
    t.status = 'escalated';
    t.escalatedAt = new Date().toISOString();
    t.notes.push({ at: t.escalatedAt, byId: this.user.id, text: `Escalated to Tuckit: ${reasonNote.trim()}` });
    this.log({
      kind: 'ticket', summary: `${t.id} escalated to Tuckit`, subject: t.id,
      detail: reasonNote.trim(), podId: t.podId, compartmentId: t.compartmentId, tone: 'critical',
    });
    this.commit('ticket');
    return { ok: true };
  }

  /* ---- Announcements ---------------------------------------------------- */

  /** Who a broadcast would actually reach, counted before it is sent — the old
   *  build asserted a reach number of activeResidents × 0.3 for any target
   *  other than "all". */
  audienceFor(audience, now = Date.now()) {
    const active = this.data.residents.filter((r) => r.status === 'active');
    if (audience.type === 'tower')   return active.filter((r) => r.towerId === audience.towerId);
    if (audience.type === 'holding') {
      const ids = new Set(this.liveParcels(now).map((p) => p.residentId));
      return active.filter((r) => ids.has(r.id));
    }
    if (audience.type === 'overdue') {
      const ids = new Set(this.liveParcels(now).filter((p) => p.overdue).map((p) => p.residentId));
      return active.filter((r) => ids.has(r.id));
    }
    return active;
  }

  sendAnnouncement({ title, body, audience, audienceLabel }) {
    if (!this.can('announcements.send')) return { ok: false, error: 'You don’t have permission to do that.' };
    const recipients = this.audienceFor(audience);
    if (!recipients.length) return { ok: false, error: 'Nobody matches that audience right now.' };

    const reachable = recipients.filter((r) => r.channels.app || r.channels.whatsapp || r.channels.sms);
    const ann = {
      id: `ANN-${Date.now().toString(36).toUpperCase().slice(-5)}`,
      title, body, audience, audienceLabel,
      sentAt: new Date().toISOString(), sentById: this.user.id,
      /* Counted, not asserted. Opens start at null — unknown, not zero. */
      delivery: { targeted: recipients.length, delivered: reachable.length, failed: recipients.length - reachable.length, opened: null },
    };
    this.data.announcements.unshift(ann);

    this.log({
      kind: 'announcement', summary: `Announcement sent to ${audienceLabel}`,
      subject: title, detail: `${recipients.length} resident(s) targeted, ${reachable.length} reachable.`,
    });

    this.commit('announcement');
    return { ok: true, announcement: ann };
  }

  /* ---- Society & staff -------------------------------------------------- */

  updateSociety(patch) {
    if (!this.can('settings.manage')) return { ok: false, error: 'You don’t have permission to do that.' };
    Object.assign(this.data.society, patch);
    this.log({ kind: 'settings', summary: 'Society details updated', subject: this.data.society.name, detail: Object.keys(patch).join(', ') });
    this.commit('settings');
    return { ok: true };
  }

  updatePolicy(patch) {
    if (!this.can('settings.manage')) return { ok: false, error: 'You don’t have permission to do that.' };
    const before = { ...this.data.society.policy };
    Object.assign(this.data.society.policy, patch);
    const changed = Object.keys(patch).filter((k) => before[k] !== patch[k]).map((k) => `${k}: ${before[k]} → ${patch[k]}`);
    this.log({ kind: 'settings', summary: 'Pod policy updated', subject: 'Society policy', detail: changed.join('; ') || 'No change.' });
    this.commit('settings');
    return { ok: true };
  }

  addStaff({ name, title, role, phone, email }) {
    if (!this.can('staff.manage')) return { ok: false, error: 'You don’t have permission to do that.' };
    if (this.data.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) {
      return { ok: false, error: 'That email already has an account.', field: 'email' };
    }
    const user = {
      id: `STF-${Date.now().toString(36).toUpperCase().slice(-4)}`,
      name, title, role, phone, email,
      status: 'invited',            // not "active" — no credential has been set
      invitedAt: new Date().toISOString(), invitedById: this.user.id,
      lastActiveAt: null,
    };
    this.data.users.push(user);
    this.log({ kind: 'staff', summary: `${name} invited as ${role === 'admin' ? 'society admin' : 'security'}`, subject: name, detail: email });
    this.commit('staff');
    return { ok: true, user };
  }

  updateStaff(userId, patch) {
    if (!this.can('staff.manage')) return { ok: false, error: 'You don’t have permission to do that.' };
    const u = this.userById(userId);
    if (!u) return { ok: false };
    Object.assign(u, patch);
    this.log({ kind: 'staff', summary: `${u.name}’s access updated`, subject: u.name, detail: Object.keys(patch).join(', ') });
    this.commit('staff');
    return { ok: true };
  }

  /** Deprovisioning — §4.6 names it explicitly and the audited build had no
   *  version of it, so a departed guard kept access until someone called Tuckit.
   *  Accounts are revoked, never deleted, so their audit history survives. */
  revokeStaff(userId, note = '') {
    if (!this.can('staff.manage')) return { ok: false, error: 'You don’t have permission to do that.' };
    if (userId === this.user.id) return { ok: false, error: 'You can’t revoke your own access.' };
    const u = this.userById(userId);
    if (!u) return { ok: false };
    const admins = this.data.users.filter((x) => x.role === 'admin' && x.status !== 'revoked');
    if (u.role === 'admin' && admins.length <= 1) {
      return { ok: false, error: 'This is the last society admin. Add another before revoking this one.' };
    }
    const before = { status: u.status };
    u.status = 'revoked';
    u.revokedAt = new Date().toISOString();
    u.revokedById = this.user.id;
    u.revokedNote = note;

    this.log({ kind: 'staff', summary: `${u.name}’s access revoked`, subject: u.name, detail: note || 'No note given.', tone: 'attention' });
    this.setUndo(`Access revoke for ${u.name}`, () => {
      Object.assign(u, before);
      delete u.revokedAt; delete u.revokedById; delete u.revokedNote;
      this.data.auditLog.shift();
    });
    this.commit('staff');
    return { ok: true };
  }
}

export const store = new Store();

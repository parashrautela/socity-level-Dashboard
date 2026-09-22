/* ==========================================================================
   FLOWS — the dialogs behind every action
   ---------------------------------------------------------------------------
   This is where most of the critical audit findings are actually resolved.
   The unlock flow in particular: two steps, no pre-selected reason, a review
   screen showing what is inside before the door opens, and an explicit record
   of what happened to the parcel afterwards.
   ========================================================================== */

import { store } from '../store.js';
import { html, raw, esc, icon, $, $$ } from '../lib/dom.js';
import { ago, duration, dateTime, dayLong, parseCSVLine, timeOnly } from '../lib/format.js';
import { UNLOCK_REASONS, REJECT_REASONS, DEACTIVATE_REASONS } from '../data/seed.js';
import { openModal, openDrawer, closeDrawer, confirmAction, closeModal } from './modal.js';
import { pill, btn, table, empty, kv, activityFeed, LOCKER_STATE, TICKET_STATUS, SEVERITY } from './components.js';

let toast = () => {};
let navigate = () => {};
export function wireFlows({ onToast, onNavigate }) { toast = onToast; navigate = onNavigate; }

/* ==========================================================================
   1. REMOTE UNLOCK
   ---------------------------------------------------------------------------
   Audited defects fixed here:
     · No compartment was pre-selected as "A01 — AVAILABLE"; the most likely
       accidental unlock was an empty locker, the second most likely the wrong
       one. Nothing is selected until the operator chooses.
     · The "compulsory" reason code was a <select> with the first option
       already chosen, so it could be skipped without being read. It is now a
       radio list with no default, and the form will not advance without one.
     · The door opened immediately with no confirmation and nothing showing
       what was inside. There is now a review step naming the parcel, the
       resident and how long it has been there.
     · The operator records what actually happened to the parcel, so the log
       says whether it was handed over or left in place.
   ========================================================================== */

export function openUnlockFlow({ podId = null, compartmentId = null } = {}) {
  if (!store.can('pods.unlock')) return toast('You don’t have permission to open lockers.', 'error');

  const state = { podId: podId || store.data.pods[0].id, compId: compartmentId, reason: null, note: '', outcome: 'handed_over' };

  const ctx = openModal({
    title: 'Open a locker',
    sub: 'This opens a physical door. It’s recorded against your name.',
    body: stepChoose(state),
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="submit" class="btn btn--primary">Continue</button>`,
    onSubmit: (values, c) => {
      state.podId = values.pod;
      state.compId = values.compartment;
      state.reason = values.reason || null;
      state.note = values.note || '';

      /* Both problems are shown at once rather than one per attempt. */
      let bad = false;
      if (!state.compId) { c.error('compartment', 'Choose which locker to open.'); bad = true; }
      if (!state.reason) { c.error('reason', 'Choose a reason. It goes into the permanent record for this locker.'); bad = true; }
      if (bad) return false;

      showReview(c, state);
      return false;
    },
    onMount: (c) => bindUnlockPodChange(c, state),
  });

  return ctx;
}

function bindUnlockPodChange(ctx, state) {
  const sel = $('#unlockPod', ctx.dialog);
  if (!sel) return;
  sel.addEventListener('change', () => {
    state.podId = sel.value;
    state.compId = null;
    $('#unlockCompartmentWrap', ctx.dialog).innerHTML = compartmentOptions(state);
  });
}

function stepChoose(state) {
  const pods = store.data.pods;
  return html`
    <div class="field" data-field="pod">
      <label class="field__label" for="unlockPod">Which pod</label>
      <select class="select" id="unlockPod" name="pod">
        ${raw(pods.map((p) => {
          const s = store.podStatus(p);
          return `<option value="${esc(p.id)}"${p.id === state.podId ? ' selected' : ''}>
            ${esc(p.name)}${s.key !== 'online' ? ` — ${esc(s.label.toLowerCase())}` : ''}</option>`;
        }).join(''))}
      </select>
    </div>

    <div class="field" data-field="compartment">
      <label class="field__label" for="unlockCompartment">Which locker</label>
      <div id="unlockCompartmentWrap">${raw(compartmentOptions(state))}</div>
      <span class="field__error"></span>
    </div>

    <div class="field" data-field="reason">
      <span class="field__label">Why are you opening it?</span>
      <span class="field__hint">Recorded permanently, with your name and the time.</span>
      <div class="radio-list" style="margin-top:6px">
        ${raw(UNLOCK_REASONS.map((r) => `
          <label class="radio-list__item">
            <input type="radio" name="reason" value="${esc(r.code)}">
            <span><span class="radio-list__label">${esc(r.label)}</span>
            <span class="radio-list__note">${esc(r.note)}</span></span>
          </label>`).join(''))}
      </div>
      <span class="field__error"></span>
    </div>

    <div class="field" data-field="note">
      <label class="field__label" for="unlockNote">Anything worth noting <span class="t-meta">(optional)</span></label>
      <input type="text" class="input" id="unlockNote" name="note"
             placeholder="e.g. gate pass checked at the desk, resident’s brother collecting"
             maxlength="140">
      <span class="field__hint">Don’t put ID card or Aadhaar numbers here — this log is visible to every staff account.</span>
    </div>`;
}

function compartmentOptions(state) {
  const pod = store.pod(state.podId);
  const views = pod.compartments.map((c) => store.compartmentView(pod, c));
  return `
    <select class="select" id="unlockCompartment" name="compartment" required>
      <option value="" ${state.compId ? '' : 'selected'} disabled>Choose a locker…</option>
      ${views.map((v) => `<option value="${esc(v.id)}"${v.id === state.compId ? ' selected' : ''}>
        ${esc(v.id)} · ${esc(v.size)} · ${esc(v.parcel ? `${v.parcel.residentName} (${v.parcel.flat})` : v.label)}
      </option>`).join('')}
    </select>`;
}

function showReview(ctx, state) {
  const pod = store.pod(state.podId);
  const comp = store.compartment(state.podId, state.compId);
  const view = store.compartmentView(pod, comp);
  const reason = UNLOCK_REASONS.find((r) => r.code === state.reason);
  const parcel = view.parcel;

  ctx.setTitle('Check before you open it', 'The door will unlock as soon as you confirm.');

  ctx.setBody(html`
    <div class="banner banner--attention" style="margin-bottom:var(--s-4)">
      <div class="banner__body">
        ${raw(icon('unlock', 16))}
        <div class="banner__text">
          <b>Locker ${view.id} at ${pod.name} will open now.</b>
          It stays open until someone shuts it. If nobody is standing at the pod, don’t do this yet.
        </div>
      </div>
    </div>

    ${parcel ? html`
      <div class="tile-box" style="margin-bottom:var(--s-4)">
        <span class="t-label">What’s inside</span>
        ${kv([
          { label: 'Belongs to', value: `${parcel.residentName} · ${parcel.flat}` },
          { label: 'Parcel', value: parcel.id, note: `${parcel.courier}${parcel.agentVerified ? '' : ' — unregistered courier'}` },
          { label: 'In the pod', value: duration(view.ageHours), note: `Dropped ${dateTime(parcel.droppedAt)}` },
          { label: 'Reminders sent', value: String(parcel.reminders.length) },
        ])}
        ${parcel.hold ? raw(`<p class="t-sub" style="margin-top:var(--s-3)">
          <b>The resident asked not to be chased</b> until ${esc(dayLong(parcel.hold.until))}${parcel.hold.note ? ` — “${esc(parcel.hold.note)}”` : ''}.
        </p>`) : ''}
      </div>

      <div class="field" data-field="outcome">
        <span class="field__label">What are you doing with the parcel?</span>
        <div class="radio-list" style="margin-top:6px">
          <label class="radio-list__item">
            <input type="radio" name="outcome" value="handed_over" checked>
            <span><span class="radio-list__label">Handing it over now</span>
            <span class="radio-list__note">The locker goes back into the free pool and the parcel is marked collected.</span></span>
          </label>
          <label class="radio-list__item">
            <input type="radio" name="outcome" value="left_in_place">
            <span><span class="radio-list__label">Leaving it in the locker</span>
            <span class="radio-list__note">Opening to check on it. The parcel stays assigned and keeps ageing.</span></span>
          </label>
        </div>
      </div>
    ` : html`
      <div class="tile-box" style="margin-bottom:var(--s-4)">
        <span class="t-label">What’s inside</span>
        <p class="t-body" style="margin-top:4px">Nothing — this locker is ${view.label.toLowerCase()}.</p>
      </div>`}

    <div class="tile-box">
      <span class="t-label">Going into the record</span>
      ${kv([
        { label: 'Opened by', value: `${store.user.name}`, note: store.user.title },
        { label: 'Reason', value: reason.label },
        ...(state.note ? [{ label: 'Note', value: state.note }] : []),
      ])}
    </div>

    ${parcel ? raw(`<p class="t-sub" style="margin-top:var(--s-4)">
      ${esc(parcel.residentName)} will be told their locker was opened by society staff.
    </p>`) : ''}`);

  ctx.setFooter(`
    <button type="button" class="btn btn--secondary" data-back>Back</button>
    <button type="button" class="btn btn--primary" data-go>${icon('unlock', 14)}<span>Open locker ${esc(view.id)}</span></button>`);

  $('[data-back]', ctx.dialog).addEventListener('click', () => {
    ctx.close();
    openUnlockFlow({ podId: state.podId, compartmentId: state.compId });
  });

  $('[data-go]', ctx.dialog).addEventListener('click', (ev) => {
    const outcomeEl = $('input[name="outcome"]:checked', ctx.dialog);
    const outcome = outcomeEl ? outcomeEl.value : 'handed_over';
    const goBtn = ev.currentTarget;
    goBtn.disabled = true;
    goBtn.innerHTML = '<span>Sending to the pod…</span>';

    setTimeout(() => {
      const res = store.unlockCompartment({
        podId: state.podId, compartmentId: state.compId,
        reasonCode: state.reason, note: state.note, outcome,
      });
      ctx.close();
      if (!res.ok) return toast(res.error, 'error');
      toast(parcel
        ? `Locker ${state.compId} is open. ${outcome === 'left_in_place' ? 'Parcel left in place.' : `${parcel.residentName}’s parcel marked collected.`}`
        : `Locker ${state.compId} is open.`, 'success');
    }, 450);
  });
}

/* ==========================================================================
   2. LOCKER INSPECTION DRAWER
   ---------------------------------------------------------------------------
   The audited drawer showed OCCUPIED for a 59-hour overdue parcel, four tiles
   of sensor telemetry (two of them hardcoded constants), and offered Close /
   Raise Ops Ticket / Remote Unlock — the one action the state actually called
   for, Send Reminder, lived on a different screen.
   ========================================================================== */

export function openLockerDrawer(podId, compId) {
  const pod = store.pod(podId);
  const comp = store.compartment(podId, compId);
  if (!pod || !comp) return toast('That locker no longer exists.', 'error');

  const v = store.compartmentView(pod, comp);
  const p = v.parcel;
  const status = store.podStatus(pod);
  const history = store.activity({ query: compId, limit: 8 });

  const footer = [
    p && store.can('parcels.remind') && !v.onHold
      ? `<button type="button" class="btn btn--${v.overdue ? 'primary' : 'secondary'}" data-action="remind" data-parcel="${esc(p.id)}">${icon('bell', 14)}<span>Send reminder</span></button>` : '',
    p && store.can('parcels.remind')
      ? `<button type="button" class="btn btn--secondary" data-action="${v.onHold ? 'clear-hold' : 'open-hold'}" data-parcel="${esc(p.id)}">${esc(v.onHold ? 'Resume reminders' : 'Pause reminders')}</button>` : '',
    store.can('pods.maintenance') && comp.state !== 'fault'
      ? `<button type="button" class="btn btn--secondary" data-action="open-report-fault" data-pod="${esc(podId)}" data-comp="${esc(compId)}">Report a fault</button>` : '',
    store.can('pods.unlock')
      ? `<button type="button" class="btn btn--primary" data-action="open-unlock" data-pod="${esc(podId)}" data-comp="${esc(compId)}">${icon('unlock', 14)}<span>Open it</span></button>` : '',
  ].filter(Boolean).join('');

  openDrawer({
    title: `Locker ${v.id}`,
    sub: `${pod.name} · row ${v.row}, column ${v.col} · size ${v.size}`,
    footer,
    body: html`
      ${status.key !== 'online' ? raw(`
        <div class="banner banner--${status.key === 'offline' ? 'critical' : 'attention'}" style="margin:0">
          <div class="banner__body">${icon('wifiOff', 16)}
            <div class="banner__text"><b>${esc(pod.name)} last reported ${esc(ago(pod.lastPingAt))}.</b>
            This is the last known state, not live.</div></div>
        </div>`) : ''}

      <div class="tile-box">
        <div class="row between g-3">
          <div class="stack g-1">
            <span class="t-label">State</span>
            ${pill(v.label, v.tone, v.glyph)}
          </div>
          ${v.overdue ? raw(`<div class="stack g-1" style="text-align:right">
            <span class="t-label">Over the ${esc(String(store.data.society.policy.overdueHours))}h window by</span>
            <span class="kv__value" style="color:var(--attention)">${esc(duration(v.ageHours - store.data.society.policy.overdueHours))}</span>
          </div>`) : ''}
        </div>
      </div>

      ${p ? html`
        <div>
          <span class="t-label">The parcel</span>
          <div class="tile-box" style="margin-top:6px">
            ${kv([
              { label: 'For', value: `${p.residentName} · ${p.flat}` },
              { label: 'Parcel ID', value: p.id },
              { label: 'Dropped', value: duration(v.ageHours) + ' ago', note: dateTime(p.droppedAt) },
              {
                label: 'Dropped by',
                value: `${agentName(p.agentId)}`,
                note: p.agentVerified ? 'Registered Tuckit agent' : 'Not a registered agent — identity unverified',
              },
            ])}
          </div>
        </div>

        <div>
          <span class="t-label">Chasing</span>
          <div class="tile-box" style="margin-top:6px">
            ${p.reminders.length ? html`
              <div class="stack g-2">
                ${raw(p.reminders.map((r) => `
                  <div class="row between g-3">
                    <span class="t-body">${esc(r.by === 'system' ? 'Automatic reminder' : store.userName(r.by))} · ${esc(r.channel)}</span>
                    <span class="t-meta">${esc(ago(r.at))}</span>
                  </div>`).join(''))}
              </div>
              <p class="t-sub" style="margin-top:var(--s-3)">
                ${p.reminders.length} reminder${p.reminders.length > 1 ? 's' : ''} and it’s still here.
                ${v.overdue ? 'Worth moving it to the security desk and telling the resident where it is.' : ''}
              </p>`
              : raw('<p class="t-sub">No reminders sent yet.</p>')}
            ${v.onHold ? raw(`<hr class="divider"><p class="t-sub">
              <b>Reminders are paused</b> until ${esc(dayLong(p.hold.until))}${p.hold.note ? ` — “${esc(p.hold.note)}”` : ''}.
            </p>`) : ''}
          </div>
        </div>
      ` : comp.state === 'fault' ? html`
        <div>
          <span class="t-label">Why it’s out of service</span>
          <div class="tile-box" style="margin-top:6px;border-color:var(--critical-line);background:var(--critical-bg)">
            <p class="t-body">${comp.fault?.detail || 'Reported faulty.'}</p>
            <p class="t-meta" style="margin-top:4px">Flagged ${ago(comp.fault?.detectedAt)}. Couriers and residents are not being sent to this locker.</p>
          </div>
        </div>
      ` : html`
        <div class="tile-box">
          <p class="t-body">This locker is free and available for the next delivery.</p>
        </div>`}

      <div>
        <span class="t-label">History for this locker</span>
        <div style="margin-top:6px">${activityFeed(history, { showPod: false })}</div>
      </div>`,
  });
}

function agentName(agentId) {
  const a = store.agent(agentId);
  return a ? `${a.name} · ${a.company}${a.badge ? ` (${a.badge})` : ''}` : 'Unknown';
}

/* ==========================================================================
   3. REMINDERS & HOLDS
   ========================================================================== */

export function sendReminder(parcelId) {
  const p = store.parcel(parcelId);
  if (!p) return toast('That parcel is no longer in a locker.', 'error');
  const resident = p.residentId ? store.resident(p.residentId) : null;
  const channels = resident ? resident.channels : { app: true, whatsapp: true, sms: true };
  const available = Object.entries(channels).filter(([, on]) => on).map(([k]) => k);

  openModal({
    title: 'Send a collection reminder',
    sub: `${p.residentName} · ${p.flat} · locker ${p.compartmentId}`,
    body: html`
      <div class="field" data-field="channel">
        <span class="field__label">How should we reach them?</span>
        <div class="radio-list" style="margin-top:6px">
          ${raw(['app', 'whatsapp', 'sms'].map((ch, i) => {
            const on = available.includes(ch);
            const LABEL = { app: 'Tuckit app notification', whatsapp: 'WhatsApp', sms: 'SMS' };
            return `<label class="radio-list__item" ${on ? '' : 'style="opacity:.5"'}>
              <input type="radio" name="channel" value="${ch}" ${i === 0 && on ? 'checked' : ''} ${on ? '' : 'disabled'}>
              <span><span class="radio-list__label">${LABEL[ch]}</span>
              <span class="radio-list__note">${on ? 'Available for this resident' : 'This resident hasn’t enabled it'}</span></span>
            </label>`;
          }).join(''))}
        </div>
        <span class="field__error"></span>
      </div>
      ${p.reminders.length ? raw(`<p class="t-sub">
        ${p.reminders.length} reminder${p.reminders.length > 1 ? 's have' : ' has'} already gone out for this parcel,
        the last one ${esc(ago(p.reminders[p.reminders.length - 1].at))}.
        ${p.reminders.length >= 2 ? 'Another one probably won’t change anything — consider moving the parcel to the security desk instead.' : ''}
      </p>`) : ''}`,
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="submit" class="btn btn--primary">Send it</button>`,
    onSubmit: (v, ctx) => {
      if (!v.channel) return ctx.error('channel', 'Pick a channel.') ?? false;
      const res = store.sendReminder(parcelId, v.channel);
      if (!res.ok) { toast(res.error, 'error'); return false; }
      toast(`Reminder ${res.count} sent to ${p.residentName} over ${v.channel}.`, 'success');
      return true;
    },
  });
}

export function openHoldFlow(parcelId) {
  const p = store.parcel(parcelId);
  if (!p) return;
  openModal({
    title: 'Pause reminders',
    sub: `${p.residentName} · ${p.flat}`,
    body: html`
      <p class="t-body" style="margin-bottom:var(--s-4)">
        Use this when a resident tells you they’re away. The parcel stays in the locker but stops being
        flagged as overdue and stops triggering reminders.
      </p>
      <div class="field-row">
        <div class="field" data-field="days">
          <label class="field__label" for="holdDays">Pause for</label>
          <select class="select" id="holdDays" name="days">
            <option value="1">1 day</option>
            <option value="2">2 days</option>
            <option value="3" selected>3 days</option>
            <option value="7">A week</option>
          </select>
        </div>
      </div>
      <div class="field" data-field="note">
        <label class="field__label" for="holdNote">Why <span class="t-meta">(optional)</span></label>
        <input type="text" class="input" id="holdNote" name="note" placeholder="e.g. travelling, back Friday" maxlength="120">
      </div>`,
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="submit" class="btn btn--primary">Pause reminders</button>`,
    onSubmit: (v) => {
      store.setHold(parcelId, { days: Number(v.days), note: v.note });
      toast(`Reminders paused for ${p.residentName} for ${v.days} day(s).`, 'success');
    },
  });
}

/* ==========================================================================
   4. RESIDENT VERIFICATION
   ---------------------------------------------------------------------------
   Rejection used to be a prompt() pre-filled with "Tenancy verification
   document invalid or unreadable" — press OK and the record accuses the
   applicant of something nobody actually decided.
   ========================================================================== */

export function approveResident(reqId) {
  const req = store.data.pendingApprovals.find((r) => r.id === reqId);
  if (!req) return;
  const res = store.approveResident(reqId);
  if (!res.ok) return toast(res.error, 'error');
  toast(`${req.name} can now use the pods. ${req.flat} is linked to their account.`, 'success', { undo: true });
}

export function openRejectFlow(reqId) {
  const req = store.data.pendingApprovals.find((r) => r.id === reqId);
  if (!req) return;

  openModal({
    title: `Reject ${req.name}’s request`,
    sub: `${req.flat} · requested ${ago(req.requestedAt)}`,
    body: html`
      <p class="t-body" style="margin-bottom:var(--s-4)">
        ${req.name} will be told their request wasn’t approved and what to do next. Pick the reason that’s
        actually true — it goes on the record and they see it.
      </p>
      <div class="field" data-field="reasonCode">
        <span class="field__label">Reason</span>
        <div class="radio-list" style="margin-top:6px">
          ${raw(REJECT_REASONS.map((r) => `
            <label class="radio-list__item">
              <input type="radio" name="reasonCode" value="${esc(r.code)}">
              <span class="radio-list__label">${esc(r.label)}</span>
            </label>`).join(''))}
        </div>
        <span class="field__error"></span>
      </div>
      <div class="field" data-field="note">
        <label class="field__label" for="rejectNote">What should they do next? <span class="t-meta">(optional)</span></label>
        <textarea class="textarea" id="rejectNote" name="note" rows="2"
          placeholder="e.g. re-apply with a copy of the rental agreement showing the flat number"></textarea>
      </div>
      <p class="t-sub">You can move a rejected request back to pending if you change your mind.</p>`,
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="submit" class="btn btn--danger">Reject request</button>`,
    onSubmit: (v, ctx) => {
      if (!v.reasonCode) return ctx.error('reasonCode', 'Choose a reason so they can be told why.') ?? false;
      const res = store.rejectResident(reqId, { reasonCode: v.reasonCode, note: v.note });
      if (!res.ok) { toast(res.error, 'error'); return false; }
      toast(`${req.name}’s request for ${req.flat} was rejected.`, 'attention', { undo: true });
      return true;
    },
  });
}

/* ==========================================================================
   5. RESIDENT RECORDS
   ========================================================================== */

export function openAddResidentFlow() {
  openModal({
    title: 'Add a resident',
    sub: 'Use this only for someone you’ve already verified yourself.',
    body: html`
      <div class="banner banner--attention" style="margin-bottom:var(--s-4)">
        <div class="banner__body">${raw(icon('info', 16))}
          <div class="banner__text"><b>This skips the verification queue.</b>
          The account is created active straight away and is marked "not verified" in the directory so
          anyone reviewing it later knows it didn’t go through the usual check.</div></div>
      </div>
      ${raw(residentFields())}`,
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="submit" class="btn btn--primary">Add resident</button>`,
    onSubmit: (v, ctx) => {
      const err = validateResident(v, ctx);
      if (err) return false;
      const res = store.addResident({ name: v.name, flat: v.flat.toUpperCase(), towerId: v.flat[0].toUpperCase(), phone: v.phone, email: v.email });
      if (!res.ok) { ctx.error(res.field || 'flat', res.error); return false; }
      toast(`${v.name} added to ${v.flat.toUpperCase()}.`, 'success');
      return true;
    },
  });
}

export function openEditResidentFlow(residentId) {
  const r = store.resident(residentId);
  if (!r) return;
  openModal({
    title: `Edit ${r.name}`,
    sub: 'Correcting a typo here is better than deactivating and re-adding them — it keeps their delivery history.',
    body: raw(residentFields(r)),
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="submit" class="btn btn--primary">Save changes</button>`,
    onSubmit: (v, ctx) => {
      const err = validateResident(v, ctx);
      if (err) return false;
      const res = store.updateResident(residentId, {
        name: v.name, flat: v.flat.toUpperCase(), towerId: v.flat[0].toUpperCase(), phone: v.phone, email: v.email,
      });
      if (!res.ok) { ctx.error(res.field || 'flat', res.error); return false; }
      toast(`${v.name}’s details updated.`, 'success');
      return true;
    },
  });
}

function residentFields(r = {}) {
  return `
    <div class="field" data-field="name">
      <label class="field__label" for="resName">Full name</label>
      <input type="text" class="input" id="resName" name="name" value="${esc(r.name || '')}" placeholder="e.g. Manisha Sen" required>
      <span class="field__error"></span>
    </div>
    <div class="field-row">
      <div class="field" data-field="flat">
        <label class="field__label" for="resFlat">Flat number</label>
        <input type="text" class="input" id="resFlat" name="flat" value="${esc(r.flat || '')}" placeholder="e.g. B-402" required>
        <span class="field__hint">Tower comes from the first letter.</span>
        <span class="field__error"></span>
      </div>
      <div class="field" data-field="phone">
        <label class="field__label" for="resPhone">Phone</label>
        <input type="tel" class="input" id="resPhone" name="phone" value="${esc(r.phone || '')}" placeholder="+91 98450 00000" required>
        <span class="field__error"></span>
      </div>
    </div>
    <div class="field" data-field="email">
      <label class="field__label" for="resEmail">Email <span class="t-meta">(optional)</span></label>
      <input type="email" class="input" id="resEmail" name="email" value="${esc(r.email || '')}" placeholder="name@example.com">
      <span class="field__error"></span>
    </div>`;
}

function validateResident(v, ctx) {
  let bad = false;
  if (!v.name) { ctx.error('name', 'Enter their name.'); bad = true; }
  if (!v.flat) { ctx.error('flat', 'Enter a flat number.'); bad = true; }
  else if (!/^[A-D][- ]?\d{3,4}$/i.test(v.flat)) { ctx.error('flat', 'Use the format B-402 — tower letter, then the flat number.'); bad = true; }
  if (!v.phone) { ctx.error('phone', 'Enter a phone number.'); bad = true; }
  else if (v.phone.replace(/\D/g, '').length < 10) { ctx.error('phone', 'That doesn’t look like a full phone number.'); bad = true; }
  if (v.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) { ctx.error('email', 'That email doesn’t look right.'); bad = true; }
  return bad;
}

export function openDeactivateFlow(residentId) {
  const r = store.resident(residentId);
  if (!r) return;

  /* Blocking check first — the audited build let you deactivate a resident with
     a parcel still in a locker, orphaning it with no owner and no way to claim
     it, which is exactly the move-out case this action exists for. */
  const probe = store.deactivateResident(residentId, { reasonCode: '__probe__' });
  if (probe.blocked) {
    return openModal({
      title: `${r.name} still has a parcel in a locker`,
      form: false,
      body: html`
        <p class="t-body" style="margin-bottom:var(--s-4)">
          Deactivating now would leave ${probe.parcels.length > 1 ? 'these parcels' : 'this parcel'} with no owner —
          nobody could collect ${probe.parcels.length > 1 ? 'them' : 'it'} and nothing would chase ${probe.parcels.length > 1 ? 'them' : 'it'} up.
          Hand ${probe.parcels.length > 1 ? 'them' : 'it'} over first.
        </p>
        <div class="list-rows">
          ${raw(probe.parcels.map((p) => `
            <div class="list-row">
              <div class="list-row__main">
                <span class="list-row__badge ${p.overdue ? 'list-row__badge--attention' : ''}">${esc(p.compartmentId)}</span>
                <div class="stack g-1">
                  <span class="t-item">${esc(p.id)} · ${esc(p.courier)}</span>
                  <span class="t-meta">${esc(p.pod.name)} · ${esc(duration(p.ageHours))} in the pod</span>
                </div>
              </div>
              <button type="button" class="btn btn--secondary btn--sm" data-action="open-unlock"
                      data-pod="${esc(p.podId)}" data-comp="${esc(p.compartmentId)}">Open locker</button>
            </div>`).join(''))}
        </div>`,
      footer: `<button type="button" class="btn btn--secondary" data-close>Close</button>`,
    });
  }

  openModal({
    title: `Deactivate ${r.name}`,
    sub: `${r.flat} · with Tuckit since ${dayLong(r.joinedAt)}`,
    body: html`
      <p class="t-body" style="margin-bottom:var(--s-4)">
        They lose pod access immediately and ${r.flat} is freed for the next occupant.
        Their delivery history is kept, and you can reactivate them if this was a mistake.
      </p>
      <div class="field" data-field="reasonCode">
        <span class="field__label">Reason</span>
        <div class="radio-list" style="margin-top:6px">
          ${raw(DEACTIVATE_REASONS.map((d) => `
            <label class="radio-list__item">
              <input type="radio" name="reasonCode" value="${esc(d.code)}">
              <span class="radio-list__label">${esc(d.label)}</span>
            </label>`).join(''))}
        </div>
        <span class="field__error"></span>
      </div>
      <div class="field" data-field="note">
        <label class="field__label" for="deacNote">Note <span class="t-meta">(optional)</span></label>
        <input type="text" class="input" id="deacNote" name="note" maxlength="140" placeholder="e.g. handover done at the RWA office">
      </div>`,
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="submit" class="btn btn--danger">Deactivate</button>`,
    onSubmit: (v, ctx) => {
      if (!v.reasonCode) return ctx.error('reasonCode', 'Choose a reason.') ?? false;
      const res = store.deactivateResident(residentId, { reasonCode: v.reasonCode, note: v.note });
      if (!res.ok) { toast(res.error, 'error'); return false; }
      toast(`${r.name} deactivated. ${r.flat} is free for a new occupant.`, 'attention', { undo: true });
      return true;
    },
  });
}

/* ==========================================================================
   6. BULK IMPORT
   ---------------------------------------------------------------------------
   §4.2 frames this as a one-time onboarding tool for 200+ rows. The audited
   version was a four-line textarea pre-filled with four fake residents, no
   validation, no duplicate check, no preview and no error report — and it
   created fully-active accounts, bypassing the verification queue the same
   screen exists to enforce.
   ========================================================================== */

export function openImportFlow() {
  openModal({
    wide: true,
    title: 'Import a resident list',
    sub: 'For onboarding a whole society at once. Paste from a spreadsheet.',
    body: html`
      <div class="field" data-field="csv">
        <label class="field__label" for="csvInput">One resident per line: name, flat, phone, email</label>
        <span class="field__hint">Email is optional. A header row is fine — it’ll be skipped.</span>
        <textarea class="textarea mono" id="csvInput" name="csv" rows="9" style="font-size:var(--text-sm)"
          placeholder="Harish Kumar, A-504, +91 98450 22101, harish.k@example.com&#10;Sangeeta Sharma, B-902, +91 97110 33402"></textarea>
        <span class="field__error"></span>
      </div>`,
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="submit" class="btn btn--primary">Check the list</button>`,
    onSubmit: (v, ctx) => {
      const lines = (v.csv || '').split('\n').map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return ctx.error('csv', 'Paste at least one row.') ?? false;

      const first = parseCSVLine(lines[0]).map((c) => c.toLowerCase());
      const body = first.includes('name') && first.includes('flat') ? lines.slice(1) : lines;
      const rows = body.map((line) => {
        const [name, flat, phone, email] = parseCSVLine(line);
        return { name, flat, phone, email };
      });

      if (!rows.length) return ctx.error('csv', 'Nothing to import once the header row is removed.') ?? false;
      showImportReview(ctx, store.validateImport(rows));
      return false;
    },
  });
}

function showImportReview(ctx, validated) {
  const ok = validated.filter((r) => r.ok);
  const bad = validated.filter((r) => !r.ok);
  const warned = ok.filter((r) => r.warnings.length);

  ctx.setTitle('Check before importing', `${validated.length} rows read.`);

  ctx.setBody(html`
    <div class="grid grid--stats" style="margin-bottom:var(--s-4)">
      <div class="stat"><span class="t-label">Ready to import</span><div class="stat__value">${ok.length}</div></div>
      <div class="stat"><span class="t-label">Will be skipped</span>
        <div class="stat__value${raw(bad.length ? ' stat__value--critical' : '')}">${bad.length}</div></div>
      <div class="stat"><span class="t-label">Worth a look</span>
        <div class="stat__value${raw(warned.length ? ' stat__value--attention' : '')}">${warned.length}</div></div>
    </div>

    ${bad.length ? html`
      <h3 class="t-card" style="margin-bottom:var(--s-2)">These rows can’t be imported</h3>
      <div class="table-scroll" style="border:1px solid var(--line);border-radius:var(--r-md);margin-bottom:var(--s-5)">
        <table class="table">
          <thead><tr><th>Line</th><th>Name</th><th>Flat</th><th>What’s wrong</th></tr></thead>
          <tbody>${raw(bad.map((r) => `
            <tr><td class="cell-num">${r.line}</td><td>${esc(r.name || '—')}</td><td>${esc(r.flat || '—')}</td>
            <td class="t-sub" style="color:var(--critical)">${esc(r.errors.join('. '))}</td></tr>`).join(''))}
          </tbody>
        </table>
      </div>` : ''}

    ${ok.length ? html`
      <h3 class="t-card" style="margin-bottom:var(--s-2)">These will be imported</h3>
      <div class="table-scroll" style="border:1px solid var(--line);border-radius:var(--r-md);margin-bottom:var(--s-5)">
        <table class="table">
          <thead><tr><th>Name</th><th>Flat</th><th>Phone</th><th>Note</th></tr></thead>
          <tbody>${raw(ok.slice(0, 50).map((r) => `
            <tr><td class="cell-strong">${esc(r.name)}</td><td><span class="code">${esc(r.flat)}</span></td>
            <td class="cell-num">${esc(r.phone)}</td>
            <td class="t-sub" style="color:var(--attention)">${esc(r.warnings.join('. '))}</td></tr>`).join(''))}
          </tbody>
        </table>
      </div>
      ${ok.length > 50 ? raw(`<p class="t-sub">Showing the first 50 of ${ok.length}.</p>`) : ''}

      <div class="field" data-field="mode" style="margin-top:var(--s-4)">
        <span class="field__label">How should these accounts start?</span>
        <div class="radio-list" style="margin-top:6px">
          <label class="radio-list__item">
            <input type="radio" name="mode" value="pending" checked>
            <span><span class="radio-list__label">Send them to the verification queue</span>
            <span class="radio-list__note">You approve each one before they can receive parcels. Slower, but it’s the check the society model relies on.</span></span>
          </label>
          <label class="radio-list__item">
            <input type="radio" name="mode" value="active">
            <span><span class="radio-list__label">Activate them straight away</span>
            <span class="radio-list__note">Only if this list came from your own verified society records. They’ll be marked “not verified” in the directory.</span></span>
          </label>
        </div>
      </div>` : ''}`);

  ctx.setFooter(ok.length
    ? `<button type="button" class="btn btn--secondary" data-back>Back</button>
       <button type="button" class="btn btn--primary" data-go>Import ${ok.length} resident${ok.length === 1 ? '' : 's'}</button>`
    : `<button type="button" class="btn btn--secondary" data-back>Back and fix the list</button>`);

  const back = $('[data-back]', ctx.dialog);
  if (back) back.addEventListener('click', () => { ctx.close(); openImportFlow(); });

  const go = $('[data-go]', ctx.dialog);
  if (go) go.addEventListener('click', () => {
    const mode = $('input[name="mode"]:checked', ctx.dialog)?.value || 'pending';
    const res = store.commitImport(validated, { asPending: mode === 'pending' });
    ctx.close();
    if (!res.ok) return toast(res.error, 'error');
    toast(mode === 'pending'
      ? `${res.imported} added to the verification queue${res.skipped ? `, ${res.skipped} skipped` : ''}.`
      : `${res.imported} residents activated${res.skipped ? `, ${res.skipped} skipped` : ''}.`, 'success');
  });
}

/* ==========================================================================
   7. TICKETS
   ========================================================================== */

export function openNewTicketFlow({ pod = null, comp = null, type = 'hardware', severity = 'medium' } = {}) {
  openModal({
    title: 'Raise a ticket',
    sub: 'Hardware faults, resident complaints, or a problem with a delivery agent.',
    body: html`
      <div class="field" data-field="type">
        <label class="field__label" for="tType">What kind of problem</label>
        <select class="select" id="tType" name="type">
          ${raw([['hardware', 'A locker or pod isn’t working'],
                 ['complaint', 'A resident has a complaint'],
                 ['agent', 'A problem with a delivery agent'],
                 ['other', 'Something else']]
            .map(([k, l]) => `<option value="${k}"${k === type ? ' selected' : ''}>${esc(l)}</option>`).join(''))}
        </select>
      </div>
      <div class="field" data-field="title">
        <label class="field__label" for="tTitle">One-line summary</label>
        <input type="text" class="input" id="tTitle" name="title" maxlength="110"
               placeholder="e.g. Locker B03 door won’t shut properly" required>
        <span class="field__error"></span>
      </div>
      <div class="field-row">
        <div class="field" data-field="pod">
          <label class="field__label" for="tPod">Which pod</label>
          <select class="select" id="tPod" name="podId">
            <option value="">Not about a specific pod</option>
            ${raw(store.data.pods.map((p) => `<option value="${esc(p.id)}"${p.id === pod ? ' selected' : ''}>${esc(p.name)}</option>`).join(''))}
          </select>
        </div>
        <div class="field" data-field="compartment">
          <label class="field__label" for="tComp">Locker <span class="t-meta">(optional)</span></label>
          <input type="text" class="input" id="tComp" name="compartmentId" value="${raw(esc(comp || ''))}" placeholder="e.g. A08">
        </div>
      </div>
      <div class="field" data-field="severity">
        <span class="field__label">How urgent</span>
        <div class="radio-list" style="margin-top:6px">
          ${raw([['high', 'Urgent', 'A locker is unusable or a resident can’t get their parcel. Response target: 4 hours.'],
                 ['medium', 'Normal', 'Needs sorting but nothing is blocked right now. Response target: 24 hours.'],
                 ['low', 'Low', 'Worth recording. Response target: 3 days.']]
            .map(([k, l, n]) => `<label class="radio-list__item">
              <input type="radio" name="severity" value="${k}"${k === severity ? ' checked' : ''}>
              <span><span class="radio-list__label">${esc(l)}</span><span class="radio-list__note">${esc(n)}</span></span>
            </label>`).join(''))}
        </div>
      </div>
      <div class="field" data-field="description">
        <label class="field__label" for="tDesc">What happened</label>
        <textarea class="textarea" id="tDesc" name="description" rows="3" required
          placeholder="What you saw, when, and anything the resident or courier said."></textarea>
        <span class="field__error"></span>
      </div>`,
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="submit" class="btn btn--primary">Raise it</button>`,
    onSubmit: (v, ctx) => {
      let bad = false;
      if (!v.title) { ctx.error('title', 'Give it a one-line summary.'); bad = true; }
      if (!v.description) { ctx.error('description', 'Say what happened — whoever picks this up wasn’t there.'); bad = true; }
      if (bad) return false;
      const res = store.createTicket({
        type: v.type, title: v.title, podId: v.podId, compartmentId: v.compartmentId,
        severity: v.severity, description: v.description,
      });
      if (!res.ok) { toast(res.error, 'error'); return false; }
      toast(`Ticket ${res.ticket.id} raised.`, 'success');
      return true;
    },
  });
}

export function openTicketFlow(ticketId) {
  const t = store.ticketViews().find((x) => x.id === ticketId);
  if (!t) return toast('That ticket no longer exists.', 'error');
  const canTriage = store.can('tickets.triage');
  const canWork = store.can('tickets.work') && t.assigneeId === store.user.id;
  const guards = store.data.users.filter((u) => u.role === 'guard' && u.status !== 'revoked');

  openModal({
    wide: true,
    form: false,
    title: t.title,
    sub: `${t.id} · ${t.typeLabel} · reported by ${t.raisedByName} ${ago(t.raisedAt)}`,
    body: html`
      <div class="row g-2 wrap" style="margin-bottom:var(--s-4)">
        ${pill(TICKET_STATUS[t.status].label, TICKET_STATUS[t.status].tone)}
        ${pill(SEVERITY[t.severity].label, SEVERITY[t.severity].tone)}
        ${t.breached ? pill('Past response target', 'critical', '!') : ''}
        ${t.pod ? raw(`<span class="t-meta">${esc(t.pod.name)}${t.compartmentId ? ` · ${esc(t.compartmentId)}` : ''}</span>`) : ''}
      </div>

      <p class="t-body" style="margin-bottom:var(--s-5)">${t.description}</p>

      ${canTriage && t.status === 'open' ? html`
        <div class="field" data-field="assignee">
          <label class="field__label" for="tAssignee">Send this request to a guard</label>
          <span class="field__hint">The guard receives a task notification with the pod, locker and resident report.</span>
          <select class="select" id="tAssignee">
            <option value="">Choose a guard</option>
            ${raw(guards.map((u) => `<option value="${esc(u.id)}">${esc(u.name)} — ${esc(u.title)}</option>`).join(''))}
          </select>
          <span class="field__error"></span>
        </div>` : ''}

      ${t.assigneeName ? html`<div class="tile-box" style="margin-bottom:var(--s-5)">
        <span class="t-label">Task owner</span>
        <p class="t-body" style="margin-top:4px"><b>${t.assigneeName}</b>${t.acceptedAt ? ` accepted ${ago(t.acceptedAt)}` : ' has not accepted this task yet.'}</p>
      </div>` : ''}

      ${t.resolution ? html`<div class="resolution-evidence" style="margin-bottom:var(--s-5)">
        <span class="t-label">Guard resolution evidence</span>
        <p class="t-body" style="margin-top:4px">${t.resolution.note || 'No resolution note added.'}</p>
        <p class="t-meta" style="margin-top:6px">Before: ${t.resolution.beforePhoto || 'not attached'} · After: ${t.resolution.afterPhoto || 'not attached'}</p>
      </div>` : ''}

      <div>
        <span class="t-label">Notes</span>
        <div class="stack g-3" style="margin-top:var(--s-2)">
          ${t.notes.length ? raw(t.notes.map((n) => `
            <div class="tile-box">
              <p class="t-body">${esc(n.text)}</p>
              <p class="t-meta" style="margin-top:4px">${esc(store.userName(n.byId))} · ${esc(dateTime(n.at))}</p>
            </div>`).join(''))
            : raw('<p class="t-sub">No notes yet.</p>')}
        </div>
        ${(canTriage || canWork) && t.status !== 'closed' ? html`<div class="field" style="margin-top:var(--s-3)">
          <label class="sr-only" for="tNote">Add a note</label>
          <textarea class="textarea" id="tNote" rows="2" placeholder="Add a note — what you found, who you called, when the engineer is due"></textarea>
          <div class="row" style="justify-content:flex-end;margin-top:6px">
            <button type="button" class="btn btn--secondary btn--sm" data-add-note>Add note</button>
          </div>
        </div>` : ''}
      </div>`,
    footer: requestFooter(t, { canTriage, canWork }),
    onMount: (ctx) => {
      const noteBox = $('#tNote', ctx.dialog);
      const addNote = $('[data-add-note]', ctx.dialog);
      if (addNote) addNote.addEventListener('click', () => {
        if (!noteBox.value.trim()) return;
        store.addTicketNote(ticketId, noteBox.value);
        ctx.close();
        openTicketFlow(ticketId);
      });

      const sendToGuard = $('[data-send-to-guard]', ctx.dialog);
      if (sendToGuard) sendToGuard.addEventListener('click', () => {
        const assignee = $('#tAssignee', ctx.dialog);
        if (!assignee.value) return toast('Choose the guard who should handle this request.', 'attention');
        const res = store.assignTicket(ticketId, assignee.value);
        if (!res.ok) return toast(res.error, 'error');
        ctx.close();
        toast(`Request sent to ${store.userName(assignee.value)}.`, 'success');
      });

      const accept = $('[data-accept]', ctx.dialog);
      if (accept) accept.addEventListener('click', () => {
        const res = store.acceptTicket(ticketId);
        if (!res.ok) return toast(res.error, 'error');
        ctx.close();
        toast('Task accepted. Head to the pod and record what you find.', 'success');
      });

      const resolve = $('[data-resolve]', ctx.dialog);
      if (resolve) resolve.addEventListener('click', () => { ctx.close(); openResolveRequestFlow(ticketId); });

      const escalate = $('[data-escalate]', ctx.dialog);
      if (escalate) escalate.addEventListener('click', () => {
        ctx.close();
        openEscalateFlow(ticketId);
      });

      const closeRequest = $('[data-close-request]', ctx.dialog);
      if (closeRequest) closeRequest.addEventListener('click', () => { ctx.close(); openCloseRequestFlow(ticketId); });

      const reopen = $('[data-reopen]', ctx.dialog);
      if (reopen) reopen.addEventListener('click', () => {
        ctx.close();
        openModal({
          title: `Reopen ${t.id}`,
          body: `<div class="field" data-field="reason">
            <label class="field__label" for="reopenWhy">Why is it being reopened?</label>
            <textarea class="textarea" id="reopenWhy" name="reason" rows="2" required
              placeholder="e.g. the locker jammed again two days after the engineer visit"></textarea>
            <span class="field__error"></span></div>`,
          footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
                   <button type="submit" class="btn btn--primary">Reopen</button>`,
          onSubmit: (v, c) => {
            if (!v.reason) return c.error('reason', 'Say what went wrong again.') ?? false;
            store.reopenTicket(ticketId, v.reason);
            toast(`${t.id} reopened. Response target reset.`, 'attention');
            return true;
          },
        });
      });
    },
  });
}

function requestFooter(t, { canTriage, canWork }) {
  const actions = [];
  if (canTriage && t.status === 'open') actions.push('<button type="button" class="btn btn--primary" data-send-to-guard>Send to guard</button>');
  if (canWork && t.status === 'assigned') actions.push('<button type="button" class="btn btn--primary" data-accept>Accept task</button>');
  if (canWork && t.status === 'in_progress') {
    actions.push('<button type="button" class="btn btn--secondary" data-escalate>Escalate to Tuckit</button>');
    actions.push('<button type="button" class="btn btn--primary" data-resolve>Submit resolution</button>');
  }
  if (canTriage && t.status === 'resolved') actions.push('<button type="button" class="btn btn--primary" data-close-request>Close request</button>');
  if (canTriage && t.status === 'open') actions.push('<button type="button" class="btn btn--secondary" data-close-request>Close as not actionable</button>');
  if (canTriage && t.status === 'resolved') actions.push('<button type="button" class="btn btn--secondary" data-reopen>Reopen</button>');
  return `<button type="button" class="btn btn--secondary" data-close>Back</button>${actions.join('')}`;
}

export function openResolveRequestFlow(ticketId) {
  const t = store.ticket(ticketId);
  if (!t) return toast('That request no longer exists.', 'error');
  openModal({
    title: `Resolve ${t.id}`,
    sub: 'Add what you did and attach evidence before submitting the task.',
    body: html`
      <div class="banner banner--attention" style="margin-bottom:var(--s-4)">
        <div class="banner__body">${raw(icon('alert', 16))}<div class="banner__text"><b>Photo evidence is required.</b> Capture the problem and the result so the admin can verify the work.</div></div>
      </div>
      <div class="field" data-field="beforePhoto"><label class="field__label" for="beforePhoto">Photo before fixing</label><input class="input" id="beforePhoto" type="file" accept="image/*" required><span class="field__error"></span></div>
      <div class="field" data-field="note"><label class="field__label" for="resolutionNote">What did you find and do?</label><textarea class="textarea" id="resolutionNote" name="note" rows="4" required placeholder="e.g. Removed a stuck label from the latch, tested the door twice, and confirmed it opens and shuts properly."></textarea><span class="field__error"></span></div>
      <div class="field" data-field="afterPhoto"><label class="field__label" for="afterPhoto">Photo after fixing</label><input class="input" id="afterPhoto" type="file" accept="image/*" required><span class="field__error"></span><span class="field__hint">This demo records the selected file names. A production build would upload the photos securely.</span></div>`,
    footer: '<button type="button" class="btn btn--secondary" data-close>Cancel</button><button type="submit" class="btn btn--primary">Mark resolved</button>',
    onSubmit: (v, ctx) => {
      const before = $('#beforePhoto', ctx.dialog).files?.[0];
      const after = $('#afterPhoto', ctx.dialog).files?.[0];
      let bad = false;
      if (!before) { ctx.error('beforePhoto', 'Attach a photo of the issue before fixing it.'); bad = true; }
      if (!v.note?.trim()) { ctx.error('note', 'Explain what you found and what you did.'); bad = true; }
      if (!after) { ctx.error('afterPhoto', 'Attach a photo showing the result.'); bad = true; }
      if (bad) return false;
      const res = store.resolveTicket(ticketId, { note: v.note, beforePhoto: before.name, afterPhoto: after.name });
      if (!res.ok) { toast(res.error, 'error'); return false; }
      toast(`${t.id} marked resolved. The admin can now review the evidence.`, 'success');
      return true;
    },
  });
}

export function openCloseRequestFlow(ticketId) {
  const t = store.ticket(ticketId);
  if (!t) return toast('That request no longer exists.', 'error');
  const resolved = t.status === 'resolved';
  openModal({
    title: resolved ? `Close ${t.id}` : `Close ${t.id} as not actionable`,
    sub: resolved ? 'The guard has submitted evidence. Close this request when you are satisfied the issue is complete.' : 'This keeps the request in the history with a clear reason; it never simply disappears.',
    body: html`
      <div class="field" data-field="reason">
        <label class="field__label" for="closeReason">Reason for closing</label>
        <select class="select" id="closeReason" name="reason" required>
          <option value="">Choose a reason</option>
          ${resolved ? '<option value="Guard resolution verified">Guard resolution verified</option>' : ''}
          <option value="Already fixed">Already fixed</option>
          <option value="Duplicate request">Duplicate request</option>
          <option value="No pod action required">No pod action required</option>
          <option value="Invalid request">Invalid request</option>
          <option value="Other">Other</option>
        </select>
        <span class="field__error"></span>
      </div>
      <div class="field" data-field="note"><label class="field__label" for="closeNote">Note <span class="t-meta">(optional)</span></label><textarea class="textarea" id="closeNote" name="note" rows="3" placeholder="Add useful context for the resident or future admin."></textarea></div>`,
    footer: '<button type="button" class="btn btn--secondary" data-close>Cancel</button><button type="submit" class="btn btn--primary">Close request</button>',
    onSubmit: (v, ctx) => {
      if (!v.reason) return ctx.error('reason', 'Choose why this request is being closed.') ?? false;
      const res = store.closeTicket(ticketId, [v.reason, v.note?.trim()].filter(Boolean).join(' — '));
      if (!res.ok) { toast(res.error, 'error'); return false; }
      toast(`${t.id} closed.`, 'success');
      return true;
    },
  });
}

function openEscalateFlow(ticketId) {
  const t = store.ticket(ticketId);
  openModal({
    title: `Send ${t.id} to Tuckit`,
    sub: 'For anything the society can’t fix itself — hardware replacement, firmware, connectivity.',
    body: html`
      <p class="t-body" style="margin-bottom:var(--s-4)">
        This goes to Tuckit’s field engineering queue with the full ticket history attached.
        Tell them what you’ve already tried, so they don’t repeat it.
      </p>
      <div class="field" data-field="note">
        <label class="field__label" for="escNote">What do you need Tuckit to do?</label>
        <textarea class="textarea" id="escNote" name="note" rows="3" required
          placeholder="e.g. lock mechanism on A10 needs replacing — the reset procedure has been tried twice and it fails again within a day"></textarea>
        <span class="field__error"></span>
      </div>`,
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="submit" class="btn btn--primary">Send to Tuckit</button>`,
    onSubmit: (v, ctx) => {
      if (!v.note) return ctx.error('note', 'Say what Tuckit needs to do. This is the only thing their engineer will read.') ?? false;
      const res = store.escalateTicket(ticketId, v.note);
      if (!res.ok) { ctx.error('note', res.error); return false; }
      toast(`${t.id} sent to Tuckit’s engineering queue.`, 'success');
      return true;
    },
  });
}

export function openReportFaultFlow(podId, compId) {
  closeDrawer();
  openModal({
    title: `Report locker ${compId} as faulty`,
    sub: 'It comes out of service immediately, so nothing new gets delivered into it.',
    body: html`
      <div class="field" data-field="detail">
        <label class="field__label" for="faultWhat">What’s wrong with it?</label>
        <textarea class="textarea" id="faultWhat" name="detail" rows="3" required
          placeholder="e.g. door doesn’t latch — it springs back open when you push it shut"></textarea>
        <span class="field__error"></span>
      </div>
      <p class="t-sub">This also raises an urgent ticket so it doesn’t get forgotten.</p>`,
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="submit" class="btn btn--danger">Take it out of service</button>`,
    onSubmit: (v, ctx) => {
      if (!v.detail) return ctx.error('detail', 'Describe the problem — an engineer will read this.') ?? false;
      const res = store.reportFault({ podId, compartmentId: compId, detail: v.detail });
      if (!res.ok) { toast(res.error, 'error'); return false; }
      toast(`Locker ${compId} is out of service. Ticket ${res.ticket.id} raised.`, 'attention');
      return true;
    },
  });
}

/* ==========================================================================
   8. ANNOUNCEMENTS
   ---------------------------------------------------------------------------
   Compose, then see exactly who it reaches, then send. The audited build fired
   to 284 people from a single click with no preview and no confirmation.
   ========================================================================== */

export function openAnnounceFlow() {
  const state = { title: '', body: '', audience: { type: 'all' }, label: 'All residents' };

  openModal({
    wide: true,
    title: 'Write an announcement',
    sub: 'Goes to residents’ Tuckit app, with WhatsApp and SMS as fallbacks.',
    body: html`
      <div class="field" data-field="title">
        <label class="field__label" for="annTitle">Subject</label>
        <input type="text" class="input" id="annTitle" name="title" maxlength="80" required
               placeholder="e.g. Pod A servicing on Friday, 11am to 1pm">
        <span class="field__hint">This is all most people will read. Put the what and the when in it.</span>
        <span class="field__error"></span>
      </div>
      <div class="field" data-field="audience">
        <label class="field__label" for="annAudience">Who should get it</label>
        <select class="select" id="annAudience" name="audience">
          <option value="all">Everyone with an active account</option>
          ${raw(store.data.society.towers.map((t) => `<option value="tower:${esc(t.id)}">${esc(t.name)} (${esc(t.alias)}) only</option>`).join(''))}
          <option value="holding">Only people with a parcel in a locker right now</option>
          <option value="overdue">Only people whose parcel is overdue</option>
        </select>
        <span class="field__hint" id="annReach"></span>
      </div>
      <div class="field" data-field="body">
        <label class="field__label" for="annBody">Message</label>
        <textarea class="textarea" id="annBody" name="body" rows="5" required maxlength="600"
          placeholder="Say what’s happening, when, and what residents should do differently."></textarea>
        <span class="field__hint"><span id="annCount">0</span> / 600 characters</span>
        <span class="field__error"></span>
      </div>`,
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="submit" class="btn btn--primary">Preview and send</button>`,
    onMount: (ctx) => {
      const sel = $('#annAudience', ctx.dialog);
      const reach = $('#annReach', ctx.dialog);
      const bodyEl = $('#annBody', ctx.dialog);
      const count = $('#annCount', ctx.dialog);

      const updateReach = () => {
        const a = parseAudience(sel.value);
        const people = store.audienceFor(a.audience);
        reach.textContent = people.length
          ? `${people.length} resident${people.length === 1 ? '' : 's'} match right now.`
          : 'Nobody matches this right now — the announcement can’t be sent.';
      };
      sel.addEventListener('change', updateReach);
      updateReach();

      bodyEl.addEventListener('input', () => { count.textContent = String(bodyEl.value.length); });
    },
    onSubmit: (v, ctx) => {
      let bad = false;
      if (!v.title) { ctx.error('title', 'Give it a subject.'); bad = true; }
      if (!v.body) { ctx.error('body', 'Write the message.'); bad = true; }
      if (bad) return false;

      const a = parseAudience(v.audience);
      Object.assign(state, { title: v.title, body: v.body, audience: a.audience, label: a.label });
      showAnnouncePreview(ctx, state);
      return false;
    },
  });
}

function parseAudience(value) {
  if (value.startsWith('tower:')) {
    const id = value.split(':')[1];
    const t = store.data.society.towers.find((x) => x.id === id);
    return { audience: { type: 'tower', towerId: id }, label: `${t.name} (${t.alias})` };
  }
  if (value === 'holding') return { audience: { type: 'holding' }, label: 'Residents with a parcel in a locker' };
  if (value === 'overdue') return { audience: { type: 'overdue' }, label: 'Residents with an overdue parcel' };
  return { audience: { type: 'all' }, label: 'All residents' };
}

function showAnnouncePreview(ctx, state) {
  const people = store.audienceFor(state.audience);
  const reachable = people.filter((r) => r.channels.app || r.channels.whatsapp || r.channels.sms);
  const unreachable = people.length - reachable.length;

  ctx.setTitle('Check before sending', 'You can’t unsend this.');
  ctx.setBody(html`
    <div class="tile-box" style="margin-bottom:var(--s-4)">
      <span class="t-label">How it will look on a phone</span>
      <div class="card" style="margin-top:var(--s-2);padding:var(--s-4)">
        <p class="t-item" style="margin-bottom:4px">${state.title}</p>
        <p class="t-body" style="white-space:pre-wrap">${state.body}</p>
        <p class="t-meta" style="margin-top:var(--s-3)">Greenwood Palms Heights RWA · just now</p>
      </div>
    </div>

    ${kv([
      { label: 'Going to', value: state.label },
      { label: 'Residents matched', value: String(people.length) },
      { label: 'Reachable', value: String(reachable.length), note: unreachable ? `${unreachable} have no working channel` : 'everyone has a working channel' },
      { label: 'Sent by', value: store.user.name, note: store.user.title },
    ])}

    ${unreachable ? raw(`<p class="t-sub" style="margin-top:var(--s-4)">
      ${unreachable} resident(s) won’t receive this — no app, WhatsApp or SMS on file. Worth a notice board too.
    </p>`) : ''}`);

  ctx.setFooter(`
    <button type="button" class="btn btn--secondary" data-back>Back and edit</button>
    <button type="button" class="btn btn--primary" data-send>Send to ${people.length} resident${people.length === 1 ? '' : 's'}</button>`);

  $('[data-back]', ctx.dialog).addEventListener('click', () => { ctx.close(); openAnnounceFlow(); });
  $('[data-send]', ctx.dialog).addEventListener('click', () => {
    const res = store.sendAnnouncement({ title: state.title, body: state.body, audience: state.audience, audienceLabel: state.label });
    ctx.close();
    if (!res.ok) return toast(res.error, 'error');
    toast(`Sent to ${res.announcement.delivery.delivered} of ${res.announcement.delivery.targeted} residents.`, 'success');
  });
}

/* ==========================================================================
   9. SOCIETY, POLICY, STAFF
   ========================================================================== */

export function openEditSocietyFlow() {
  const s = store.data.society;
  openModal({
    title: 'Edit society details',
    body: html`
      <div class="field" data-field="name">
        <label class="field__label" for="socName">Society name</label>
        <input type="text" class="input" id="socName" name="name" value="${raw(esc(s.name))}" required>
        <span class="field__error"></span>
      </div>
      <div class="field" data-field="address">
        <label class="field__label" for="socAddr">Address</label>
        <input type="text" class="input" id="socAddr" name="address" value="${raw(esc(s.address))}" required>
        <span class="field__hint">Couriers see this on delivery labels.</span>
        <span class="field__error"></span>
      </div>
      <div class="field-row">
        <div class="field" data-field="contactPerson">
          <label class="field__label" for="socContact">Main contact</label>
          <input type="text" class="input" id="socContact" name="contactPerson" value="${raw(esc(s.contactPerson))}" required>
        </div>
        <div class="field" data-field="contactRole">
          <label class="field__label" for="socRole">Their role</label>
          <input type="text" class="input" id="socRole" name="contactRole" value="${raw(esc(s.contactRole))}">
        </div>
      </div>
      <div class="field-row">
        <div class="field" data-field="contactPhone">
          <label class="field__label" for="socPhone">Phone</label>
          <input type="tel" class="input" id="socPhone" name="contactPhone" value="${raw(esc(s.contactPhone))}" required>
        </div>
        <div class="field" data-field="contactEmail">
          <label class="field__label" for="socEmail">Email</label>
          <input type="email" class="input" id="socEmail" name="contactEmail" value="${raw(esc(s.contactEmail))}" required>
        </div>
      </div>`,
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="submit" class="btn btn--primary">Save</button>`,
    onSubmit: (v, ctx) => {
      if (!v.name) return ctx.error('name', 'The society needs a name.') ?? false;
      store.updateSociety(v);
      toast('Society details updated.', 'success');
    },
  });
}

export function openEditPolicyFlow() {
  const p = store.data.society.policy;
  openModal({
    title: 'Pod rules',
    sub: 'These decide when residents get chased and what the dashboard flags as overdue.',
    body: html`
      <div class="field-row">
        <div class="field" data-field="reminderAfterHours">
          <label class="field__label" for="polRemind">First reminder after</label>
          <select class="select" id="polRemind" name="reminderAfterHours">
            ${raw([6, 12, 24, 36].map((h) => `<option value="${h}"${h === p.reminderAfterHours ? ' selected' : ''}>${h} hours</option>`).join(''))}
          </select>
        </div>
        <div class="field" data-field="overdueHours">
          <label class="field__label" for="polOverdue">Counts as overdue after</label>
          <select class="select" id="polOverdue" name="overdueHours">
            ${raw([24, 36, 48, 72, 96].map((h) => `<option value="${h}"${h === p.overdueHours ? ' selected' : ''}>${h} hours</option>`).join(''))}
          </select>
          <span class="field__error"></span>
        </div>
      </div>
      <div class="field-row">
        <div class="field" data-field="quietHoursStart">
          <label class="field__label" for="polQs">No reminders from</label>
          <input type="time" class="input" id="polQs" name="quietHoursStart" value="${raw(esc(p.quietHoursStart))}">
        </div>
        <div class="field" data-field="quietHoursEnd">
          <label class="field__label" for="polQe">…until</label>
          <input type="time" class="input" id="polQe" name="quietHoursEnd" value="${raw(esc(p.quietHoursEnd))}">
        </div>
      </div>
      <div class="tile-box">
        <p class="t-sub" id="polPreview"></p>
      </div>`,
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="submit" class="btn btn--primary">Save rules</button>`,
    onMount: (ctx) => {
      const sel = $('#polOverdue', ctx.dialog);
      const preview = $('#polPreview', ctx.dialog);
      const update = () => {
        const h = Number(sel.value);
        const n = store.liveParcels().filter((x) => !x.onHold && x.ageHours >= h).length;
        preview.textContent = `At ${h} hours, ${n} parcel${n === 1 ? '' : 's'} in the pods right now would be flagged as overdue.`;
      };
      sel.addEventListener('change', update);
      update();
    },
    onSubmit: (v, ctx) => {
      const overdue = Number(v.overdueHours);
      const remind = Number(v.reminderAfterHours);
      if (remind >= overdue) return ctx.error('overdueHours', 'The overdue threshold has to be later than the first reminder.') ?? false;
      store.updatePolicy({
        overdueHours: overdue,
        reminderAfterHours: remind,
        quietHoursStart: v.quietHoursStart,
        quietHoursEnd: v.quietHoursEnd,
      });
      toast('Pod rules updated. The dashboard is now flagging against the new threshold.', 'success');
    },
  });
}

export function openAddStaffFlow() {
  openModal({
    title: 'Invite someone',
    sub: 'They’ll get an email to set their own password. Nobody else can see it, including you.',
    body: html`
      ${raw(staffFields())}
      <div class="field" data-field="role">
        <span class="field__label">What should they be able to do?</span>
        <div class="radio-list" style="margin-top:6px">
          <label class="radio-list__item">
            <input type="radio" name="role" value="guard" checked>
            <span><span class="radio-list__label">Security</span>
            <span class="radio-list__note">Pod and locker status, opening lockers with a recorded reason, reminders, raising tickets. No resident directory, no settings.</span></span>
          </label>
          <label class="radio-list__item">
            <input type="radio" name="role" value="admin">
            <span><span class="radio-list__label">Society admin</span>
            <span class="radio-list__note">Everything, including the resident directory with phone numbers, announcements, settings and staff access.</span></span>
          </label>
        </div>
      </div>`,
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="submit" class="btn btn--primary">Send invite</button>`,
    onSubmit: (v, ctx) => {
      if (validateStaff(v, ctx)) return false;
      const res = store.addStaff(v);
      if (!res.ok) { ctx.error(res.field || 'email', res.error); return false; }
      toast(`Invite sent to ${v.email}. ${v.name} appears as invited until they set a password.`, 'success');
      return true;
    },
  });
}

export function openEditStaffFlow(userId) {
  const u = store.userById(userId);
  if (!u) return;
  openModal({
    title: `Edit ${u.name}`,
    body: html`
      ${raw(staffFields(u))}
      <div class="field" data-field="role">
        <span class="field__label">Access level</span>
        <div class="radio-list" style="margin-top:6px">
          <label class="radio-list__item">
            <input type="radio" name="role" value="guard"${u.role === 'guard' ? ' checked' : ''}>
            <span><span class="radio-list__label">Security</span></span>
          </label>
          <label class="radio-list__item">
            <input type="radio" name="role" value="admin"${u.role === 'admin' ? ' checked' : ''}>
            <span><span class="radio-list__label">Society admin</span></span>
          </label>
        </div>
      </div>`,
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="submit" class="btn btn--primary">Save</button>`,
    onSubmit: (v, ctx) => {
      if (validateStaff(v, ctx)) return false;
      store.updateStaff(userId, v);
      toast(`${v.name}’s access updated.`, 'success');
    },
  });
}

function staffFields(u = {}) {
  return `
    <div class="field-row">
      <div class="field" data-field="name">
        <label class="field__label" for="stName">Name</label>
        <input type="text" class="input" id="stName" name="name" value="${esc(u.name || '')}" required placeholder="e.g. Vikas Shinde">
        <span class="field__error"></span>
      </div>
      <div class="field" data-field="title">
        <label class="field__label" for="stTitle">Job title</label>
        <input type="text" class="input" id="stTitle" name="title" value="${esc(u.title || '')}" placeholder="e.g. Night Guard, Gate 2">
      </div>
    </div>
    <div class="field-row">
      <div class="field" data-field="phone">
        <label class="field__label" for="stPhone">Phone</label>
        <input type="tel" class="input" id="stPhone" name="phone" value="${esc(u.phone || '')}" required placeholder="+91 98450 00000">
        <span class="field__error"></span>
      </div>
      <div class="field" data-field="email">
        <label class="field__label" for="stEmail">Email</label>
        <input type="email" class="input" id="stEmail" name="email" value="${esc(u.email || '')}" required placeholder="name@greenwoodpalms.org">
        <span class="field__error"></span>
      </div>
    </div>`;
}

function validateStaff(v, ctx) {
  let bad = false;
  if (!v.name) { ctx.error('name', 'Enter their name.'); bad = true; }
  if (!v.phone || v.phone.replace(/\D/g, '').length < 10) { ctx.error('phone', 'Enter a full phone number.'); bad = true; }
  if (!v.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) { ctx.error('email', 'Enter a valid email — the invite goes here.'); bad = true; }
  return bad;
}

export function openRevokeStaffFlow(userId) {
  const u = store.userById(userId);
  if (!u) return;
  openModal({
    title: `Revoke ${u.name}’s access`,
    sub: u.title,
    body: html`
      <p class="t-body" style="margin-bottom:var(--s-4)">
        They can’t sign in from now on. Everything they did stays in the activity log —
        the account is switched off, not erased.
      </p>
      <div class="field" data-field="note">
        <label class="field__label" for="revokeNote">Why <span class="t-meta">(optional)</span></label>
        <input type="text" class="input" id="revokeNote" name="note" maxlength="140" placeholder="e.g. left the agency on 26 Aug">
      </div>`,
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="submit" class="btn btn--danger">Revoke access</button>`,
    onSubmit: (v, ctx) => {
      const res = store.revokeStaff(userId, v.note);
      if (!res.ok) { toast(res.error, 'error'); return false; }
      toast(`${u.name} can no longer sign in.`, 'attention', { undo: true });
      return true;
    },
  });
}

/* ==========================================================================
   10. IDENTITY
   ---------------------------------------------------------------------------
   The audited build had a role toggle in the nav labelled "test operational
   permissions", the name badge never changed when you switched, and the log
   recorded a role instead of a person. This switches the signed-in person, and
   says plainly that it exists because this is a demo.
   ========================================================================== */

export function openIdentityFlow() {
  const users = store.data.users.filter((u) => u.status !== 'revoked');
  openModal({
    title: 'Switch signed-in user',
    sub: 'Demo only — a real deployment signs each person in with their own password.',
    form: false,
    body: html`
      <p class="t-body" style="margin-bottom:var(--s-4)">
        Everything you do is recorded against whoever is signed in. Switch here to see the dashboard
        as a different person, with their permissions.
      </p>
      <div class="list-rows">
        ${raw(users.map((u) => `
          <button type="button" class="list-row" style="width:100%;text-align:left;cursor:pointer;border-color:${u.id === store.user.id ? 'var(--brand)' : 'var(--line)'}"
                  data-user="${esc(u.id)}">
            <div class="list-row__main">
              <span class="avatar">${esc(u.name.split(' ').map((w) => w[0]).slice(0, 2).join(''))}</span>
              <div class="stack g-1">
                <span class="t-item">${esc(u.name)}${u.id === store.user.id ? ' — signed in' : ''}</span>
                <span class="t-meta">${esc(u.title)}</span>
              </div>
            </div>
            <span class="pill pill--neutral">${esc(u.role === 'admin' ? 'Society admin' : 'Security')}</span>
          </button>`).join(''))}
      </div>`,
    footer: `<button type="button" class="btn btn--secondary" data-close>Close</button>`,
    onMount: (ctx) => {
      $$('[data-user]', ctx.dialog).forEach((el) => el.addEventListener('click', () => {
        store.signInAs(el.dataset.user);
        ctx.close();
        toast(`Signed in as ${store.user.name} (${store.role === 'admin' ? 'society admin' : 'security'}).`, 'success');
      }));
    },
  });
}

/* ==========================================================================
   11. GLOBAL SEARCH
   ---------------------------------------------------------------------------
   §4.3 names "is my parcel here" as the most common question in the building.
   The audited build had no search on the parcels screen at all.
   ========================================================================== */

export function openSearchFlow() {
  const ctx = openModal({
    title: 'Find anything',
    sub: 'Flat number, resident name, locker ID, parcel ID or ticket.',
    form: false,
    body: html`
      <div class="search">
        <span class="search__icon">${raw(icon('search', 15))}</span>
        <input type="search" class="input" id="globalSearch" placeholder="e.g. C-201, Kavita, A05, PKG-7601" autocomplete="off">
      </div>
      <div id="searchResults" style="margin-top:var(--s-4)"></div>`,
    footer: `<button type="button" class="btn btn--secondary" data-close>Close</button>`,
    onMount: (c) => {
      const input = $('#globalSearch', c.dialog);
      const results = $('#searchResults', c.dialog);

      const render = () => {
        const hits = store.search(input.value);
        if (input.value.trim().length < 2) {
          results.innerHTML = '<p class="t-sub">Type at least two characters.</p>';
          return;
        }
        if (!hits.length) {
          results.innerHTML = `<p class="t-sub">Nothing matches “${esc(input.value)}”. Try a flat number like C-201, or a locker like A05.</p>`;
          return;
        }
        results.innerHTML = `<div class="list-rows">${hits.map((h) => `
          <button type="button" class="list-row" style="width:100%;text-align:left;cursor:pointer" data-hit='${esc(JSON.stringify(h.route))}'>
            <div class="list-row__main">
              <span class="list-row__badge">${esc(h.type === 'parcel' ? 'P' : h.type === 'locker' ? 'L' : h.type === 'resident' ? 'R' : 'T')}</span>
              <div class="stack g-1">
                <span class="t-item">${esc(h.title)}</span>
                <span class="t-meta">${esc(h.sub)}</span>
              </div>
            </div>
            <span class="pill pill--${esc(h.tone)}">${esc(h.type)}</span>
          </button>`).join('')}</div>`;

        $$('[data-hit]', results).forEach((el) => el.addEventListener('click', () => {
          const r = JSON.parse(el.dataset.hit);
          c.close();
          navigate(r.view, { id: r.id, query: r.query || {} });
        }));
      };

      input.addEventListener('input', render);
      render();
      input.focus();
    },
  });
  return ctx;
}

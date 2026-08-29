/* ==========================================================================
   ANNOUNCEMENTS
   ---------------------------------------------------------------------------
   • Delivery is counted, not asserted. The audited build reported reach as
     activeResidents × 0.3 for any audience other than "all", and hardcoded
     read receipts to 0 on anything newly sent.
   • Opens read "not measured yet" rather than 0%, because unknown and none are
     different things.
   • The empty state exists. Previously an empty list rendered literally nothing.
   ========================================================================== */

import { store } from '../store.js';
import { html, raw, esc } from '../lib/dom.js';
import { ago, dateTime, pct } from '../lib/format.js';
import { pageHead, card, btn, pill, empty } from '../ui/components.js';

export function renderAnnouncements() {
  const list = store.data.announcements;
  const canSend = store.can('announcements.send');

  return html`
    ${pageHead({
      title: 'Announcements',
      sub: 'Notices sent to residents’ Tuckit app, with WhatsApp and SMS as fallbacks.',
      actions: canSend
        ? [btn({ label: 'Write an announcement', action: 'open-announce', tone: 'primary', iconName: 'megaphone' })]
        : [],
    })}

    ${!canSend ? raw(`
      <div class="banner banner--info">
        <div class="banner__body">
          <div class="banner__text"><b>You can read announcements but not send them.</b>
          Sending to the whole society is limited to admins.</div>
        </div>
      </div>`) : ''}

    ${list.length
      ? html`<div class="stack g-4">${raw(list.map(item).map((r) => r.str ?? r).join(''))}</div>`
      : empty({
          iconName: 'megaphone',
          title: 'No announcements yet',
          text: 'Use this for maintenance windows, pod downtime and collection reminders — anything residents need to hear from the society rather than from the app.',
          action: canSend ? btn({ label: 'Write the first one', action: 'open-announce', tone: 'primary' }) : null,
        })}`;
}

function item(a) {
  const d = a.delivery;
  const openRate = d.opened === null ? null : pct(d.opened, d.delivered);

  return card({
    body: html`
      <div class="row between wrap g-3" style="margin-bottom:var(--s-2)">
        <div class="row g-2 wrap">
          <span class="code">${a.id}</span>
          ${pill(a.audienceLabel, 'neutral')}
          <span class="t-meta" title="${raw(esc(dateTime(a.sentAt)))}">${ago(a.sentAt)}</span>
        </div>
        <div class="t-meta">
          Sent to <b>${d.targeted}</b> ·
          reached <b>${d.delivered}</b>${d.failed ? raw(` · <b style="color:var(--attention)">${d.failed} unreachable</b>`) : ''} ·
          ${openRate === null
            ? raw('<span title="Read receipts arrive from the resident app; none have come back for this notice yet.">opens not measured yet</span>')
            : raw(`opened by <b>${esc(String(d.opened))}</b> (${esc(String(openRate))}%)`)}
        </div>
      </div>

      <h3 class="t-section" style="margin-bottom:5px">${a.title}</h3>
      <p class="t-body" style="white-space:pre-wrap">${a.body}</p>

      <div class="ticket__foot">
        <span>Sent by <b>${store.userName(a.sentById)}</b></span>
        <span>Delivered through the Tuckit app, with WhatsApp and SMS as fallbacks</span>
      </div>`,
  });
}

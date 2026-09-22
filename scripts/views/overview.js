/* ===========================================================================
   ROLE DASHBOARDS
   Society admins monitor people, capacity and requests. Guards work tasks.
   The two roles deliberately do not share a shrunk version of one screen.
   ======================================================================== */

import { store } from '../store.js';
import { html, raw, esc, icon } from '../lib/dom.js';
import { ago } from '../lib/format.js';
import { pageHead, banner, stat, card, empty, btn, pill } from '../ui/components.js';

export function renderOverview(_id, query = {}) {
  return store.isGuard ? guardConsole() : adminOverview(query);
}

function adminOverview(query) {
  const now = Date.now();
  const m = store.metrics(now);
  const people = store.residentViews(now).filter((r) => r.status === 'active').slice(0, 5);
  const requests = store.ticketViews(now).filter((t) => t.status === 'open');

  return html`
    ${pageHead({
      title: 'Society pulse',
      sub: 'A read-only view of the people, locker capacity and requests in your society.',
    })}

    ${requests.length ? raw(banner({
      tone: 'attention', iconName: 'alert',
      title: `${requests.length} resident request${requests.length === 1 ? '' : 's'} need your attention.`,
      text: 'Review the request, then send it to a guard or close it with a recorded reason.',
      actions: [btn({ label: 'Review requests', action: 'goto', tone: 'secondary', data: { view: 'tickets', q: 'new' } })],
    }).str ?? '') : ''}

    <div class="grid grid--stats">
      ${stat({ label: 'People', value: m.activeResidents, unit: 'active residents', foot: `${store.data.society.totalFlats} flats in the society` })}
      ${stat({ label: 'Locker capacity', value: m.available, unit: `of ${m.total} free`, tone: m.available === 0 ? 'critical' : null,
        foot: `${m.holding} lockers currently in use` })}
      ${stat({ label: 'Booked today', value: m.todayDrops, unit: 'lockers used', foot: `${m.todayPickups} collections completed` })}
      ${stat({ label: 'Requests', value: requests.length, unit: 'need triage', tone: requests.length ? 'attention' : null,
        foot: `${store.ticketViews(now).filter((t) => t.status === 'in_progress').length} with guards now` })}
    </div>

    <div class="grid grid--split section-gap">
      ${card({
        title: 'People in your society',
        sub: 'Who is registered, how often they use lockers, and whether they have a parcel now.',
        action: btn({ label: 'See all people', action: 'goto', data: { view: 'residents' } }),
        body: peopleList(people),
      })}

      ${card({
        title: 'Locker bookings over time',
        sub: 'A calendar view of daily locker bookings. Darker squares mean busier days.',
        body: bookingCalendar(query.day),
      })}
    </div>

    <div class="grid grid--split section-gap">
      ${card({
        title: 'Pod capacity now',
        sub: 'See where couriers and residents can still find space.',
        action: btn({ label: 'Open capacity', action: 'goto', data: { view: 'pods' } }),
        body: podCapacity(now),
      })}

      ${card({
        title: 'Requests waiting for you',
        sub: 'New resident issues require a routing decision before a guard can act.',
        action: btn({ label: 'All requests', action: 'goto', data: { view: 'tickets', q: 'new' } }),
        body: requests.length ? requestList(requests) : empty({ iconName: 'checkCir', title: 'No new requests', text: 'New resident reports will appear here for you to review.', inline: true }),
      })}
    </div>`;
}

function peopleList(people) {
  return html`<div class="list-rows">${raw(people.map((r) => html`
    <div class="list-row">
      <div class="list-row__main">
        <span class="avatar">${esc(r.name.split(' ').map((part) => part[0]).slice(0, 2).join(''))}</span>
        <div class="stack g-1">
          <span class="t-item">${r.name} <span class="code">${r.flat}</span></span>
          <span class="t-meta">${r.totalDeliveries} locker booking${r.totalDeliveries === 1 ? '' : 's'} · ${r.tower}</span>
        </div>
      </div>
      ${r.activeParcels ? pill(`Using ${r.activeParcels} now`, 'attention', '!') : pill('No active booking', 'ready', '○')}
    </div>`).map((r) => r.str ?? r).join(''))}</div>`;
}

function bookingCalendar(selectedDay) {
  const byDay = new Map();
  store.data.pods.forEach((pod) => pod.history.forEach((day) => {
    const current = byDay.get(day.date) || { date: day.date, bookings: 0, pickups: 0, incidents: 0 };
    current.bookings += day.drops;
    current.pickups += day.pickups;
    current.incidents += day.incidents || 0;
    byDay.set(day.date, current);
  }));
  const days = Array.from(byDay.values()).sort((a, b) => a.date.localeCompare(b.date));
  const max = Math.max(...days.map((day) => day.bookings), 1);
  const selected = byDay.get(selectedDay) || days[days.length - 1];
  const level = (bookings) => Math.min(4, Math.max(1, Math.ceil((bookings / max) * 4)));

  return html`
    <div class="heatmap" aria-label="Daily locker booking history">
      <div class="heatmap__grid">${raw(days.map((day) => `
        <button type="button" class="heatmap__cell heatmap__cell--l${level(day.bookings)}${day.date === selected.date ? ' is-selected' : ''}"
          data-action="set-query" data-key="day" data-value="${esc(day.date)}"
          aria-label="${esc(`${day.date}: ${day.bookings} locker bookings, ${day.pickups} collections`)}"
          title="${esc(`${day.date}: ${day.bookings} booked · ${day.pickups} collected`)}"></button>`).join(''))}</div>
      <div class="heatmap__legend"><span>Less busy</span><i class="heatmap__sw heatmap__sw--l1"></i><i class="heatmap__sw heatmap__sw--l2"></i><i class="heatmap__sw heatmap__sw--l3"></i><i class="heatmap__sw heatmap__sw--l4"></i><span>Busier</span></div>
    </div>
    <div class="booking-summary">
      <span class="t-label">${esc(selected.date)}</span>
      <strong>${selected.bookings} lockers booked</strong>
      <span>${selected.pickups} collected${selected.incidents ? ` · ${selected.incidents} incident${selected.incidents > 1 ? 's' : ''}` : ''}</span>
    </div>`;
}

function podCapacity(now) {
  return html`<div class="capacity pod-capacity">${raw(store.data.pods.map((pod) => {
    const lockers = pod.compartments.map((comp) => store.compartmentView(pod, comp, now));
    const available = lockers.filter((locker) => locker.state === 'available').length;
    const fault = lockers.filter((locker) => locker.state === 'fault').length;
    const inUse = lockers.length - available - fault;
    return `<div class="capacity__row">
      <span class="capacity__label">${esc(pod.name.replace(' Pod', ''))}</span>
      <span class="capacity__track"><span class="capacity__fill${available / lockers.length < .25 ? ' capacity__fill--tight' : ''}" style="width:${(inUse / lockers.length) * 100}%"></span></span>
      <span class="capacity__num">${inUse} booked · ${available} free</span>
    </div>`;
  }).join(''))}</div>`;
}

function requestList(requests) {
  return html`<div class="list-rows">${raw(requests.slice(0, 3).map((t) => html`
    <div class="list-row">
      <div class="list-row__main">
        <span class="list-row__badge list-row__badge--attention">${t.compartmentId || 'Pod'}</span>
        <div class="stack g-1">
          <span class="t-item">${t.title}</span>
          <span class="t-meta">${t.pod?.name || 'General request'} · ${t.raisedByName} · ${ago(t.raisedAt)}</span>
        </div>
      </div>
      ${btn({ label: 'Review', action: 'open-ticket', data: { id: t.id } })}
    </div>`).map((r) => r.str ?? r).join(''))}</div>`;
}

function guardConsole() {
  const now = Date.now();
  const tasks = store.ticketViews(now).filter((t) => t.assigneeId === store.user.id && !['resolved', 'closed'].includes(t.status));
  const newTasks = tasks.filter((t) => t.status === 'assigned');
  const working = tasks.filter((t) => t.status === 'in_progress');
  const m = store.metrics(now);

  return html`
    ${pageHead({ title: 'Your guard tasks', sub: 'Accept new requests, inspect the pod, then submit the fix with evidence.' })}
    ${newTasks.length ? raw(banner({ tone: 'attention', iconName: 'alert', title: `${newTasks.length} new request${newTasks.length === 1 ? '' : 's'} just arrived.`, text: 'Accept the task before you head to the pod so the admin knows it is being handled.' }).str ?? '') : ''}
    <div class="grid grid--stats" style="margin-bottom:var(--s-6)">
      ${stat({ label: 'New tasks', value: newTasks.length, tone: newTasks.length ? 'attention' : null, foot: 'Waiting for you to accept' })}
      ${stat({ label: 'In progress', value: working.length, foot: 'Tasks you are working on now' })}
      ${stat({ label: 'Free lockers', value: m.available, unit: `of ${m.total}`, foot: 'Across all pods' })}
      ${stat({ label: 'Pods online', value: `${m.podsOnline}/${m.podsTotal}`, foot: 'Live reporting status' })}
    </div>
    ${card({ title: 'Action queue', sub: 'These are the requests assigned to you. The card includes the pod, locker and resident report.', body: tasks.length ? guardTaskList(tasks) : empty({ iconName: 'checkCir', title: 'Nothing assigned to you', text: 'New work sent by the society admin will appear here immediately.', inline: true }) })}
    <div class="section-gap">${card({ title: 'Pod status', sub: 'Open a pod when you arrive to inspect its lockers or help a resident.', action: btn({ label: 'All pods', action: 'goto', data: { view: 'pods' } }), body: guardPodList(now) })}</div>`;
}

function guardTaskList(tasks) {
  return html`<div class="guard-task-list">${raw(tasks.map((t) => html`
    <article class="guard-task guard-task--${t.status}">
      <div class="row between wrap g-2"><span class="code">${t.id}</span>${pill(({ assigned: 'New request', in_progress: 'In progress', escalated: 'With Tuckit' })[t.status] || t.status, t.status === 'assigned' ? 'attention' : 'neutral')}</div>
      <h2 class="t-section">${t.title}</h2>
      <p class="t-sub">${t.pod?.name || 'Pod to be confirmed'}${t.compartmentId ? ` · Locker ${t.compartmentId}` : ''}</p>
      <p class="t-body">${t.description}</p>
      <div class="guard-task__foot"><span>Reported ${ago(t.raisedAt)} by ${t.raisedByName}</span><div class="row g-2">${t.status === 'assigned' ? btn({ label: 'Accept task', action: 'accept-request', tone: 'primary', data: { id: t.id } }) : btn({ label: 'Open task', action: 'open-ticket', data: { id: t.id } })}</div></div>
    </article>`).map((r) => r.str ?? r).join(''))}</div>`;
}

function guardPodList(now) {
  return html`<div class="list-rows">${raw(store.data.pods.map((pod) => {
    const status = store.podStatus(pod, now);
    return html`<div class="list-row"><div class="list-row__main"><span class="list-row__badge">${raw(icon('box', 16))}</span><div class="stack g-1"><span class="t-item">${pod.name}</span><span class="t-meta">${pod.location}</span></div></div><div class="row g-2">${pill(status.label, status.tone)}${btn({ label: 'Open pod', action: 'goto', data: { view: 'pods', id: pod.id } })}</div></div>`;
  }).map((r) => r.str ?? r).join(''))}</div>`;
}

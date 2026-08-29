/* ==========================================================================
   MODAL HOST
   ---------------------------------------------------------------------------
   Everything that used to be prompt(), confirm() or alert() goes through here.
   The audited build used native dialogs five times — including for a rejection
   reason, a deactivation reason and an escalation reason, each pre-filled with
   an accusation the operator never wrote. Pressing OK put a specific, damaging
   claim about a real person into a permanent record.

   Native <dialog> gives us Escape, backdrop dismissal, focus containment and
   inert background for free — the hand-rolled drawer in the old build had none
   of them.
   ========================================================================== */

import { $, $$, html, raw, esc, icon, readForm, clearFieldErrors, setFieldError } from '../lib/dom.js';

let openDialog = null;

/* Close if open, and always remove. Calling close() on an already-closed
   <dialog> fires no `close` event, so relying on that alone leaks detached
   dialogs into the DOM — where they sit in the accessibility tree. */
function destroy(dlg) {
  if (!dlg) return;
  if (dlg.open) dlg.close();
  dlg.remove();
}

/* Belt and braces: anything left behind by an interrupted flow. */
function sweep(selector) {
  document.querySelectorAll(selector).forEach((d) => { if (!d.open) d.remove(); });
}

/**
 * @param {object}  opts
 * @param {string}  opts.title
 * @param {string}  opts.sub
 * @param {string}  opts.body        markup for the scrolling area
 * @param {string}  opts.footer      markup for the action row
 * @param {boolean} opts.wide
 * @param {boolean} opts.form        wrap in a <form> and call onSubmit
 * @param {Function} opts.onSubmit   (values, ctx) => true|false — false keeps it open
 * @param {Function} opts.onMount    (dialog) => void
 */
export function openModal({ title, sub = '', body, footer, wide = false, form = true, onSubmit, onMount, onClose }) {
  closeModal();
  sweep('dialog.modal');

  const dlg = document.createElement('dialog');
  dlg.className = `modal${wide ? ' modal--wide' : ''}`;
  dlg.setAttribute('aria-labelledby', 'modalTitle');

  const inner = `
    <div class="modal__head">
      <div class="stack g-1">
        <h2 class="t-section" id="modalTitle">${esc(title)}</h2>
        ${sub ? `<p class="t-sub">${esc(sub)}</p>` : ''}
      </div>
      <button type="button" class="icon-btn" data-close aria-label="Close">${icon('x', 18)}</button>
    </div>
    <div class="modal__body">${body}</div>
    <div class="modal__foot">${footer}</div>`;

  dlg.innerHTML = form ? `<form novalidate>${inner}</form>` : `<div class="modal__inner">${inner}</div>`;
  document.body.appendChild(dlg);

  const ctx = {
    dialog: dlg,
    form: dlg.querySelector('form'),
    close: () => dlg.close(),
    error: (name, message) => setFieldError(dlg.querySelector('form') || dlg, name, message),
    clearErrors: () => clearFieldErrors(dlg.querySelector('form') || dlg),
    setBody: (markup) => { dlg.querySelector('.modal__body').innerHTML = markup; },
    setFooter: (markup) => { dlg.querySelector('.modal__foot').innerHTML = markup; },
    setTitle: (t, s) => {
      dlg.querySelector('#modalTitle').textContent = t;
      const subEl = dlg.querySelector('.modal__head .t-sub');
      if (subEl && s !== undefined) subEl.textContent = s;
    },
  };

  $$('[data-close]', dlg).forEach((el) => el.addEventListener('click', () => dlg.close()));

  if (form && onSubmit) {
    dlg.querySelector('form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      ctx.clearErrors();
      const keep = onSubmit(readForm(ev.target), ctx);
      if (keep !== false) dlg.close();
    });
  }

  dlg.addEventListener('close', () => {
    if (onClose) onClose();
    dlg.remove();
    if (openDialog === dlg) openDialog = null;
  });

  openDialog = dlg;
  dlg.showModal();

  /* Focus the first meaningful control rather than the close button. */
  const first = dlg.querySelector('.modal__body input:not([type=hidden]), .modal__body select, .modal__body textarea, .modal__body button');
  if (first) first.focus();

  if (onMount) onMount(ctx);
  return ctx;
}

export function closeModal() {
  destroy(openDialog);
  openDialog = null;
  sweep('dialog.modal');
}

/* ==========================================================================
   DRAWER — same guarantees, anchored right.
   ========================================================================== */

let openDrawerEl = null;

export function openDrawer({ title, sub = '', body, footer = '', onMount }) {
  closeDrawer();
  sweep('dialog.drawer');

  const dlg = document.createElement('dialog');
  dlg.className = 'drawer';
  dlg.setAttribute('aria-labelledby', 'drawerTitle');
  dlg.innerHTML = `
    <div class="drawer__inner">
      <div class="drawer__head">
        <div class="stack g-1">
          <h2 class="t-section" id="drawerTitle">${esc(title)}</h2>
          ${sub ? `<p class="t-sub">${esc(sub)}</p>` : ''}
        </div>
        <button type="button" class="icon-btn" data-close aria-label="Close">${icon('x', 18)}</button>
      </div>
      <div class="drawer__body">${body}</div>
      ${footer ? `<div class="drawer__foot">${footer}</div>` : ''}
    </div>`;

  document.body.appendChild(dlg);
  $$('[data-close]', dlg).forEach((el) => el.addEventListener('click', () => dlg.close()));
  dlg.addEventListener('close', () => { dlg.remove(); if (openDrawerEl === dlg) openDrawerEl = null; });

  openDrawerEl = dlg;
  dlg.showModal();
  if (onMount) onMount({ dialog: dlg, close: () => dlg.close() });
  return dlg;
}

export function closeDrawer() {
  destroy(openDrawerEl);
  openDrawerEl = null;
  sweep('dialog.drawer');
}

/* ==========================================================================
   CONFIRM — replaces window.confirm, and unlike it can carry consequences,
   a required reason and a real primary-action label.
   ========================================================================== */

export function confirmAction({ title, body, confirmLabel = 'Confirm', tone = 'primary', onConfirm }) {
  return openModal({
    title,
    body,
    form: false,
    footer: `<button type="button" class="btn btn--secondary" data-close>Cancel</button>
             <button type="button" class="btn btn--${esc(tone)}" data-confirm>${esc(confirmLabel)}</button>`,
    onMount: (ctx) => {
      ctx.dialog.querySelector('[data-confirm]').addEventListener('click', () => {
        const keep = onConfirm();
        if (keep !== false) ctx.close();
      });
    },
  });
}

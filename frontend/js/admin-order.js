// =====================================================================
// Order detail (owner: Shahd, Service 1) — frontend/admin/order.html?id=<id>
// Admin and technician. The API decides what each may do; this page only hides
// buttons that would certainly be refused.
//   GET   /api/orders/:id          order + statusHistory + quote + nextStatuses
//   PATCH /api/orders/:id/status   "Move to" buttons
//   POST  /api/orders/:id/quote    quote form (status diagnosing, no quote yet)
//   Service 3 (admin): suggestion, technician list, PUT /api/assignments/:orderId
// All backend text goes on the page via el()/textContent (never innerHTML).
// =====================================================================
import { api } from './api.js';
import { requireStaff, mountSidebar, homeFor } from './layout.js';
import {
  el, icon, statusBadge, statusLabel, priorityTag, warrantyBadge, overdueBadge, money, shortDate, dateTime,
  toast, showApiError, clearBanner, confirmDialog, withLoading, skeletonBlock, doneLoading, emptyState,
  enableInlineValidation, checkForm,
} from './ui.js';

const DAY_MS = 864e5;
const DEVICE_LABELS = { phone: 'Phone', laptop: 'Laptop', tablet: 'Tablet', console: 'Console' };
// Moves that end the repair for good: ask first, and say what happens.
const CONFIRM_MOVES = {
  cancelled: { title: 'Cancel order', text: 'The order moves to Cancelled and the customer is emailed. This can\'t be undone.', confirmText: 'Cancel order', cancelText: 'Keep order' },
  returned_unrepaired: { title: 'Return unrepaired', text: 'The repair stops and the customer is told to collect the device unrepaired. This can\'t be undone.', confirmText: 'Return unrepaired', cancelText: 'Go back' },
};

const root = document.getElementById('order-root');
const pageMessage = document.getElementById('page-message');
const $ = (id) => document.getElementById(id);

// ---------- Access ----------
const user = requireStaff(['admin', 'technician']); // logged out → login
const isAdmin = user && user.role === 'admin';
if (user) {
  mountSidebar(isAdmin ? 'orders' : 'jobs', user);
  const back = $('back-link');
  back.href = isAdmin ? '/admin/orders.html' : homeFor(user.role);
  $('back-text').textContent = isAdmin ? 'All orders' : 'My jobs';
}

const orderId = new URLSearchParams(window.location.search).get('id');

// ---------- Small helpers ----------

function relativeTime(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

function daysLate(dueAt) {
  return Math.max(1, Math.floor((Date.now() - new Date(dueAt).getTime()) / DAY_MS));
}

/** <dl> rows: [label, value, className?]. Empty values show a dash. */
function details(rows) {
  return el('dl', { className: 'details' }, rows.flatMap(([label, value, cls]) => [
    el('dt', {}, label),
    el('dd', { className: cls || null }, value === null || value === undefined || value === '' ? el('span', { className: 'muted' }, '—') : value),
  ]));
}

function panel(title, ...children) {
  return el('section', { className: 'panel', 'aria-label': title }, el('h2', { className: 'panel-title' }, title), children.flat(Infinity)); // el() flattens one level only
}

/** A technician may only change orders assigned to them (the API returns 403 otherwise). */
function canChange(order) {
  if (isAdmin) return true;
  return Boolean(order.technician && user.technicianId && order.technician.id === user.technicianId);
}

// ---------- Header ----------

function header(order) {
  const copyBtn = el('button', { className: 'btn ghost sm copy-btn', type: 'button', 'aria-label': `Copy tracking code ${order.trackingCode}` },
    icon(['M9 9h10v10H9z', 'M5 15V5h10']), 'Copy');
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(order.trackingCode);
      toast('Tracking code copied', order.trackingCode);
    } catch {
      toast('Couldn\'t copy', 'Select the code and copy it by hand.', { type: 'err' });
    }
  });

  const due = order.isOverdue
    ? el('span', { className: 'red b' }, `Due ${shortDate(order.dueAt)} · ${daysLate(order.dueAt)} ${daysLate(order.dueAt) === 1 ? 'day' : 'days'} overdue`)
    : el('span', {}, `Due ${shortDate(order.dueAt)}`);

  return el('div', { className: 'order-head' },
    el('div', { className: 'order-title' },
      el('h1', { className: 'mono' }, order.trackingCode), copyBtn),
    el('div', { className: 'order-chips' },
      statusBadge(order.status), priorityTag(order.priority),
      order.isWarranty ? warrantyBadge() : null,
      order.isOverdue ? overdueBadge(daysLate(order.dueAt)) : null),
    el('p', { className: 'order-meta' },
      `${order.device.model} · ${order.customer.name}`, el('span', { className: 'dot', 'aria-hidden': 'true' }, '·'),
      due, el('span', { className: 'dot', 'aria-hidden': 'true' }, '·'),
      `Created ${dateTime(order.createdAt)}`,
      el('span', { className: 'dot', 'aria-hidden': 'true' }, '·'),
      order.technician ? `Technician: ${order.technician.name}` : el('span', { className: 'muted' }, 'Unassigned')),
  );
}

// ---------- Customer + device ----------

function customerPanel(c) {
  return panel('Customer', details([
    ['Name', c.name],
    ['Phone', c.phone ? el('a', { href: `tel:${c.phone}`, className: 'mono plain-link' }, c.phone) : null],
    ['Email', c.email ? el('a', { href: `mailto:${c.email}`, className: 'plain-link' }, c.email) : null],
  ]));
}

function devicePanel(order) {
  const d = order.device;
  return panel('Device', details([
    ['Type', DEVICE_LABELS[d.type] || d.type],
    ['Brand / model', d.model],
    ['Serial', d.serialNumber, 'mono'],
    ['Problem', order.issueDescription, 'pre'],
    ['Initial estimate', money(order.initialEstimate), 'mono'],
  ]));
}

// ---------- Quote ----------

const DECISIONS = {
  pending: { status: 'awaiting_approval', label: 'Waiting for the customer' },
  approved: { status: 'ready_for_pickup', label: 'Approved by the customer' },
  rejected: { status: 'cancelled', label: 'Rejected by the customer' },
};

function quoteView(order) {
  const q = order.quote;
  const subtotal = Number(q.partsCost) + Number(q.labourCost);
  const vatPct = subtotal > 0 ? Math.round((Number(q.tax) / subtotal) * 100) : 14;
  const decision = DECISIONS[q.decision] || { status: 'received', label: q.decision };
  const row = (label, value, cls) => el('tr', { className: cls || null }, el('th', { scope: 'row' }, label), el('td', {}, value));

  return panel('Quote',
    el('div', { className: 'quote-decision' },
      el('span', { className: 'badge', dataset: { status: decision.status } }, decision.label),
      q.decidedAt ? el('span', { className: 'muted small' }, dateTime(q.decidedAt)) : null),
    el('p', { className: 'quote-diagnosis' }, q.diagnosis),
    el('table', { className: 'kv' },
      el('caption', { className: 'visually-hidden' }, 'Quote breakdown in EGP'),
      el('tbody', {},
        row('Parts', money(q.partsCost, false)),
        row(order.isWarranty
          ? el('span', {}, `Labour ${q.labourHours} h `, warrantyBadge(true), el('small', { className: 'muted' }, ' no labour charge'))
          : `Labour ${q.labourHours} h × ${money(q.labourRate, false)}`, money(q.labourCost, false)),
        row('Subtotal', money(subtotal, false)),
        row(`VAT ${vatPct}%`, money(q.tax, false)),
        row('Total', money(q.total), 'total'))),
    q.exceedsEstimate
      ? el('p', { className: 'note warn' }, `Exceeds the initial estimate of ${money(order.initialEstimate)} by ${money(q.exceedsBy)}.`)
      : el('p', { className: 'muted small quote-within' }, `Within the initial estimate of ${money(order.initialEstimate)}.`),
  );
}

function quoteForm(order) {
  const field = (id, label, input, hint) => el('div', { className: 'field' },
    el('label', { for: id }, label, ' ', el('em', {}, '*')), input,
    hint ? el('small', { className: 'field-hint', id: `${id}-hint` }, hint) : null);

  const form = el('form', { id: 'quote-form' },
    el('p', { className: 'muted small' },
      'Sending the quote moves the order to Awaiting approval and emails the customer. Labour, VAT and the total are calculated by the server.'),
    field('diagnosis', 'Diagnosis', el('textarea', { id: 'diagnosis', name: 'diagnosis', required: true, minlength: 5, maxlength: 1000, rows: 3,
      'data-error': 'Describe what you found (5–1000 characters).' })),
    el('div', { className: 'form-grid' },
      field('partsCost', 'Parts cost (EGP)', el('input', { id: 'partsCost', name: 'partsCost', type: 'number', required: true, min: 0, max: 1000000, step: '0.01',
        inputmode: 'decimal', className: 'mono', 'data-error': 'Parts cost must be 0 or more, with at most 2 decimals.', 'aria-describedby': 'partsCost-hint' }), 'Enter 0 if no parts are needed.'),
      field('labourHours', 'Labour hours', el('input', { id: 'labourHours', name: 'labourHours', type: 'number', required: true, min: 0, max: 100, step: '0.01',
        inputmode: 'decimal', className: 'mono', 'data-error': 'Labour hours must be between 0 and 100, with at most 2 decimals.', 'aria-describedby': 'labourHours-hint' }),
      order.isWarranty ? 'Warranty repair: labour is not charged.' : 'Charged per hour by the shop rate.')),
    el('div', { className: 'btn-row end' }, el('button', { className: 'btn primary', type: 'submit', id: 'quote-submit' }, 'Send quote to customer')));

  enableInlineValidation(form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!checkForm(form)) return;
    const body = {
      diagnosis: form.elements.diagnosis.value.trim(),
      partsCost: Number(form.elements.partsCost.value),
      labourHours: Number(form.elements.labourHours.value),
    };
    try {
      const updated = await withLoading($('quote-submit'), 'Sending…', () => api.post(`/api/orders/${order.id}/quote`, body));
      toast('Quote sent', `Total ${money(updated.quote.total)}. The customer was asked to approve it.`);
      if (updated.eventPublished === false) toast('Email not sent yet', 'The quote is saved, but the notification could not be queued.', { type: 'err' });
      render(updated);
    } catch (err) {
      showApiError(err, { form });
    }
  });
  return panel('Create quote', form);
}

// ---------- Actions ----------

function actionsPanel(order) {
  const moves = (order.nextStatuses || [])
    .filter((s) => s !== 'awaiting_approval')            // only via a quote
    .filter((s) => isAdmin || s !== 'cancelled');        // cancelling is admin-only
  const forward = moves.filter((s) => !CONFIRM_MOVES[s]);
  const stops = moves.filter((s) => CONFIRM_MOVES[s]);
  const allowed = canChange(order);

  const hints = [];
  if (order.status === 'diagnosing') hints.push(order.quote ? null : 'Create a quote to send it for customer approval.');
  if (order.status === 'awaiting_approval') hints.push('Waiting for the customer to approve or reject the quote in the tracking portal.');
  if (!allowed) hints.push('Only the assigned technician or an admin can update this order.');

  const buttons = allowed ? [
    ...forward.map((s, i) => el('button', { className: i === 0 ? 'btn primary' : 'btn', type: 'button', dataset: { to: s } }, `Move to ${statusLabel(s)}`)),
    ...stops.map((s) => el('button', { className: 'btn danger', type: 'button', dataset: { to: s } }, CONFIRM_MOVES[s].title)),
  ] : [];

  const shownHints = hints.filter(Boolean);
  const box = panel('Actions',
    buttons.length ? el('div', { className: 'action-list' }, buttons) : null,
    !buttons.length && !shownHints.length ? el('p', { className: 'muted small' }, 'No further status changes for this order.') : null,
    shownHints.map((h) => el('p', { className: 'small action-hint' }, h)));

  box.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-to]');
    if (!btn) return;
    const to = btn.dataset.to;
    const c = CONFIRM_MOVES[to];
    if (c) {
      const ok = await confirmDialog({ title: `${c.title} ${order.trackingCode}?`, message: c.text, confirmText: c.confirmText, cancelText: c.cancelText, danger: true });
      if (!ok) return;
    }
    const all = box.querySelectorAll('button[data-to]');
    all.forEach((b) => { b.disabled = true; });
    try {
      const updated = await withLoading(btn, 'Saving…', () => api.patch(`/api/orders/${order.id}/status`, { status: to }));
      toast(`Moved to ${statusLabel(updated.status)}`, updated.eventPublished === false
        ? 'Saved, but the customer notification could not be queued.' : 'The customer will be notified.',
      { type: updated.eventPublished === false ? 'err' : 'ok' });
      render(updated);
    } catch (err) {
      all.forEach((b) => { b.disabled = false; });
      showApiError(err);
      if (err.code === 'INVALID_TRANSITION' || err.status === 409) load(); // someone else moved it: show the real state
    }
  });
  return box;
}

// ---------- Assignment (admin only; Service 3 API, port 3003 locally via config.js) ----------
//   GET /api/assignments/suggestion?orderId=   GET /api/technicians   PUT /api/assignments/:orderId

const CLOSED = ['collected', 'cancelled', 'returned_unrepaired'];
// 409 codes from docs/api-contract-technicians.md → plain words (the API message is shown under it).
const ASSIGN_ERRORS = {
  AT_CAPACITY: 'This technician is at full capacity',
  TECHNICIAN_UNAVAILABLE: 'This technician is marked unavailable',
  TECHNICIAN_SPECIALIZATION_MISMATCH: 'This technician doesn\'t repair this type of device',
  ORDER_ALREADY_ASSIGNED: 'This order already has a technician',
  ORDER_CLOSED: 'This order is closed',
  NO_TECHNICIAN_AVAILABLE: 'No technician is free for this device right now',
};

const workload = (t) => `${t.activeJobs} / ${t.maxActiveJobs} active jobs`;

/** Why a technician can't take this order (null = eligible). Same rules as the API. */
function ineligible(t, order) {
  if (t.specialization !== order.device.type) return `${DEVICE_LABELS[t.specialization] || t.specialization} only`;
  if (!t.isAvailable) return 'unavailable';
  if (t.activeJobs >= t.maxActiveJobs) return 'full';
  return null;
}

function assignmentPanel(order) {
  const current = el('p', { className: 'assign-current' },
    order.technician ? el('b', {}, order.technician.name) : el('span', { className: 'muted' }, 'Unassigned'));
  if (CLOSED.includes(order.status)) {
    return panel('Technician', current, el('p', { className: 'muted small' }, 'Closed order: no assignment changes.'));
  }
  if (order.technician) return panel('Technician', current);

  const message = el('div', { className: 'assign-message', 'aria-live': 'polite' });
  const suggestion = el('div', { className: 'assign-suggestion' });
  const suggestBtn = el('button', { className: 'btn', type: 'button' }, 'Suggest technician');
  const select = el('select', { id: 'assign-select', name: 'technicianId', disabled: true },
    el('option', { value: '' }, 'Loading technicians…'));
  const manualBtn = el('button', { className: 'btn', type: 'button', disabled: true }, 'Assign');

  function showMessage(title, text) {
    message.replaceChildren(el('p', { className: 'note warn', role: 'alert' }, el('b', {}, title), text ? ` ${text}` : null));
  }

  async function assign(technicianId, name, button) {
    message.replaceChildren();
    try {
      await withLoading(button, 'Assigning…', () => api.put(`/api/assignments/${order.id}`, { technicianId }));
      toast(`Assigned to ${name}`, `${order.trackingCode} is now on their job list.`);
      load(); // reload the order: header, technician and buttons change
    } catch (err) {
      if (err.status === 409 && ASSIGN_ERRORS[err.code]) {
        showMessage(ASSIGN_ERRORS[err.code], err.message);
        if (err.code === 'ORDER_ALREADY_ASSIGNED' || err.code === 'ORDER_CLOSED') setTimeout(load, 1500);
      } else showApiError(err);
    }
  }

  suggestBtn.addEventListener('click', async () => {
    message.replaceChildren();
    suggestion.replaceChildren();
    try {
      const data = await withLoading(suggestBtn, 'Finding…', () => api.get(`/api/assignments/suggestion?orderId=${order.id}`));
      const t = data.suggestion.suggestedTechnician;
      const assignBtn = el('button', { className: 'btn', type: 'button' }, `Assign ${t.name}`);
      assignBtn.addEventListener('click', () => assign(t.id, t.name, assignBtn));
      suggestion.replaceChildren(el('div', { className: 'suggest-card' },
        el('div', {}, el('b', {}, t.name),
          el('small', { className: 'muted' }, `${DEVICE_LABELS[t.specialization] || t.specialization} · ${workload(t)}`)),
        assignBtn));
      assignBtn.focus();
    } catch (err) {
      if (err.status === 409 && ASSIGN_ERRORS[err.code]) showMessage(ASSIGN_ERRORS[err.code], err.message);
      else showApiError(err);
    }
  });

  select.addEventListener('change', () => { manualBtn.disabled = !select.value; });
  manualBtn.addEventListener('click', () => {
    const opt = select.selectedOptions[0];
    assign(Number(select.value), opt.dataset.name, manualBtn);
  });

  // Fill the select: matching specialization first; ineligible ones shown but disabled, with the reason.
  api.get('/api/technicians').then((data) => {
    const list = (data.technicians || []).map((t) => ({ t, why: ineligible(t, order) }))
      .sort((a, b) => (a.why ? 1 : 0) - (b.why ? 1 : 0) || a.t.activeJobs - b.t.activeJobs || a.t.name.localeCompare(b.t.name));
    select.replaceChildren(el('option', { value: '' }, list.some((x) => !x.why) ? 'Choose a technician…' : 'No eligible technician'),
      ...list.map(({ t, why }) => el('option', { value: t.id, disabled: Boolean(why), dataset: { name: t.name } },
        `${t.name} — ${why || workload(t)}`)));
    select.disabled = false;
  }).catch((err) => {
    select.replaceChildren(el('option', { value: '' }, 'Couldn\'t load technicians'));
    showApiError(err);
  });

  return panel('Technician', current,
    el('div', { className: 'assign-block' }, suggestBtn, suggestion),
    el('div', { className: 'field assign-manual' },
      el('label', { for: 'assign-select' }, 'Or choose manually'),
      el('div', { className: 'assign-row' }, select, manualBtn)),
    message);
}

// ---------- Timeline ----------

function timelinePanel(order) {
  const items = (order.statusHistory || []).map((h) => el('li', {},
    el('div', { className: 'tl-row' }, statusBadge(h.toStatus),
      el('time', { datetime: h.changedAt, title: dateTime(h.changedAt) }, relativeTime(h.changedAt))),
    el('span', {}, h.changedBy ? h.changedBy.name : 'Customer (tracking portal)', ' · ', dateTime(h.changedAt))));
  return panel('Status history', items.length
    ? el('ol', { className: 'timeline', 'aria-label': 'Status changes, newest first' }, items)
    : el('p', { className: 'muted small' }, 'No status changes yet.'));
}

// ---------- Page ----------

function render(order) {
  document.title = `${order.trackingCode} · Repair Shop`;
  clearBanner(pageMessage);
  const showQuoteForm = !order.quote && order.status === 'diagnosing' && canChange(order);
  root.replaceChildren(
    header(order),
    el('div', { className: 'order-grid' },
      el('div', { className: 'order-col' },
        el('div', { className: 'order-pair' }, customerPanel(order.customer), devicePanel(order)),
        order.quote ? quoteView(order) : showQuoteForm ? quoteForm(order) : null),
      el('div', { className: 'order-col' }, actionsPanel(order), isAdmin ? assignmentPanel(order) : null, timelinePanel(order))));
  doneLoading(root);
}

function showProblem(title, text) {
  root.replaceChildren(el('div', { className: 'panel' }, emptyState({
    title, text, actionText: isAdmin ? 'Back to all orders' : 'Back to my jobs',
    onAction: () => window.location.assign($('back-link').href),
  })));
  doneLoading(root);
}

async function load() {
  if (!/^[1-9]\d*$/.test(orderId || '')) {
    showProblem('Order not found', 'This link has no valid order number.');
    return;
  }
  skeletonBlock(root, 6);
  try {
    render(await api.get(`/api/orders/${orderId}`));
  } catch (err) {
    if (err.status === 404) showProblem('Order not found', 'It may have been removed, or the link is wrong.');
    else if (err.status === 403) showProblem('You can\'t open this order', err.message);
    else {
      showApiError(err, { bannerContainer: pageMessage });
      root.replaceChildren(el('div', { className: 'panel' }, emptyState({ title: 'Couldn\'t load this order', text: err.message, actionText: 'Try again', onAction: load })));
      doneLoading(root);
    }
  }
}

if (user) load();

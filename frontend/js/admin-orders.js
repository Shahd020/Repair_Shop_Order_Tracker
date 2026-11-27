// =====================================================================
// Admin · Repair orders (owner: Shahd, Service 1) — frontend/admin/orders.html
//   GET  /api/orders?status=&priority=&overdue=&search=   list + summary
//   POST /api/orders                                       "New order" dialog
// Filters live in the page URL (?status=in_repair&overdue=true) so refresh/back keep them.
// All backend text goes on the page via el()/textContent (never innerHTML).
// =====================================================================
import { api } from './api.js';
import { initStaffPage, setNavCount } from './layout.js';
import {
  el, statusBadge, priorityTag, warrantyBadge, shortDate, toast, showApiError, clearBanner,
  enableInlineValidation, checkForm, clearFieldError, withLoading, skeletonRows, doneLoading, emptyTable,
  STATUS_LABELS,
} from './ui.js';

// Admin only: technicians go to their own start page (My jobs), logged-out users to login.
const user = initStaffPage({ nav: 'orders', roles: ['admin'] });

const COLUMNS = 8;
const DAY_MS = 24 * 60 * 60 * 1000;
const PRIORITIES = ['High', 'Medium', 'Low'];
const SEARCH_DELAY_MS = 300;

const $ = (id) => document.getElementById(id);
const filtersForm = $('filters');
const tbody = $('orders-body');
const pageMessage = $('page-message');

// ---------- Filters ⇄ URL ----------

/** Read filters from the URL, keeping only values the API accepts (a bad link must not cause a 400). */
function filtersFromUrl() {
  const q = new URLSearchParams(window.location.search);
  const status = q.get('status');
  const priority = q.get('priority');
  const search = (q.get('search') || '').trim().slice(0, 100);
  return {
    status: Object.hasOwn(STATUS_LABELS, status || '') ? status : '',
    priority: PRIORITIES.includes(priority) ? priority : '',
    overdue: q.get('overdue') === 'true',
    search,
  };
}

function filtersFromForm() {
  return {
    status: $('f-status').value,
    priority: $('f-priority').value,
    overdue: $('f-overdue').checked,
    search: $('f-search').value.trim(),
  };
}

function fillForm(f) {
  $('f-status').value = f.status;
  $('f-priority').value = f.priority;
  $('f-overdue').checked = f.overdue;
  $('f-search').value = f.search;
}

/** Same param names as the API: ?status=&priority=&overdue=true&search=. Empty ones are left out. */
function toQuery(f) {
  const q = new URLSearchParams();
  if (f.status) q.set('status', f.status);
  if (f.priority) q.set('priority', f.priority);
  if (f.overdue) q.set('overdue', 'true');
  if (f.search) q.set('search', f.search);
  return q.toString();
}

const hasFilters = (f) => Boolean(f.status || f.priority || f.overdue || f.search);

// ---------- Table ----------

/** Whole days late (at least 1 once the due time has passed). */
function daysLate(dueAt) {
  return Math.max(1, Math.floor((Date.now() - new Date(dueAt).getTime()) / DAY_MS));
}

function dueCell(order) {
  const date = el('span', {}, shortDate(order.dueAt));
  if (order.isOverdue) {
    const d = daysLate(order.dueAt);
    return el('td', { className: 'due is-late' }, date, el('small', {}, `${d} ${d === 1 ? 'day' : 'days'} overdue`));
  }
  return el('td', { className: 'due' }, date);
}

function orderRow(order) {
  const href = `/admin/order.html?id=${encodeURIComponent(order.id)}`;
  const device = order.device || {};
  const customer = order.customer || {};
  return el('tr', { className: order.isOverdue ? 'is-link is-overdue' : 'is-link', dataset: { href } },
    // The code is a real link: keyboard users Tab to it and press Enter; the whole row is clickable too.
    el('td', { className: 'code' }, el('a', { className: 'row-link', href }, order.trackingCode)),
    el('td', { className: 'nowrap' }, customer.name || '—', el('small', { className: 'mono' }, customer.phone || '')),
    el('td', { className: 'device' },
      el('span', {}, device.model || '—', order.isWarranty ? warrantyBadge(true) : null),
      el('small', { className: 'clip', title: order.issueDescription }, order.issueDescription || '')),
    el('td', {}, priorityTag(order.priority)),
    el('td', {}, statusBadge(order.status)),
    el('td', { className: 'nowrap' }, order.technician ? order.technician.name : el('span', { className: 'muted' }, 'Unassigned')),
    dueCell(order),
    el('td', { className: 'col-created muted' }, shortDate(order.createdAt)),
  );
}

// Row click → detail page (ignore clicks that select text or hit the link itself).
tbody.addEventListener('click', (e) => {
  const row = e.target.closest('tr[data-href]');
  if (!row || e.target.closest('a') || window.getSelection().toString()) return;
  if (e.ctrlKey || e.metaKey) window.open(row.dataset.href, '_blank', 'noopener');
  else window.location.assign(row.dataset.href);
});

// ---------- Summary ----------

function renderSummary(summary, shown) {
  const s = summary || {};
  $('sum-open').textContent = s.open ?? '–';
  $('sum-overdue').textContent = s.overdue ?? '–';
  $('sum-awaiting').textContent = s.awaitingApproval ?? '–';
  $('sum-ready').textContent = s.readyForPickup ?? '–';
  $('match-count').textContent = `${shown} matching${s.total !== undefined ? ` of ${s.total} orders` : ''}`;
  $('summary').classList.toggle('has-overdue', Number(s.overdue) > 0);
  doneLoading($('summary'));
  $('page-subtitle').textContent = `${s.open ?? 0} open · ${s.overdue ?? 0} overdue`;
  setNavCount('orders', s.open);
}

// ---------- Loading the list ----------

let requestSeq = 0; // only the newest request may draw the table (typing fast fires several)

async function loadOrders() {
  const f = filtersFromForm();
  const query = toQuery(f);
  const url = `${window.location.pathname}${query ? `?${query}` : ''}`;
  if (url !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(null, '', url);
  $('clear-filters').hidden = !hasFilters(f);

  const seq = ++requestSeq;
  skeletonRows(tbody, COLUMNS, 6);
  try {
    const data = await api.get(`/api/orders${query ? `?${query}` : ''}`);
    if (seq !== requestSeq) return;
    clearBanner(pageMessage);
    const orders = data.orders || [];
    renderSummary(data.summary, orders.length);

    const note = $('list-note');
    note.hidden = orders.length < 500;
    note.textContent = 'Showing the first 500 orders. Use the filters to narrow the list.';

    if (!orders.length) {
      emptyTable(tbody, COLUMNS, hasFilters(f)
        ? { title: 'No orders match these filters', text: 'Try another search or clear the filters.',
            actionText: 'Clear filters', onAction: clearFilters, iconPaths: ['M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12z', 'M20 20l-4-4'] }
        : { title: 'No repair orders yet', text: 'Register the first device that comes in.',
            actionText: 'New order', onAction: openDialog });
      return;
    }
    tbody.replaceChildren(...orders.map(orderRow));
    doneLoading(tbody);
  } catch (err) {
    if (seq !== requestSeq) return;
    showApiError(err, { bannerContainer: pageMessage });
    emptyTable(tbody, COLUMNS, { title: 'Couldn\'t load orders', text: err.message, actionText: 'Try again', onAction: loadOrders });
    $('page-subtitle').textContent = 'Order list';
  }
}

function clearFilters() {
  fillForm({ status: '', priority: '', overdue: false, search: '' });
  loadOrders();
  $('f-search').focus();
}

// ---------- New order dialog ----------

const dialog = $('order-dialog');
const form = $('order-form');
const openBtn = $('new-order-btn');

/** Rules the HTML attributes can't express (server trims text and strips spaces/dashes from phones). */
function customChecks(input) {
  if (!input || !input.name) return;
  let bad = false;
  if (input.name === 'customerPhone') {
    const digits = input.value.replace(/[\s-]/g, '');
    bad = digits !== '' && !/^01[0125]\d{8}$/.test(digits);
  } else if (input.dataset.min) {
    const len = input.value.trim().length;
    bad = input.value !== '' && len < Number(input.dataset.min);
  }
  input.setCustomValidity(bad ? 'invalid' : ''); // the shown text comes from data-error
}

// Registered BEFORE enableInlineValidation so its checks see the updated validity.
form.addEventListener('input', (e) => customChecks(e.target));
form.addEventListener('focusout', (e) => customChecks(e.target));
enableInlineValidation(form);

function openDialog() {
  for (const input of form.elements) if (input.name) clearFieldError(input);
  dialog.showModal();
  $('customerName').focus();
}

function closeDialog() {
  dialog.close();
}

dialog.addEventListener('close', () => openBtn.focus());
for (const b of dialog.querySelectorAll('[data-close]')) b.addEventListener('click', closeDialog);
// Click on the dark backdrop (outside the box) closes too.
dialog.addEventListener('click', (e) => {
  if (e.target !== dialog) return;
  const r = dialog.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeDialog();
});
openBtn.addEventListener('click', openDialog);

function orderBody() {
  const v = (name) => form.elements.namedItem(name).value.trim();
  const body = {
    customerName: v('customerName'),
    customerPhone: v('customerPhone'),
    deviceType: v('deviceType'),
    deviceModel: v('deviceModel'),
    serialNumber: v('serialNumber'),
    issueDescription: v('issueDescription'),
    priority: v('priority'),
    initialEstimate: Number(v('initialEstimate')),
  };
  if (v('customerEmail')) body.customerEmail = v('customerEmail'); // optional: leave out when empty
  return body;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  for (const input of form.elements) customChecks(input);
  if (!checkForm(form)) return;
  const submit = $('order-submit');
  try {
    const order = await withLoading(submit, 'Creating…', () => api.post('/api/orders', orderBody()));
    form.reset();
    closeDialog();
    const box = toast(`Order ${order.trackingCode} created`,
      order.isWarranty
        ? 'Warranty repair: this serial was collected in the last 30 days.'
        : 'The customer can track it with this code.',
      { duration: 8000 });
    if (order.isWarranty) box.querySelector('b').append(' ', warrantyBadge(true));
    loadOrders();
  } catch (err) {
    // 400 with field → message under that input (names match the API); anything else → toast.
    showApiError(err, { form });
  }
});

// ---------- Start ----------

if (user) {
  fillForm(filtersFromUrl());

  let searchTimer;
  $('f-search').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadOrders, SEARCH_DELAY_MS);
  });
  filtersForm.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(searchTimer); loadOrders(); });
  for (const id of ['f-status', 'f-priority', 'f-overdue']) $(id).addEventListener('change', loadOrders);
  $('clear-filters').addEventListener('click', clearFilters);
  // Back/forward between filter states isn't pushed (replaceState), but a pasted URL still works.

  loadOrders();
}

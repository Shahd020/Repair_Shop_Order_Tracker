// Technicians page (admin)
//   GET   /api/technicians                    list + workload
//   POST  /api/technicians                    "Add technician" dialog
//   PATCH /api/technicians/:id/availability   "Make available / unavailable"
import { api } from './api.js';
import { initStaffPage } from './layout.js';
import {
  el,
  emptyTable,
  doneLoading,
  showApiError,
  skeletonRows,
  toast,
  confirmDialog,
  deviceLabel,
  enableInlineValidation,
  checkForm,
  clearFieldError,
  setFieldError,
  trapFocus,
  withLoading
} from './ui.js';

const user = initStaffPage({
  nav: 'technicians',
  roles: ['admin']
});

const COLUMNS = 6;
const $ = (id) => document.getElementById(id);

const tableBody = $('technicians-table-body');
const summary = $('technician-summary');
const subtitle = $('page-subtitle');
const message = $('page-message');

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function renderSummary(technicians) {
  const total = technicians.length;

  const available = technicians.filter(
    (technician) => technician.isAvailable
  ).length;

  const unavailable = total - available;

  summary.replaceChildren(
    el('div', { className: 'stats' },
      el('div', { className: 'stat' },
        el('small', {}, 'Total technicians'),
        el('b', {}, String(total))
      ),
      el('div', { className: 'stat' },
        el('small', {}, 'Available'),
        el('b', {}, String(available))
      ),
      el('div', { className: 'stat' },
        el('small', {}, 'Unavailable'),
        el('b', {}, String(unavailable))
      )
    )
  );

  subtitle.textContent =
    `${plural(total, 'technician')} · ${available} available`;
}

/** "2 / 3" - red when the technician has no free slots. */
function workloadCell(technician) {
  const activeJobs = Number(technician.activeJobs ?? 0);
  const maxJobs = Number(technician.maxActiveJobs ?? 0);
  const full = maxJobs > 0 && activeJobs >= maxJobs;

  return el('td', { className: 'num' },
    el('span', { className: full ? 'workload is-full' : 'workload' },
      `${activeJobs} / ${maxJobs}`,
      full ? el('span', { className: 'visually-hidden' }, ' (full)') : null
    )
  );
}

function availabilityButton(technician) {
  const button = el('button', { className: 'btn sm', type: 'button' },
    technician.isAvailable ? 'Make unavailable' : 'Make available');
  button.setAttribute('aria-label',
    `${technician.isAvailable ? 'Make unavailable' : 'Make available'}: ${technician.name}`);
  button.addEventListener('click', () => changeAvailability(technician, button));
  return button;
}

function renderTable(technicians) {
  if (technicians.length === 0) {
    emptyTable(tableBody, COLUMNS, {
      title: 'No technicians yet',
      text: 'Add your first technician to start assigning orders.',
      actionText: 'Add technician',
      onAction: openDialog
    });
    return;
  }

  tableBody.replaceChildren(
    ...technicians.map((technician) =>
      el('tr', {},
        el('td', {}, technician.name || '—'),
        el('td', {}, technician.email || '—'),
        el('td', {}, deviceLabel(technician.specialization) || '—'),
        workloadCell(technician),
        el('td', {},
          el('span', {
            className: 'badge',
            dataset: { available: String(Boolean(technician.isAvailable)) }
          }, technician.isAvailable ? 'Available' : 'Unavailable')
        ),
        el('td', {}, availabilityButton(technician))
      )
    )
  );
  doneLoading(tableBody);
}

async function loadTechnicians() {
  skeletonRows(tableBody, COLUMNS, 4);

  try {
    const response = await api.get('/api/technicians');
    const technicians = response.technicians || [];

    renderSummary(technicians);
    renderTable(technicians);

    message.replaceChildren();
  } catch (error) {
    tableBody.replaceChildren();
    doneLoading(tableBody);
    summary.replaceChildren();

    showApiError(error, {
      bannerContainer: message
    });
  }
}

// Availability

async function changeAvailability(technician, button) {
  const makeAvailable = !technician.isAvailable;
  const name = technician.name || 'This technician';

  if (!makeAvailable) {
    const activeJobs = Number(technician.activeJobs ?? 0);
    const ok = await confirmDialog({
      title: `Make ${name} unavailable?`,
      message: activeJobs > 0
        ? `${name} has ${plural(activeJobs, 'active order')}. They will be moved to other available ` +
          `${deviceLabel(technician.specialization).toLowerCase() || 'matching'} technicians with free capacity; ` +
          'any that cannot be moved are left unassigned.'
        : `${name} will not get new orders until you make them available again.`,
      confirmText: 'Make unavailable',
      danger: true
    });
    if (!ok) return;
  }

  try {
    const response = await withLoading(button, 'Saving…', () =>
      api.patch(`/api/technicians/${technician.id}/availability`, { isAvailable: makeAvailable }));
    const result = (response && response.result) || {};

    if (makeAvailable) {
      toast(`${name} is now available`, 'They can be assigned new orders.');
    } else {
      const moved = (result.reassignedOrders || []).length;
      const left = (result.unassignedOrders || []).length;
      const details = moved || left
        ? [
            moved ? `${plural(moved, 'order')} reassigned` : '',
            left ? `${plural(left, 'order')} left unassigned` : ''
          ].filter(Boolean).join(', ') + '.'
        : 'They had no active orders.';
      toast(`${name} is now unavailable`, details, { duration: left ? 8000 : 4000 });
    }

    loadTechnicians();
  } catch (error) {
    showApiError(error);
  }
}

// Add technician dialog

const dialog = $('tech-dialog');
const form = $('tech-form');
const openBtn = $('add-technician-btn');

/** Rules the HTML attributes can't express (the server trims text). */
function customChecks(input) {
  if (!input || !input.name || !input.dataset.min) return;
  const len = input.value.trim().length;
  input.setCustomValidity(input.value !== '' && len < Number(input.dataset.min) ? 'invalid' : '');
}

// Registered BEFORE enableInlineValidation so its checks see the updated validity.
form.addEventListener('input', (e) => customChecks(e.target));
form.addEventListener('focusout', (e) => customChecks(e.target));
enableInlineValidation(form);
trapFocus(dialog);

function openDialog() {
  for (const input of form.elements) if (input.name) clearFieldError(input);
  dialog.showModal();
  $('name').focus();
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

function technicianBody() {
  const v = (name) => form.elements.namedItem(name).value;
  return {
    name: v('name').trim(),
    email: v('email').trim(),
    password: v('password'), // sent as typed: spaces are allowed in passwords
    specialization: v('specialization'),
    maxActiveJobs: Number(v('maxActiveJobs'))
  };
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  for (const input of form.elements) customChecks(input);
  if (!checkForm(form)) return;

  try {
    const response = await withLoading($('tech-submit'), 'Adding…', () =>
      api.post('/api/technicians', technicianBody()));
    const technician = (response && response.technician) || {};
    form.reset();
    closeDialog();
    toast(`${technician.name || 'Technician'} added`,
      `${deviceLabel(technician.specialization)} technician, up to ${plural(technician.maxActiveJobs, 'active job')}.`);
    loadTechnicians();
  } catch (error) {
    // 409 = email already used: show it under the email field instead of a toast.
    if (error && error.status === 409) {
      setFieldError(form.elements.namedItem('email'), error.message);
      form.elements.namedItem('email').focus();
      return;
    }
    // 400 with field -> message under that input (names match the API); anything else -> toast.
    showApiError(error, { form });
  }
});

if (user) {
  loadTechnicians();
}

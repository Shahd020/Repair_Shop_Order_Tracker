
import { api } from './api.js';
import { initStaffPage } from './layout.js';
import {
  el,
  emptyState,
  showApiError,
  skeletonRows
} from './ui.js';

const user = initStaffPage({
  nav: 'technicians',
  roles: ['admin']
});

const tableBody = document.getElementById('technicians-table-body');
const summary = document.getElementById('technician-summary');
const subtitle = document.getElementById('page-subtitle');
const message = document.getElementById('page-message');

function renderSummary(technicians) {
  const total = technicians.length;

  const available = technicians.filter(
    (technician) => technician.isAvailable
  ).length;

  const unavailable = total - available;

  summary.replaceChildren(
    el('div', { className: 'stats' },
      el('div', { className: 'stat' },
        el('small', {}, 'Total Technicians'),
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
    `${total} technicians · ${available} available`;
}

function renderTable(technicians) {
  if (technicians.length === 0) {
    tableBody.replaceChildren(
      el('tr', {},
        el('td', { colSpan: 7 },
          emptyState({
            title: 'No technicians found',
            text: 'Add your first technician to get started.'
          })
        )
      )
    );
    return;
  }

  tableBody.replaceChildren(
    ...technicians.map((technician) => {
      const activeJobs = Number(technician.activeJobs ?? 0);
      const maxJobs = Number(technician.maxActiveJobs ?? 0);

      return el('tr', {},
        el('td', {}, technician.name || '—'),
        el('td', {}, technician.email || '—'),
        el('td', {}, technician.specialization || '—'),
        el('td', { className: 'num' }, String(activeJobs)),
        el('td', { className: 'num' }, String(maxJobs)),
        el('td', {},
          el('span', {
            className: technician.isAvailable
              ? 'badge success'
              : 'badge muted'
          }, technician.isAvailable ? 'Available' : 'Unavailable')
        ),
        el('td', {},
          el('span', { className: 'muted' }, 'Coming soon')
        )
      );
    })
  );
}

async function loadTechnicians() {
  skeletonRows(tableBody, 5, 7);

  try {
    const response = await api.get('/api/technicians');
    const technicians = response.technicians || [];

    renderSummary(technicians);
    renderTable(technicians);

    message.replaceChildren();
  } catch (error) {
    tableBody.replaceChildren();
    summary.replaceChildren();

    showApiError(error, {
      bannerContainer: message
    });
  }
}

if (user) {
  loadTechnicians();
}

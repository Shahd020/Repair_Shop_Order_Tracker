import { api } from './api.js';
import { initStaffPage } from './layout.js';
import {
  el,
  emptyState,
  showApiError,
  skeletonBlock,
  toast,
  deviceLabel
} from './ui.js';

const user = initStaffPage({
  nav: 'performance',
  roles: ['admin']
});

const content = document.getElementById('performance-content');
const tableBody = document.getElementById('performance-table-body');
const message = document.getElementById('page-message');
const recalculateButton = document.getElementById('recalculate-button');

function formatNumber(value, decimals = 0) {
  if (value === null || value === undefined) return '—';

  const number = Number(value);

  if (!Number.isFinite(number)) return '—';

  return number.toFixed(decimals);
}

function formatHours(value) {
  if (value === null || value === undefined) return '—';
  return `${formatNumber(value, 1)} hrs`;
}

function formatPercentage(value) {
  if (value === null || value === undefined) return '—';
  return `${formatNumber(value, 1)}%`;
}

function formatRating(value) {
  if (value === null || value === undefined) return 'Not rated';
  return `${formatNumber(value, 1)} / 5`;
}

function renderOverview(performances) {
  const totalTechnicians = performances.length;

  const totalActiveJobs = performances.reduce(
    (sum, technician) =>
      sum + Number(technician.stats?.activeJobs || 0),
    0
  );

  const totalCompletedOrders = performances.reduce(
    (sum, technician) =>
      sum + Number(technician.stats?.completedOrders || 0),
    0
  );

  const availableTechnicians = performances.filter(
    (technician) => technician.isAvailable
  ).length;

  const stats = [
    ['Total technicians', totalTechnicians],
    ['Available technicians', availableTechnicians],
    ['Active jobs', totalActiveJobs],
    ['Completed orders', totalCompletedOrders]
  ];

  content.replaceChildren(
    el(
      'div',
      { className: 'stats' },
      stats.map(([label, value]) =>
        el(
          'div',
          { className: 'stat' },
          el('small', {}, label),
          el('b', {}, formatNumber(value))
        )
      )
    )
  );
}

function renderTable(performances) {
  if (performances.length === 0) {
    tableBody.replaceChildren(
      el('tr', {},
        el('td', { colspan: 7 },
          emptyState({
            title: 'No technicians found',
            text: 'Technician performance data will appear here.'
          })
        )
      )
    );
    return;
  }

  tableBody.replaceChildren(
    ...performances.map((technician) => {
      const stats = technician.stats;

      return el(
        'tr',
        {},
        el(
          'td',
          {},
          technician.name || `Technician #${technician.id}`
        ),
        el('td', {}, deviceLabel(technician.specialization) || '—'),
        el('td', { className: 'r num' },
          stats ? formatNumber(stats.activeJobs) : '—'
        ),
        el('td', { className: 'r num' },
          stats ? formatNumber(stats.completedOrders) : '—'
        ),
        el('td', { className: 'r num' },
          stats ? formatHours(stats.averageTurnaroundHours) : '—'
        ),
        el('td', { className: 'r num' },
          stats ? formatPercentage(stats.onTimeRate) : '—'
        ),
        el('td', { className: 'r num' },
          stats ? formatRating(stats.averageRating) : '—'
        )
      );
    })
  );
}

async function loadPerformance() {
  skeletonBlock(content, 3);

  try {
    const response = await api.get('/api/technicians/performance');

    const performances = response.performances || [];

    renderOverview(performances);
    renderTable(performances);

    if (
      performances.length > 0 &&
      performances.every((technician) => !technician.stats)
    ) {
      message.replaceChildren(
        el('div', { className: 'note warn' },
          "Stats haven't been calculated yet — click Recalculate now."
        )
      );
    } else {
      message.replaceChildren();
    }
  } catch (error) {
    content.replaceChildren();
    tableBody.replaceChildren();

    showApiError(error, {
      bannerContainer: message
    });
  }
}

// Admin: request asynchronous technician statistics recalculation.
async function handleRecalculation() {
  recalculateButton.disabled = true;

  try {
    await api.post('/api/technicians/performance/recalculations');

    toast('Recalculation started, refresh in a few seconds');

    setTimeout(() => {
      loadPerformance();
    }, 3000);
  } catch (error) {
    showApiError(error);
  } finally {
    recalculateButton.disabled = false;
  }
}

recalculateButton.addEventListener('click', handleRecalculation);

if (user) {
  loadPerformance();
}

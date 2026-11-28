
import { initStaffPage, setNavCount } from '../js/layout.js';
import { api } from '../js/api.js';
import { el, toast, withLoading } from '../js/ui.js';

const user = initStaffPage({ nav: 'notifications', roles: ['admin'] });

const content = document.getElementById('notifications-content');
const filter = document.getElementById('status-filter');
const refreshBtn = document.getElementById('refresh-btn');

let allNotifications = [];

if (user) {
  refreshBtn.addEventListener('click', () => loadNotifications());
  filter.addEventListener('change', () => renderNotifications());

  loadNotifications();
}

async function loadNotifications() {
  await withLoading(refreshBtn, 'Refreshing...', async () => {
    try {
      const result = await api.get('/api/notifications', { auth: true });
      allNotifications = result.notifications || [];

      updateStats();
      renderNotifications();
    } catch (error) {
      content.replaceChildren(
        el('div', { className: 'empty' },
          el('h3', {}, 'Could not load notifications'),
          el('p', {}, error.message || 'An unexpected error occurred.')
        )
      );
      toast('Failed to load notifications', error.message || 'Please try again.', {
        type: 'error',
      });
    }
  });
}

function updateStats() {
  const total = allNotifications.length;
  const queued = allNotifications.filter((n) => n.status === 'queued').length;
  const sent = allNotifications.filter((n) => n.status === 'sent').length;
  const failed = allNotifications.filter((n) => n.status === 'failed').length;

  document.getElementById('stat-total').textContent = total;
  document.getElementById('stat-queued').textContent = queued;
  document.getElementById('stat-sent').textContent = sent;
  document.getElementById('stat-failed').textContent = failed;

  setNavCount('notifications', failed, { alert: failed > 0 });
}

function renderNotifications() {
  const selectedStatus = filter.value;

  const notifications = selectedStatus
    ? allNotifications.filter((n) => n.status === selectedStatus)
    : allNotifications;

  if (!notifications.length) {
    content.replaceChildren(
      el('div', { className: 'empty' },
        el('h3', {}, 'No notifications found'),
        el('p', {}, selectedStatus
          ? `There are no ${selectedStatus} notifications.`
          : 'No notification records are available yet.')
      )
    );
    return;
  }

  const table = el('table', { className: 'tbl' },
    el('thead', {},
      el('tr', {},
        el('th', {}, 'Order'),
        el('th', {}, 'Type / Recipient'),
        el('th', {}, 'Status'),
        el('th', {}, 'Attempts'),
        el('th', {}, 'Created / Sent'),
        el('th', {}, 'Details'),
        el('th', {}, 'Action')
      )
    ),
    el('tbody', {},
      ...notifications.map((n) => createRow(n))
    )
  );

  content.replaceChildren(
    el('div', { className: 'table-wrap' }, table)
  );
}

function createRow(n) {
  const statusBadge = el('span', {
    className: 'badge',
    dataset: { status: n.status },
  }, n.status);

  const orderCell = el('td', {},
    el('strong', {}, `#${n.orderId}`),
    el('small', { className: 'code' }, n.trackingCode || '—')
  );

  const typeCell = el('td', {},
    el('strong', {}, n.type || '—'),
    el('small', {}, n.recipientEmail || '—')
  );

  const statusCell = el('td', {}, statusBadge);
  const attemptsCell = el('td', {}, String(n.attempts ?? 0));

  const datesCell = el('td', {},
    el('small', {}, `Created: ${formatDate(n.createdAt)}`),
    el('small', {}, `Sent: ${n.sentAt ? formatDate(n.sentAt) : '—'}`)
  );

  const detailsCell = el('td', {},
    n.lastError
      ? el('span', { className: 'error-detail' }, n.lastError)
      : el('span', { className: 'muted' }, '—')
  );

  const actionCell = el('td', {});
  if (n.status === 'failed') {
    const retryBtn = el('button', {
      className: 'btn sm primary',
      type: 'button',
    }, 'Retry');

    retryBtn.addEventListener('click', () => retryNotification(n.id, retryBtn));
    actionCell.append(retryBtn);
  } else {
    actionCell.append(el('span', { className: 'muted' }, '—'));
  }

  return el('tr', {},
    orderCell,
    typeCell,
    statusCell,
    attemptsCell,
    datesCell,
    detailsCell,
    actionCell
  );
}

async function retryNotification(id, button) {
  await withLoading(button, 'Retrying...', async () => {
    try {
      const result = await api.post(`/api/notifications/${id}/attempts`, {}, {
        auth: true,
      });

      toast('Retry queued', result.message || 'Notification queued successfully.');
      await loadNotifications();
    } catch (error) {
      toast('Retry failed', error.message || 'Could not retry notification.', {
        type: 'error',
      });
    }
  });
}

function formatDate(value) {
  if (!value) return '—';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';

  return date.toLocaleString();
}

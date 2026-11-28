
import { initStaffPage, setNavCount } from '../js/layout.js';
import { api } from '../js/api.js';
import {
  el, toast, withLoading, dateTime, emptyState, showApiError, clearBanner, skeletonBlock, doneLoading, STATUS_LABELS,
} from '../js/ui.js';

const user = initStaffPage({ nav: 'notifications', roles: ['admin'] });

const content = document.getElementById('notifications-content');
const filter = document.getElementById('status-filter');
const refreshBtn = document.getElementById('refresh-btn');
const message = document.getElementById('page-message');

// Notification types and statuses as people read them (unknown values are shown as-is).
const TYPE_LABELS = {
  quote_ready: 'Quote ready',
  ready_for_pickup: STATUS_LABELS.ready_for_pickup,
  returned_unrepaired: STATUS_LABELS.returned_unrepaired,
  pickup_reminder: 'Pickup reminder',
};
const NOTIFICATION_STATUS_LABELS = { queued: 'Queued', sent: 'Sent', failed: 'Failed' };
const typeLabel = (type) => TYPE_LABELS[type] || type || '—';
const statusText = (status) => NOTIFICATION_STATUS_LABELS[status] || status;

let allNotifications = [];

if (user) {
  refreshBtn.addEventListener('click', () => loadNotifications());
  filter.addEventListener('change', () => renderNotifications());

  loadNotifications();
}

async function loadNotifications() {
  if (!allNotifications.length) skeletonBlock(content, 4);
  await withLoading(refreshBtn, 'Refreshing...', async () => {
    try {
      const result = await api.get('/api/notifications', { auth: true });
      allNotifications = result.notifications || [];

      clearBanner(message);
      updateStats();
      renderNotifications();
    } catch (error) {
      content.replaceChildren(
        emptyState({ title: "Couldn't load notifications", text: 'Use Refresh to try again.' })
      );
      showApiError(error, { bannerContainer: message });
    } finally {
      doneLoading(content);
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
      emptyState({
        title: 'No notifications found',
        text: selectedStatus
          ? `There are no ${statusText(selectedStatus).toLowerCase()} notifications.`
          : 'No notification records are available yet.',
      })
    );
    return;
  }

  // Hide Details / Action when every row would only show a dash.
  const columns = {
    details: notifications.some((n) => n.lastError),
    action: notifications.some((n) => n.status === 'failed'),
  };

  const table = el('table', { className: 'tbl' },
    el('thead', {},
      el('tr', {},
        el('th', { scope: 'col' }, 'Order'),
        el('th', { scope: 'col' }, 'Type / recipient'),
        el('th', { scope: 'col' }, 'Status'),
        el('th', { scope: 'col', className: 'num' }, 'Attempts'),
        el('th', { scope: 'col' }, 'Created / sent'),
        columns.details ? el('th', { scope: 'col' }, 'Details') : null,
        columns.action ? el('th', { scope: 'col' }, 'Action') : null
      )
    ),
    el('tbody', {},
      ...notifications.map((n) => createRow(n, columns))
    )
  );

  content.replaceChildren(
    el('div', { className: 'table-wrap' }, table)
  );
}

function createRow(n, columns) {
  const statusBadge = el('span', {
    className: 'badge',
    dataset: { status: n.status },
  }, statusText(n.status));

  const orderCell = el('td', {},
    el('strong', {}, `#${n.orderId}`),
    el('small', { className: 'code' }, n.trackingCode || '—')
  );

  const typeCell = el('td', {},
    el('strong', {}, typeLabel(n.type)),
    el('small', {}, n.recipientEmail || '—')
  );

  const statusCell = el('td', {}, statusBadge);
  const attemptsCell = el('td', { className: 'num' }, String(n.attempts ?? 0));

  const datesCell = el('td', {},
    el('small', {}, `Created: ${formatDate(n.createdAt)}`),
    el('small', {}, `Sent: ${n.sentAt ? formatDate(n.sentAt) : '—'}`)
  );

  const detailsCell = !columns.details ? null : el('td', {},
    n.lastError
      ? el('span', { className: 'error-detail' }, n.lastError)
      : el('span', { className: 'muted' }, '—')
  );

  const actionCell = columns.action ? el('td', {}) : null;
  if (!actionCell) {
    // column hidden: no failed rows
  } else if (n.status === 'failed') {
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
        type: 'err',
      });
    }
  });
}

/** Same format as the staff pages: "24 Nov, 22:02". */
function formatDate(value) {
  if (!value) return '—';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';

  return dateTime(date);
}

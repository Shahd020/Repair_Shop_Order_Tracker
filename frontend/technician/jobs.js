import { api } from '../js/api.js';
import { initStaffPage } from '../js/layout.js';
import {
  el,
  statusBadge,
  statusLabel,
  priorityTag,
  shortDate,
  skeletonBlock,
  doneLoading,
  emptyState,
  showApiError,
  showBanner,
  clearBanner,
  withLoading,
  deviceLabel,
  toast,
} from '../js/ui.js';

const user = initStaffPage({ nav: 'jobs', roles: ['technician'] });

if (user) {
  const panel = document.getElementById('placeholder');
  const subtitle = document.getElementById('page-subtitle');

  const message = el('div', { id: 'page-message' });
  const jobsList = el('div', {
    id: 'jobs-list',
    className: 'jobs-list',
    'aria-live': 'polite',
  });

  panel.replaceChildren(message, jobsList);

  if (!user.technicianId) {
    showBanner(
      message,
      'Technician profile not found',
      'Please log out and sign in again. If the problem continues, contact an administrator.',
      'err',
    );
  } else {
    loadJobs();
  }

  async function loadJobs() {
    clearBanner(message);
    skeletonBlock(jobsList, 4);

    try {
      const response = await api.get(
        `/api/technicians/${user.technicianId}/jobs`,
      );

      const result = response.result ?? response;
      const jobs = Array.isArray(result.jobs) ? result.jobs : [];

      if (subtitle) {
        subtitle.textContent =
          `${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'} assigned to you`;
      }

      if (jobs.length === 0) {
        jobsList.replaceChildren(
          emptyState({
            title: 'No jobs assigned yet',
            text: 'Your assigned repair jobs will appear here.',
          }),
        );
        doneLoading(jobsList);
        return;
      }

      // Fetch customer names and permitted status transitions for each job.
      const details = await Promise.allSettled(
        jobs.map((job) => api.get(`/api/orders/${job.orderId}`)),
      );

      const enrichedJobs = jobs.map((job, index) => ({
        ...job,
        detail:
          details[index].status === 'fulfilled'
            ? details[index].value
            : null,
      }));

      // Overdue first, then priority, then earliest due date.
      const priorityRank = { High: 0, Medium: 1, Low: 2 };

      enrichedJobs.sort((a, b) => {
        if (a.isOverdue !== b.isOverdue) {
          return a.isOverdue ? -1 : 1;
        }

        const priorityDifference =
          (priorityRank[a.priority] ?? 3) -
          (priorityRank[b.priority] ?? 3);

        if (priorityDifference !== 0) return priorityDifference;

        return new Date(a.dueAt) - new Date(b.dueAt);
      });

      const detailFailure = details.find(
        (item) => item.status === 'rejected',
      );

      if (detailFailure) {
        showApiError(detailFailure.reason, { bannerContainer: message });
      }

      jobsList.replaceChildren(
        ...enrichedJobs.map(createJobCard),
      );

      doneLoading(jobsList);
    } catch (error) {
      jobsList.replaceChildren();
      doneLoading(jobsList);

      showApiError(error, { bannerContainer: message });
    }
  }

  function createJobCard(job) {
    const detail = job.detail;
    const customerName = detail?.customer?.name || '';
    const customerFirstName =
      customerName.trim().split(/\s+/)[0] || 'Unavailable';

    const currentStatus = detail?.status || job.status;
    const nextStatuses = Array.isArray(detail?.nextStatuses)
      ? detail.nextStatuses.filter((status) => status !== 'cancelled')
      : [];

    const dueDate = job.dueAt
      ? shortDate(job.dueAt)
      : 'Not specified';

    const card = el('article', {
      className: `job-card${job.isOverdue ? ' job-card-overdue' : ''}`,
    });

    const top = el(
      'div',
      { className: 'job-card-top' },
      el(
        'div',
        {},
        el('span', { className: 'job-tracking' }, job.trackingCode || `Order #${job.orderId}`),
        el('h2', {}, `${deviceLabel(job.deviceType) || 'Device'}${job.deviceModel ? ` · ${job.deviceModel}` : ''}`),
      ),
      el(
        'div',
        { className: 'job-badges' },
        priorityTag(job.priority),
        statusBadge(currentStatus),
      ),
    );

    const metadata = el(
      'div',
      { className: 'job-metadata' },
      el('p', {}, el('strong', {}, 'Customer: '), customerFirstName),
      el('p', {}, el('strong', {}, 'Due date: '), dueDate),
    );

    if (job.isOverdue) {
      metadata.append(
        el('p', { className: 'job-overdue-label', role: 'status' }, 'Overdue — needs attention'),
      );
    }

    const actions = el('div', { className: 'job-actions' });

    if (nextStatuses.length > 0) {
      actions.append(el('h3', {}, 'Move to next status'));

      for (const nextStatus of nextStatuses) {
        const button = el(
          'button',
          {
            className: 'btn primary',
            type: 'button',
            'aria-label': `Move ${job.trackingCode || `order ${job.orderId}`} to ${statusLabel(nextStatus)}`,
            onclick: () => updateJobStatus(job, nextStatus, button),
          },
          `Move to ${statusLabel(nextStatus)}`,
        );

        actions.append(button);
      }
    } else {
      actions.append(
        el('p', { className: 'job-no-actions' },
          detail
            ? 'No manual status update is available at this stage.'
            : 'Status actions are temporarily unavailable.',
        ),
      );
    }

    card.append(top, metadata, actions);
    return card;
  }

  async function updateJobStatus(job, nextStatus, button) {
    try {
      await withLoading(button, 'Updating…', () =>
        api.patch(`/api/orders/${job.orderId}/status`, {
          status: nextStatus,
        }),
      );

      toast(
        'Job status updated',
        `${job.trackingCode || `Order #${job.orderId}`} is now ${statusLabel(nextStatus)}.`,
      );

      await loadJobs();
    } catch (error) {
      showApiError(error);
    }
  }
}
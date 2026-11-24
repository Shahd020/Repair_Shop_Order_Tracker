// PLACEHOLDER for "My jobs" — the real screen belongs to Jomana (Service 3).
// user.technicianId (from the login response) is the id for GET /api/technicians/:id/jobs.
import { initStaffPage } from '../js/layout.js';
import { emptyState } from '../js/ui.js';

const user = initStaffPage({ nav: 'jobs', roles: ['technician'] });

if (user) {
  document.getElementById('placeholder').append(emptyState({
    title: 'Your job queue is coming soon',
    text: `Signed in as ${user.name}. Technician id ${user.technicianId ?? '—'} will load GET /api/technicians/${user.technicianId ?? ':id'}/jobs.`,
  }));
}

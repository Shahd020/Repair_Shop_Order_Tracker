// PLACEHOLDER for the admin Orders screen (Phase 2, owner: Shahd).
// Proves the login → redirect → sidebar flow works.
import { initStaffPage } from '../js/layout.js';
import { emptyState } from '../js/ui.js';

const user = initStaffPage({ nav: 'orders', roles: ['admin', 'technician'] });

if (user) {
  document.getElementById('placeholder').append(emptyState({
    title: 'The order list arrives in Phase 2',
    text: `Signed in as ${user.name} (${user.role}). The API is ready: GET /api/orders on port 3001.`,
  }));
}

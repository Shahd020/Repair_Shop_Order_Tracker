// Example page script — copy next to your page (e.g. admin/orders.js) and change it.
import { initStaffPage, setNavCount } from '../js/layout.js';
import { toast } from '../js/ui.js';

// nav = which sidebar link is active; roles = who may open this page.
const user = initStaffPage({ nav: 'orders', roles: ['admin', 'technician'] });

if (user) {
  // Load your page data here with api.get(...), show skeletons while waiting, etc.
  setNavCount('orders', 23);
  if (user.role === 'admin') setNavCount('notifications', 2, { alert: true });
  document.getElementById('primary-action').addEventListener('click', () => toast('Primary action clicked'));
}

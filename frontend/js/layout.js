// =====================================================================
// Shared staff layout — sidebar with ALL navigation (Team 02)
// Nobody needs to edit this file to add their page: every link already exists.
//
// In your page's JS (e.g. frontend/admin/orders.js):
//   import { initStaffPage, setNavCount } from '../js/layout.js';
//   const user = initStaffPage({ nav: 'orders', roles: ['admin', 'technician'] });
//   if (user) { /* load the page data */ }
//
// The HTML page only needs:   <div class="app"> <main class="main" id="main"> ... </main> </div>
// (copy frontend/templates/staff-page.html). The sidebar is inserted before <main>.
//
// Hiding links / redirecting is only for convenience — the SERVER checks the role on every request.
// =====================================================================
import { el, icon } from './ui.js';
import { getToken, getUser, clearSession } from './api.js';
import { LOGIN_PAGE } from './config.js';

/** Every staff page. Page files live at these paths; owner = who builds the page. */
export const NAV = [
  { key: 'orders', label: 'Orders', href: '/admin/orders.html', roles: ['admin'], // technicians use My jobs
    icon: ['M4 6h16M4 12h16M4 18h10'] },                                                      // Shahd
  { key: 'jobs', label: 'My jobs', href: '/technician/jobs.html', roles: ['technician'],
    icon: ['M9 3h6v3H9z', 'M7 4.5H5V21h14V4.5h-2', 'M9 12h6M9 16h4'] },                       // Jomana
  { key: 'technicians', label: 'Technicians', href: '/admin/technicians.html', roles: ['admin'],
    icon: ['M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M4 20c1.5-4 14.5-4 16 0'] },                 // Jomana
  { key: 'performance', label: 'Performance', href: '/admin/performance.html', roles: ['admin'],
    icon: ['M4 20V10M10 20V4M16 20v-7M22 20H2'] },                                            // Jomana
  { key: 'notifications', label: 'Notifications', href: '/admin/notifications.html', roles: ['admin'],
    icon: ['M4 6h16v12H4z', 'M4 7l8 6 8-6'] },                                                // Engy
];

const ROLE_LABELS = { admin: 'Admin', technician: 'Technician' };

/** Each role's start page after login. */
export function homeFor(role) {
  return role === 'technician' ? '/technician/jobs.html' : '/admin/orders.html';
}

/** Log out: forget the token and go to the login page. */
export function logout() {
  clearSession();
  window.location.assign(LOGIN_PAGE);
}

/**
 * Make sure a staff member is logged in with an allowed role.
 * Not logged in → login page. Wrong role → their own start page. Returns the user or null.
 */
export function requireStaff(roles = ['admin', 'technician']) {
  const user = getUser();
  if (!getToken() || !user) {
    window.location.replace(LOGIN_PAGE);
    return null;
  }
  if (!roles.includes(user.role)) {
    window.location.replace(homeFor(user.role));
    return null;
  }
  return user;
}

function initials(name = '') {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
}

/** Insert the sidebar into .app, before <main>. activeKey = one of the NAV keys. */
export function mountSidebar(activeKey, user) {
  const links = NAV.filter((item) => item.roles.includes(user.role)).map((item) =>
    el('a', { href: item.href, 'aria-current': item.key === activeKey ? 'page' : null, dataset: { nav: item.key } },
      icon(item.icon),
      item.label,
      el('span', { className: 'nav-count', hidden: true })));

  const side = el('aside', { className: 'side' },
    el('div', { className: 'brand' }, el('span', { className: 'mark', 'aria-hidden': 'true' }, 'RS'),
      el('div', { className: 'brand-name' }, 'Order Tracker')),
    el('nav', { 'aria-label': 'Main' }, links),
    el('div', { className: 'me' },
      el('span', { className: 'av', 'aria-hidden': 'true' }, initials(user.name)),
      el('div', {}, el('b', {}, user.name || 'Staff'), el('small', {}, ROLE_LABELS[user.role] || user.role)),
      el('button', { className: 'btn ghost sm', type: 'button', onclick: logout }, 'Log out')));

  document.querySelector('.app').prepend(side);
}

/**
 * Show a number next to a nav link (e.g. open orders, failed notifications).
 * alert: true → red pill (use for things that need attention). 0/null hides it.
 */
export function setNavCount(key, count, { alert = false } = {}) {
  const badge = document.querySelector(`.side a[data-nav="${key}"] .nav-count`);
  if (!badge) return;
  badge.hidden = !count;
  badge.textContent = count ? String(count) : '';
  badge.classList.toggle('alert', Boolean(alert));
}

/** One call per staff page: check login/role, add the sidebar, return the user (or null). */
export function initStaffPage({ nav, roles }) {
  const user = requireStaff(roles);
  if (user) mountSidebar(nav, user);
  return user;
}

// Staff login page (frontend/index.html) - owner: Shahd (Service 1).
// POST /api/auth/login -> save the session the way api.js/layout.js expect -> go to the
// role's start page (admin -> /admin/orders.html, technician -> /technician/jobs.html).
import { api, saveSession, getToken, getUser } from './api.js';
import { homeFor } from './layout.js';
import {
  enableInlineValidation, checkForm, showApiError, showBanner, clearBanner, withLoading,
} from './ui.js';

const form = document.getElementById('login-form');
const button = document.getElementById('login-button');
const message = document.getElementById('login-message');

// Already signed in (token still in this tab) -> go straight to the start page.
const existingUser = getUser();
if (getToken() && existingUser) {
  window.location.replace(homeFor(existingUser.role));
}

// api.js sends people here with ?expired=1 when their token was refused.
if (new URLSearchParams(window.location.search).has('expired')) {
  showBanner(message, 'Your session has expired.', 'Please sign in again.');
}

enableInlineValidation(form); // check each field when the user leaves it

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearBanner(message);
  if (!checkForm(form)) return; // shows every field error, focuses the first one

  const email = form.elements.email.value.trim();
  const password = form.elements.password.value; // exactly as typed - never trimmed

  try {
    // withLoading disables the button ("Signing in...") so a double click can't send twice.
    await withLoading(button, 'Signing in…', async () => {
      // auth: false -> no old token is sent, and a 401 here must not redirect.
      const data = await api.post('/api/auth/login', { email, password }, { auth: false });
      saveSession(data.token, data.user);
      window.location.replace(homeFor(data.user.role));
    });
  } catch (err) {
    if (err.status === 401) {
      // The backend's own message: "Email or password is incorrect."
      showBanner(message, err.message, '', 'err');
      form.elements.password.value = '';
      form.elements.password.focus();
    } else {
      // 400 with a field -> under that field; anything else -> red banner (never raw JSON).
      showApiError(err, { form, bannerContainer: message });
    }
  }
});

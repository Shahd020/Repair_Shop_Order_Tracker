// Repair Shop Order Tracker - shared UI helpers (Team 02)
// The JavaScript half of components.css: builds and controls toasts, the
// confirm dialog, badges, field errors, loading states and empty states.
//
// Use it as an ES module from any page:
//   <script type="module" src="/js/orders.js"></script>
//   // inside orders.js:
//   import { toast, confirmDialog, statusBadge } from './ui.js';
//
// SAFETY RULE: data from the backend is only ever put on the page with
// textContent (inside el()), never innerHTML - so a customer name like
// "<script>..." shows as plain text instead of running (prevents XSS).


// 1. Building elements safely

/**
 * Create an element in one line.
 *   el('td', { className: 'code' }, 'RS-7K4Q9P')
 *   el('button', { className: 'btn', type: 'button', onclick: save }, 'Save')
 * - attrs: className, dataset {...}, on<event> functions, anything else -> setAttribute.
 * - children: strings (added as TEXT, never HTML), elements, or arrays of them. null is skipped.
 */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'className') node.className = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    // style via the CSSOM, not setAttribute: our CSP (style-src 'self') blocks inline style attributes.
    else if (key === 'style') node.style.cssText = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/** Inline SVG line icon from path strings (our own constant shapes, not user data). */
export function icon(paths, className = 'icon') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true'); // decorative: the text next to it carries the meaning
  for (const d of [].concat(paths)) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

export const ICONS = {
  inbox: ['M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M3 9h18M8 13h8M8 16h5'],
  search: ['M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12z', 'M20 20l-4-4'],
};


// 2. Statuses, badges, priority

// The ONE place that turns a database status into words people read.
// Order = the normal repair path (used by the customer stepper).
export const STATUS_LABELS = {
  received: 'Received',
  diagnosing: 'Diagnosing',
  awaiting_approval: 'Awaiting approval',
  in_repair: 'In repair',
  ready_for_pickup: 'Ready for pickup',
  collected: 'Collected',
  returned_unrepaired: 'Returned unrepaired',
  cancelled: 'Cancelled',
};
export const STATUS_PATH = ['received', 'diagnosing', 'awaiting_approval', 'in_repair', 'ready_for_pickup', 'collected'];

/** Readable label for a status; unknown values are shown as-is rather than hidden. */
export function statusLabel(status) {
  return STATUS_LABELS[status] || String(status);
}

/** <span class="badge" data-status="in_repair">In repair</span> - colour comes from components.css. */
export function statusBadge(status) {
  return el('span', { className: 'badge', dataset: { status } }, statusLabel(status));
}

/** Red outline badge. daysLate optional: "Overdue - 2 days". */
export function overdueBadge(daysLate) {
  const text = daysLate > 0 ? `Overdue · ${daysLate} ${daysLate === 1 ? 'day' : 'days'}` : 'Overdue';
  return el('span', { className: 'badge overdue' }, text);
}

export function warrantyBadge(small = false) {
  return el('span', { className: small ? 'badge warranty xs' : 'badge warranty' }, 'Warranty');
}

/** High / Medium / Low with its coloured square. */
export function priorityTag(priority) {
  return el('span', { className: 'pri', dataset: { priority } }, priority);
}


// 3. Formatting (codes, money, dates)

/** Device types (= technician specializations) as people read them: 'phone' -> "Phone". */
export const DEVICE_LABELS = { phone: 'Phone', laptop: 'Laptop', tablet: 'Tablet', console: 'Console' };
export function deviceLabel(type) {
  if (!type) return '';
  return DEVICE_LABELS[type] || String(type).charAt(0).toUpperCase() + String(type).slice(1);
}

/** 1396.5 -> "1,396.50 EGP" (put it in an element with class "mono"). */
export function money(amount, withCurrency = true) {
  const text = Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return withCurrency ? `${text} EGP` : text;
}

/** ISO date string -> "24 Nov". */
export function shortDate(iso) {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** ISO date string -> "20 Nov, 16:40" (used in the status timeline). */
export function dateTime(iso) {
  const d = new Date(iso);
  return `${shortDate(d)}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}


// 4. Toasts (bottom-right, auto-hide after 4 s)

function toastStack() {
  let stack = document.querySelector('.toast-stack');
  if (!stack) {
    stack = el('div', { className: 'toast-stack' });
    document.body.append(stack);
  }
  return stack;
}

/**
 * toast('Order RS-7K4Q9P created', 'Customer will get the tracking code by email.')
 * toast('Technician is at full capacity', err.message, { type: 'err' })
 * Success toasts use role="status" (read politely); errors use role="alert" (read immediately).
 */
export function toast(title, message = '', { type = 'ok', duration = 4000 } = {}) {
  const box = el('div',
    { className: type === 'err' ? 'toast err' : 'toast', role: type === 'err' ? 'alert' : 'status' },
    el('b', {}, title),
    message ? el('span', {}, message) : null,
  );
  toastStack().append(box);
  setTimeout(() => box.remove(), duration);
  return box;
}


// 5. Banner (message that stays on the page)

/**
 * showBanner(document.querySelector('#page-message'), 'Could not load orders.', 'Check your connection and try again.', 'err')
 * Replaces whatever banner was in the container. clearBanner(container) removes it.
 */
export function showBanner(container, title, message = '', type = 'warn') {
  container.replaceChildren(
    el('div', { className: type === 'err' ? 'banner err' : 'banner', role: 'alert' },
      el('b', {}, title), message ? ` ${message}` : null),
  );
}
export function clearBanner(container) {
  container.replaceChildren();
}


// 6. Confirm dialog (replaces the browser's confirm())

/**
 * Ask before something important happens. Returns a Promise -> true (confirmed) / false.
 *   const ok = await confirmDialog({
 *     title: 'Cancel order RS-QW4N7E?',
 *     message: 'The order moves to Cancelled and the customer is emailed. This can\'t be undone.',
 *     confirmText: 'Cancel order', cancelText: 'Keep order', danger: true,
 *   });
 *   if (!ok) return;
 * Uses the native <dialog>: showModal() keeps keyboard focus inside it, Esc = cancel.
 * Focus starts on the SAFE button (cancel), so pressing Enter by accident does nothing harmful.
 */
export function confirmDialog({ title, message, confirmText = 'Confirm', cancelText = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    const titleId = `dlg-title-${Date.now()}`;
    const cancelBtn = el('button', { className: 'btn ghost', type: 'button' }, cancelText);
    const confirmBtn = el('button', { className: danger ? 'btn danger' : 'btn primary', type: 'button' }, confirmText);

    const dialog = el('dialog', { className: 'dialog', 'aria-labelledby': titleId },
      el('h2', { id: titleId }, title),
      el('p', {}, message),
      el('div', { className: 'btn-row end' }, cancelBtn, confirmBtn),
    );

    let answer = false;
    cancelBtn.addEventListener('click', () => dialog.close());
    confirmBtn.addEventListener('click', () => { answer = true; dialog.close(); });
    // 'close' fires for both buttons AND for Esc - one place to clean up.
    dialog.addEventListener('close', () => { dialog.remove(); resolve(answer); });

    document.body.append(dialog);
    dialog.showModal();
    cancelBtn.focus();
  });
}


/**
 * Keep Tab / Shift+Tab cycling inside an open dialog. showModal() already makes the page
 * behind it inert, but Tab on the last control would still move focus out to the browser bar.
 */
export function trapFocus(dialog) {
  dialog.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const items = [...dialog.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')]
      .filter((n) => !n.disabled && n.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
}


// 7. Form fields: errors and inline validation
// Field markup (see components.css section 4):
//   <div class="field">
//     <label for="phone">Customer phone <em>*</em></label>
//     <input id="phone" name="phone" required pattern="01[0125][0-9]{8}"
//            data-error="Enter an Egyptian mobile number, e.g. 01012345678"
//            aria-describedby="phone-hint">
//     <small class="field-hint" id="phone-hint">e.g. 01012345678</small>
//   </div>

function hintFor(input) {
  const field = input.closest('.field');
  let hint = field && field.querySelector('.field-hint');
  if (field && !hint) { // field had no hint text: create one to hold the error
    hint = el('small', { className: 'field-hint', id: `${input.id || input.name}-hint` });
    field.append(hint);
    input.setAttribute('aria-describedby', hint.id);
  }
  return hint;
}

/** Show an error under a field: red border + message (read out by screen readers). */
export function setFieldError(input, message) {
  const hint = hintFor(input);
  if (!hint) return;
  if (!('original' in hint.dataset)) hint.dataset.original = hint.textContent; // remember the format hint
  hint.textContent = message;
  input.setAttribute('aria-invalid', 'true');
  input.closest('.field').classList.add('has-error');
}

/** Remove the error and put the original format hint back. */
export function clearFieldError(input) {
  const field = input.closest('.field');
  const hint = field && field.querySelector('.field-hint');
  if (hint && 'original' in hint.dataset) hint.textContent = hint.dataset.original;
  input.removeAttribute('aria-invalid');
  if (field) field.classList.remove('has-error');
}

/** Our message for an invalid input: data-error="..." if given, else the browser's own message. */
function messageFor(input) {
  if (input.validity.valueMissing) return input.dataset.errorRequired || 'This field is required.';
  return input.dataset.error || input.validationMessage;
}

/**
 * Turn on inline validation for a form: check each field when the user leaves it (blur),
 * and clear the error as soon as they fix it. Uses the HTML rules on the inputs
 * (required, pattern, min, max, maxlength, type="email") - the SERVER still validates everything.
 */
export function enableInlineValidation(form) {
  form.noValidate = true; // we show our own messages instead of the browser's pop-up bubbles
  form.addEventListener('focusout', (e) => {
    const input = e.target;
    if (!input.willValidate) return;
    if (input.checkValidity()) clearFieldError(input); else setFieldError(input, messageFor(input));
  });
  form.addEventListener('input', (e) => {
    if (e.target.getAttribute('aria-invalid') === 'true' && e.target.checkValidity()) clearFieldError(e.target);
  });
}

/** Check every field before submitting. Shows all errors, focuses the first bad field, returns true/false. */
export function checkForm(form) {
  let firstBad = null;
  for (const input of form.elements) {
    if (!input.willValidate) continue;
    if (input.checkValidity()) clearFieldError(input);
    else {
      setFieldError(input, messageFor(input));
      firstBad = firstBad || input;
    }
  }
  if (firstBad) firstBad.focus();
  return !firstBad;
}


// 8. Showing backend errors

/**
 * Show an error that came back from our API - never raw JSON.
 * apiError = { status, code, message, field? } (built from { "error": { "code", "message" } }).
 * - 400 with a field name that exists in the form -> message under that field.
 * - everything else (400 without field, 401, 403, 404, 409, 429, 500) -> red toast,
 *   or a banner if a container is given (use a banner when the whole page failed to load).
 */
export function showApiError(apiError, { form = null, bannerContainer = null } = {}) {
  const message = (apiError && apiError.message) || 'Something went wrong. Please try again.';
  if (form && apiError && apiError.status === 400 && apiError.field) {
    const input = form.elements.namedItem(apiError.field);
    if (input && input.closest && input.closest('.field')) {
      setFieldError(input, message);
      input.focus();
      return;
    }
  }
  const title = TITLES[apiError && apiError.status] || 'Something went wrong';
  if (bannerContainer) showBanner(bannerContainer, title, message, 'err');
  else toast(title, message, { type: 'err', duration: 6000 }); // errors stay a bit longer to be read
}

const TITLES = {
  400: 'Please check the details',
  401: 'Please log in again',
  403: 'You don\'t have access to this',
  404: 'Not found',
  409: 'That can\'t be done right now',
  415: 'Unsupported file type',
  429: 'Too many attempts',
  500: 'Server problem',
};


// 9. Loading states

/**
 * Disable a button and change its text while a request runs, then restore it - even if it fails.
 *   await withLoading(saveBtn, 'Saving...', () => api.post('/api/orders', data));
 * Stops double-clicks creating two orders.
 */
export async function withLoading(button, loadingText, task) {
  const original = button.textContent;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  button.textContent = loadingText;
  try {
    return await task();
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    button.textContent = original;
  }
}

/** Fill a table body with grey pulsing rows while data loads. */
export function skeletonRows(tbody, columns, rows = 4) {
  const widths = ['70%', '90%', '55%', '80%'];
  tbody.replaceChildren(...Array.from({ length: rows }, (_, r) =>
    el('tr', { 'aria-hidden': 'true' },
      Array.from({ length: columns }, (_, c) =>
        el('td', {}, el('div', { className: 'skel' }, el('i', { style: `width:${widths[(r + c) % widths.length]}` })))),
    )));
  tbody.closest('table')?.setAttribute('aria-busy', 'true');
}

/** Grey pulsing lines inside any container (panel, card). */
export function skeletonBlock(container, lines = 3) {
  const widths = ['100%', '80%', '60%', '90%'];
  container.replaceChildren(el('div', { className: 'skel', 'aria-hidden': 'true' },
    Array.from({ length: lines }, (_, i) => el('i', { style: `width:${widths[i % widths.length]}` }))));
  container.setAttribute('aria-busy', 'true');
}

/** Call when loading is finished (screen readers announce the new content). */
export function doneLoading(container) {
  container.removeAttribute('aria-busy');
  container.closest('table')?.removeAttribute('aria-busy');
}


// 10. Empty state

/**
 * emptyState({ title: 'No overdue orders', text: 'Everything is on schedule...',
 *              actionText: 'Register order', onAction: openForm })
 * Returns an element - put it in the page (or in a table cell with colSpan).
 */
export function emptyState({ title, text = '', actionText = '', onAction = null, iconPaths = ICONS.inbox }) {
  return el('div', { className: 'empty' },
    el('div', { className: 'empty-icon' }, icon(iconPaths, '')),
    el('b', {}, title),
    text ? el('span', { className: 'muted' }, text) : null,
    actionText && onAction ? el('button', { className: 'btn primary', type: 'button', onclick: onAction }, actionText) : null,
  );
}

/** Put an empty state inside a table body, spanning all columns. */
export function emptyTable(tbody, columns, options) {
  tbody.replaceChildren(el('tr', {}, el('td', { colspan: columns }, emptyState(options))));
  doneLoading(tbody);
}

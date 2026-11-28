import { api } from '../js/api.js';
import {
  el, toast, showApiError, statusBadge, STATUS_PATH,
  statusLabel, money, withLoading, dateTime, deviceLabel, priorityTag, confirmDialog, enableInlineValidation, checkForm
} from '../js/ui.js';
import { TURNSTILE_SITE_KEY } from '../js/config.js';

const root = document.querySelector('#portal');

let currentCode = '';
let currentPhone = '';
let turnstileToken = '';
let lastOrder = null;

function makeButton(text, className = 'btn') {
  return el('button', { type: 'button', className }, text);
}

function loadTurnstile() {
  return new Promise((resolve, reject) => {
    if (window.turnstile) return resolve();

    if (document.querySelector('#turnstile-script')) {
      const check = setInterval(() => {
        if (window.turnstile) {
          clearInterval(check);
          resolve();
        }
      }, 100);

      setTimeout(() => {
        clearInterval(check);
        if (!window.turnstile) reject(new Error('Turnstile failed to load'));
      }, 10000);

      return;
    }

    const script = document.createElement('script');
    script.id = 'turnstile-script';
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
}

function renderLookup() {
  const form = el('form', { id: 'tracking-form', className: 'portal-card' });

  const code = el('input', {
    id: 'track-code',
    name: 'code',
    required: true,
    placeholder: 'RS-7K4Q9P',
    maxLength: 9,
    pattern: '[Rr][Ss]-[2-9A-HJ-NP-Za-hj-np-z]{6}',
    autocomplete: 'off',
    'data-error': 'Enter a valid tracking code.',
    'aria-describedby': 'track-code-hint'
  });

  const phone = el('input', {
    id: 'track-phone',
    name: 'phone',
    type: 'text',
    required: true,
    placeholder: 'Last 4 digits',
    maxLength: 4,
    pattern: '[0-9]{4}',
    inputmode: 'numeric',
    autocomplete: 'off',
    'data-error': 'Enter exactly 4 digits.',
    'aria-describedby': 'track-phone-hint'
  });

  const codeField = el('div', { className: 'field' },
    el('label', { for: 'track-code' }, 'Tracking code'),
    code,
    el('small', { className: 'field-hint', id: 'track-code-hint' }, 'e.g. RS-7K4Q9P')
  );

  const phoneField = el('div', { className: 'field' },
    el('label', { for: 'track-phone' }, 'Last 4 digits of your phone'),
    phone,
    el('small', { className: 'field-hint', id: 'track-phone-hint' }, 'Enter 4 digits')
  );

  const button = makeButton('Track repair', 'btn primary');
  button.type = 'submit';

  const widget = el('div', { id: 'turnstile-widget' });

  form.append(codeField, phoneField, widget, button);

  enableInlineValidation(form);
  root.append(form);

  let widgetReady = false;

  loadTurnstile()
    .then(() => {
      window.turnstile.render(widget, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: token => {
          turnstileToken = token;
        },
        'expired-callback': () => {
          turnstileToken = '';
        },
        'error-callback': () => {
          turnstileToken = '';
        }
      });

      widgetReady = true;
    })
    .catch(() => {
      widget.textContent = 'Security verification could not load. Please refresh the page.';
    });

  form.addEventListener('submit', async event => {
    event.preventDefault();

    if (!checkForm(form)) return;

    if (!widgetReady || !turnstileToken) {
      toast('Verification required', 'Please complete the security verification.', { type: 'err' });
      return;
    }

    const trackingCode = code.value.trim().toUpperCase();
    const digits = phone.value.trim();

    currentCode = trackingCode;
    currentPhone = digits;

    await withLoading(button, 'Searching…', async () => {
      try {
        const order = await api.get(
          `/api/tracking/${encodeURIComponent(trackingCode)}?phone=${encodeURIComponent(digits)}`,
          {
            auth: false,
            headers: { 'X-Turnstile-Token': turnstileToken }
          }
        );

        renderOrder(order);

        turnstileToken = '';
        window.turnstile.reset();
      } catch (error) {
        showApiError(error);
        turnstileToken = '';

        if (window.turnstile) window.turnstile.reset();
      }
    });
  });
}

function renderTimeline(order) {
  const timeline = el('div', { className: 'portal-timeline' });

  const currentIndex = STATUS_PATH.indexOf(order.status);

  STATUS_PATH.forEach((status, index) => {
    const completed = index <= currentIndex;
    const historyItem = (order.timeline || []).find(item => item.toStatus === status);

    const item = el('div', {
      className: `timeline-item ${completed ? 'completed' : ''}`
    });

    item.append(
      el('div', { className: 'timeline-marker' }),
      el('div', { className: 'timeline-content' },
        el('strong', {}, statusLabel(status)),
        historyItem
          ? el('small', {}, dateTime(historyItem.changedAt))
          : el('small', {}, index === currentIndex ? 'Current status' : 'Pending')
      )
    );

    timeline.append(item);
  });

  return timeline;
}


  function renderQuote(order, container) {
  if (!order.quote) return;

  const quote = order.quote;
  const card = el('section', { className: 'portal-card quote-card' });

  card.append(
    el('h2', {}, 'Repair quote'),
    el('p', {}, quote.diagnosis || 'No diagnosis provided.'),

    el('div', { className: 'quote-row' },
      el('span', {}, 'Parts cost'),
      el('span', {}, money(quote.partsCost))
    ),

    el('div', { className: 'quote-row' },
      el('span', {}, 'Labour hours'),
      el('span', {}, String(quote.labourHours))
    ),

    el('div', { className: 'quote-row' },
      el('span', {}, 'Labour rate'),
      el('span', {}, money(quote.labourRate))
    ),

    el('div', { className: 'quote-row' },
      el('span', {}, 'Tax'),
      el('span', {}, money(quote.tax))
    ),

    el('div', { className: 'quote-total' },
      el('span', {}, 'Total'),
      el('span', {}, money(quote.total))
    )
  );

  if (quote.exceedsEstimate) {
    card.append(
      el('p', { className: 'portal-warning' }, 'This quote exceeds the original estimate.')
    );
  }

  if (quote.decision === 'pending' && order.status === 'awaiting_approval') {
    const approve = makeButton('Approve quote', 'btn primary');
    const reject = makeButton('Reject quote', 'btn danger');

    approve.addEventListener('click', () => decideQuote('approved', approve));
    reject.addEventListener('click', () => decideQuote('rejected', reject));

    card.append(
      el('p', {}, 'Please review the quote and choose whether to proceed.'),
      approve,
      reject
    );
  } else {
    const DECISIONS = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };
    card.append(el('p', {}, `Decision: ${DECISIONS[quote.decision] || quote.decision || 'Not available'}`));
  }

  container.append(card);
}

async function decideQuote(decision, button) {
  if (decision === 'rejected') {
    const ok = await confirmDialog({
      title: 'Reject this quote?',
      message: 'The repair will not go ahead and the device will be returned to you unrepaired.',
      confirmText: 'Reject quote',
      cancelText: 'Go back',
      danger: true
    });
    if (!ok) return;
  }

  await withLoading(button, 'Submitting…', async () => {
    try {
      const response = await api.patch(
        `/api/tracking/${encodeURIComponent(currentCode)}/quote`,
        {
          phone: currentPhone,
          decision
        },
        { auth: false }
      );

      toast('Quote decision submitted', 'Your decision was saved.');

      const result = root.querySelector('#tracking-result');
      if (result) result.remove();

      renderOrder({
        ...lastOrder,
        status: response.status,
        quote: {
          ...lastOrder.quote,
          decision,
          decidedAt: new Date().toISOString()
        }
      });
    } catch (error) {
      showApiError(error);
    }
  });
}

function renderPhotos(order, container) {
  if (!order.photos?.length) return;

  const section = el('section', { className: 'portal-card' });
  section.append(el('h2', {}, 'Repair photos'));

  const gallery = el('div', { className: 'portal-gallery' });

  order.photos.forEach(photo => {
    const img = el('img', {
      src: photo.url,
      alt: 'Repair order photo',
      loading: 'lazy'
    });

    gallery.append(img);
  });

  section.append(gallery);
  container.append(section);
}

function renderRating(order, container) {
  if (order.status !== 'collected') return;

  const form = el('form', { className: 'portal-card rating-card' });
  form.append(el('h2', {}, 'Rate your experience'));

  const score = el('select', { name: 'score', required: true });
  score.append(el('option', { value: '' }, 'Choose a rating'));

  for (let i = 1; i <= 5; i++) {
    score.append(el('option', { value: String(i) }, `${i} / 5`));
  }

  const scoreField = el('div', { className: 'field' },
    el('label', {}, 'Rating score'),
    score,
    el('small', { className: 'field-hint' }, 'Choose a rating from 1 to 5')
  );

  const comment = el('textarea', {
    name: 'comment',
    maxLength: 500,
    placeholder: 'Optional feedback',
    rows: 3
  });

  const submit = makeButton('Submit rating', 'btn primary');
  submit.type = 'submit';

  form.append(scoreField, comment, submit);
  enableInlineValidation(form);

  form.addEventListener('submit', async event => {
    event.preventDefault();

    if (!checkForm(form)) return;

    await withLoading(submit, 'Submitting…', async () => {
      try {
        await api.post(
          `/api/tracking/${encodeURIComponent(currentCode)}/rating`,
          {
            phone: currentPhone,
            score: Number(score.value),
            comment: comment.value.trim()
          },
          { auth: false }
        );

        toast('Thank you!', 'Your rating was submitted.');
        form.remove();
      } catch (error) {
        showApiError(error);
      }
    });
  });

  container.append(form);
}

function renderOrder(order) {
  lastOrder = order;

  root.querySelector('#tracking-result')?.remove();

  const result = el('div', { id: 'tracking-result' });

  const summary = el('section', { className: 'portal-card' });

  summary.append(
    el('h2', {}, 'Repair status'),
    statusBadge(order.status),
    el('p', {}, `${deviceLabel(order.deviceType) || 'Device'}${order.deviceModel ? ` · ${order.deviceModel}` : ''}`),
    el('p', {}, 'Tracking code: ', el('span', { className: 'mono' }, order.trackingCode))
  );

  if (order.priority) {
    summary.append(el('p', {}, 'Priority: ', priorityTag(order.priority)));
  }

  if (order.createdAt) {
    summary.append(
      el('p', {}, `Received: ${dateTime(order.createdAt)}`)
    );
  }

  if (order.dueAt) {
    summary.append(
      el('p', {}, `Expected completion: ${dateTime(order.dueAt)}`)
    );
  }

  result.append(summary);

  const progress = el('section', { className: 'portal-card' });
  progress.append(
    el('h2', {}, 'Repair progress'),
    renderTimeline(order)
  );

  result.append(progress);

  renderQuote(order, result);
  renderPhotos(order, result);
  renderRating(order, result);

  root.append(result);
}

root.append(
  el('p', { className: 'portal-note' },
    'Your tracking information is private. Enter your tracking code and phone digits to view your repair.'
  )
);

renderLookup();
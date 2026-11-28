const { string } = require('../../shared/validate');
const {
  badRequest,
  notFound,
  forbidden,
  tooManyRequests,
} = require('../../shared/errors');

const trackingService = require('../services/tracking.service');
const { verifyTurnstile } = require('../services/turnstile.service');
const { checkRateLimit } = require('../services/rateLimit.service');
const { createPhotoUrl } = require('../services/photos.service');

// GET /api/tracking/:code?phone=XXXX
async function getTracking(req, res) {
  // Limit requests to 5 per minute per IP address.
  const allowed = await checkRateLimit(req.ip, '/api/tracking');

  if (!allowed) {
    throw tooManyRequests('Too many tracking requests. Try again later.');
  }

  // Verify the Cloudflare Turnstile token.
  const token = req.get('X-Turnstile-Token');
  const verified = await verifyTurnstile(token);

  if (!verified) {
    throw forbidden('Turnstile verification failed.');
  }

  // Read and validate the tracking code and phone digits.
  const code = string(req.params, 'code');
  const phone = string(req.query, 'phone');

  if (!/^\d{4}$/.test(phone)) {
    throw badRequest('Enter the last 4 digits of your phone number.');
  }

  // Find the repair order.
  const order = await trackingService.getTrackingOrder(code, phone);

  if (!order) {
    throw notFound('Tracking details not found.');
  }

  // Retrieve the timeline, quote, and photos.
  const timeline = await trackingService.getTrackingTimeline(order.id);
  const quote = await trackingService.getTrackingQuote(order.id);
  const photos = await trackingService.getTrackingPhotos(order.id);

  // Generate temporary URLs for the photos.
  const photoResults = await Promise.all(
    photos.map(async (photo) => ({
      id: photo.id,
      url: await createPhotoUrl(photo.s3_key),
      contentType: photo.content_type,
      createdAt: photo.created_at,
    })),
  );

  // Return the tracking information.
  res.json({
    trackingCode: order.tracking_code,
    status: order.status,
    priority: order.priority,
    deviceType: order.device_type,
    deviceModel: order.device_model,
    createdAt: order.created_at,
    dueAt: order.due_at,

    timeline: timeline.map((item) => ({
      fromStatus: item.from_status,
      toStatus: item.to_status,
      changedAt: item.changed_at,
    })),

    quote: quote
      ? {
          diagnosis: quote.diagnosis,
          // NUMERIC columns arrive as text from Postgres -> send them as numbers.
          partsCost: Number(quote.parts_cost),
          labourHours: Number(quote.labour_hours),
          labourRate: Number(quote.labour_rate),
          tax: Number(quote.tax),
          total: Number(quote.total),
          exceedsEstimate: quote.exceeds_estimate,
          decision: quote.decision,
          decidedAt: quote.decided_at,
        }
      : null,

    photos: photoResults,
  });
}
// PATCH /api/tracking/:code/quote
async function decideQuote(req, res) {
  // Read the tracking code from the URL.
  const code = string(req.params, 'code');

  // Read the phone digits and decision from the request body.
  const phone = string(req.body, 'phone');
  const decision = string(req.body, 'decision');

  // Validate the last 4 phone digits.
  if (!/^\d{4}$/.test(phone)) {
    throw badRequest('Enter the last 4 digits of your phone number.');
  }

  // Only approved or rejected decisions are allowed.
  if (!['approved', 'rejected'].includes(decision)) {
    throw badRequest('Decision must be approved or rejected.');
  }

  // Process the customer's decision.
  const result = await trackingService.decideTrackingQuote(
    code,
    phone,
    decision,
  );

  if (!result) {
    throw notFound('Tracking details not found.');
  }

  res.json({
    message: `Quote ${decision} successfully.`,
    trackingCode: code,
    status: result.status,
    decision: result.decision,
  });
}
// POST /api/tracking/:code/rating
async function submitRating(req, res) {
  // Read the tracking code, phone, score, and comment.
  const code = string(req.params, 'code');
  const phone = string(req.body, 'phone');
  const score = Number(req.body.score);
  const comment = req.body.comment || null;

  // Validate the last 4 phone digits.
  if (!/^\d{4}$/.test(phone)) {
    throw badRequest('Enter the last 4 digits of your phone number.');
  }

  // Validate the rating score.
  if (!Number.isInteger(score) || score < 1 || score > 5) {
    throw badRequest('Rating score must be a whole number from 1 to 5.');
  }

  // Validate the comment.
  if (comment !== null && (
    typeof comment !== 'string' || comment.length > 500
  )) {
    throw badRequest('Comment must be 500 characters or fewer.');
  }

  // Save the customer's rating.
  const rating = await trackingService.submitTrackingRating(
    code,
    phone,
    score,
    comment,
  );

  if (!rating) {
    throw notFound('Tracking details not found.');
  }

  res.status(201).json({
    message: 'Rating submitted successfully.',
    rating: {
      id: rating.id,
      score: rating.score,
      comment: rating.comment,
      createdAt: rating.created_at,
    },
  });
}

module.exports = {
  getTracking,
  decideQuote,
  submitRating,
};
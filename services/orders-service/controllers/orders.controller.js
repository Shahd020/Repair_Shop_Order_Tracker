// Controller = check the input, call the service, choose the response.
const v = require('../../shared/validate');
const ordersService = require('../services/orders.service');
const { STATUSES } = require('../../shared/statusRules');
const { notFound } = require('../../shared/errors');

const DEVICE_TYPES = ['phone', 'laptop', 'tablet', 'console']; // same list as the DB CHECK
const PRIORITIES = ['Low', 'Medium', 'High'];

const CREATE_FIELDS = [
  'customerName', 'customerPhone', 'customerEmail',
  'deviceType', 'deviceModel', 'serialNumber', 'issueDescription',
  'priority', 'initialEstimate',
];

// POST /api/orders (admin)
async function create(req, res) {
  const body = req.body;
  v.allowOnly(body, CREATE_FIELDS);

  const input = {
    customerName: v.string(body, 'customerName', { label: 'Customer name', min: 2, max: 100 }),
    customerPhone: v.egyptianPhone(body, 'customerPhone', { label: 'Customer phone' }),
    customerEmail: v.email(body, 'customerEmail', { label: 'Customer email', required: false }),
    deviceType: v.oneOf(body, 'deviceType', DEVICE_TYPES, { label: 'Device type' }),
    deviceModel: v.string(body, 'deviceModel', { label: 'Device model', max: 100 }),
    // Letters, digits and dashes; stored in CAPITALS so "sn-1234" and "SN-1234" match (warranty check).
    serialNumber: v.string(body, 'serialNumber', {
      label: 'Serial number',
      min: 4,
      max: 40,
      pattern: /^[A-Za-z0-9-]+$/,
      patternMessage: 'Serial number can only contain letters, digits and dashes.',
    }).toUpperCase(),
    issueDescription: v.string(body, 'issueDescription', { label: 'Issue description', min: 5, max: 1000 }),
    priority: v.oneOf(body, 'priority', PRIORITIES, { label: 'Priority' }),
    initialEstimate: v.money(body, 'initialEstimate', { label: 'Initial estimate' }),
  };

  const order = await ordersService.createOrder(input, req.user.id);
  res.status(201).json(order);
}

// GET /api/orders?status=&priority=&overdue=&search=   (admin, technician)
async function list(req, res) {
  const query = req.query;
  // A misspelled filter (?prioirty=High) would otherwise be ignored silently and return everything.
  v.allowOnly(query, ['status', 'priority', 'overdue', 'search']);

  const filters = {
    status: v.oneOf(query, 'status', STATUSES, { label: 'Status', required: false }),
    priority: v.oneOf(query, 'priority', PRIORITIES, { label: 'Priority', required: false }),
    overdue: v.boolean(query, 'overdue', { label: 'Overdue', required: false }), // "true"/"false"
    search: v.string(query, 'search', { label: 'Search', max: 100, required: false }),
  };

  const result = await ordersService.listOrders(filters);
  res.status(200).json(result);
}

// GET /api/orders/:id   (admin, technician)
async function getOne(req, res) {
  const id = v.id(req.params, 'id', { label: 'Order id' }); // positive whole number, else 400
  const order = await ordersService.getOrderDetail(id);
  if (!order) throw notFound('Order not found.');
  res.status(200).json(order);
}

// PATCH /api/orders/:id/status   body: { "status": "diagnosing" }   (admin, assigned technician)
async function updateStatus(req, res) {
  const id = v.id(req.params, 'id', { label: 'Order id' });
  v.allowOnly(req.body, ['status']);
  const status = v.oneOf(req.body, 'status', STATUSES, { label: 'Status' });

  const order = await ordersService.changeStatus(id, status, req.user);
  res.status(200).json(order);
}

// POST /api/orders/:id/quote   body: { "diagnosis", "partsCost", "labourHours" }   (assigned technician, admin)
async function createQuote(req, res) {
  const id = v.id(req.params, 'id', { label: 'Order id' });
  v.allowOnly(req.body, ['diagnosis', 'partsCost', 'labourHours']);
  const input = {
    diagnosis: v.string(req.body, 'diagnosis', { label: 'Diagnosis', min: 5, max: 1000 }),
    partsCost: v.money(req.body, 'partsCost', { label: 'Parts cost' }),               // ≥ 0, 2 decimals
    labourHours: v.number(req.body, 'labourHours', { label: 'Labour hours', min: 0, max: 100, decimals: 2 }),
  };

  const order = await ordersService.createQuote(id, input, req.user);
  res.status(201).json(order);
}

module.exports = { create, list, getOne, updateStatus, createQuote };

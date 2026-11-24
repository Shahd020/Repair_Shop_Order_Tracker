// Controller = check the input, call the service, choose the response.
const v = require('../../shared/validate');
const ordersService = require('../services/orders.service');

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

module.exports = { create };

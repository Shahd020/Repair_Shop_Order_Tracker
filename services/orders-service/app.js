// =====================================================================
// orders-service — the Express app (Service 1: Repair Order Lifecycle & Quotation)
// Lab 7 pattern: this file builds the app but does NOT call listen().
//   server.js  → app.listen() on your laptop (port 3001)
//   lambda.js  → the same app inside AWS Lambda (Phase 3)
// =====================================================================
const express = require('express');
const { cors } = require('../shared/cors');
const { notFoundHandler, errorHandler } = require('../shared/errors');
const authRoutes = require('./routes/auth.routes');
const ordersRoutes = require('./routes/orders.routes');

const app = express();

app.disable('x-powered-by');           // don't advertise "Express" in every response
app.use(cors());                        // CORS allow-list (ALLOWED_ORIGINS) — before the routes
app.use(express.json({ limit: '100kb' })); // parse JSON bodies; bigger bodies → 400

// Routes (each file: routes → controllers → services)
app.use('/api/auth', authRoutes);
app.use('/api/orders', ordersRoutes);

// Must be LAST: unknown routes → 404, every error → our JSON format.
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;

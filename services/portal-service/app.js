
// portal-service - Express app (Service 2: Customer Portal & Notifications)
const express = require('express');
const { cors } = require('../shared/cors');
const { notFoundHandler, errorHandler } = require('../shared/errors');

const trackingRoutes = require('./routes/tracking.routes');
const notificationsRoutes = require('./routes/notifications.routes');

const app = express();

app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '100kb' }));

app.use('/api/tracking', trackingRoutes);
app.use('/api/notifications', notificationsRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;

const express = require('express');
const { cors } = require('../shared/cors');
const {
  notFoundHandler,
  errorHandler
} = require('../shared/errors');
const techniciansRoutes = require('./routes/technicians.routes');
const assignmentsRoutes = require('./routes/assignments.routes');

const app = express();

app.disable('x-powered-by');

app.use(cors());
app.use(express.json({ limit: '100kb' }));

// Register technician routes.
app.use('/api/technicians', techniciansRoutes);
app.use('/api/assignments', assignmentsRoutes);

// Must be last: handles unknown routes and errors.
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
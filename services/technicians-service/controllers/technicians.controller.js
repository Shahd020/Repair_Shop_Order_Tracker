const v = require('../../shared/validate');
const techniciansService = require('../services/technicians.service');

async function create(req, res) {
  v.allowOnly(req.body, [
    'name',
    'email',
    'password',
    'specialization',
    'maxActiveJobs'
  ]);

  const name = v.string(req.body, 'name', {
    label: 'Name',
    max: 100
  });

  const email = v.email(req.body, 'email', {
    label: 'Email'
  });

  v.string(req.body, 'password', {
  label: 'Password',
  min: 8,
  max: 128
});

const password = req.body.password;


  const specialization = v.oneOf(
    req.body,
    'specialization',
    ['phone', 'laptop', 'tablet', 'console'],
    { label: 'Specialization' }
  );

  const maxActiveJobs = v.integer(
    req.body,
    'maxActiveJobs',
    {
      label: 'Maximum active jobs',
      min: 1,
      max: 10
    }
  );

  const technician = await techniciansService.createTechnician({
    name,
    email,
    password,
    specialization,
    maxActiveJobs
  });

  res.status(201).json({ technician });
}

async function getAll(req, res) {
  const technicians = await techniciansService.getTechnicians();

  res.status(200).json({ technicians });
}


async function updateAvailability(req, res) {
  const technicianId = v.id(
    { id: req.params.id },
    'id',
    { label: 'Technician ID' }
  );

  v.allowOnly(req.body, ['isAvailable']);

  const isAvailable = v.boolean(
    req.body,
    'isAvailable',
    { label: 'Availability' }
  );

  const result = await techniciansService.updateAvailability(
    technicianId,
    isAvailable
  );

  res.status(200).json({ result });
}


async function getJobs(req, res) {
  const technicianId = v.id(
    { id: req.params.id },
    'id',
    { label: 'Technician ID' }
  );

  // Technicians may only view their own jobs.
  if (req.user.role === 'technician') {
    const db = require('../../shared/db');

    const technicians = await db.query(
      `SELECT id
       FROM technicians
       WHERE id = $1 AND user_id = $2`,
      [technicianId, req.user.id]
    );

    if (technicians.length === 0) {
      const { forbidden } = require('../../shared/errors');
      throw forbidden('You can only view your own jobs.');
    }
  }

  const result = await techniciansService.getTechnicianJobs(
    technicianId
  );

  res.status(200).json({ result });
}


module.exports = {
  create,
  getAll,
  updateAvailability,
  getJobs
};

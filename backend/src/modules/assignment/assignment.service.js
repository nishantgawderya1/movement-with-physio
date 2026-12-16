'use strict';

const Assignment = require('../../models/Assignment.model');
const Booking = require('../../models/Booking.model');
const User = require('../../models/User.model');
const ApiError = require('../../core/utils/ApiError');
const paginate = require('../../core/utils/paginator');

async function assign(therapistId, { patientId, exercises, schedule }) {
  const [booking, patient] = await Promise.all([
    Booking.exists({ therapistId, patientId, status: { $in: ['confirmed', 'completed'] } }),
    User.exists({ _id: patientId, role: 'patient' }),
  ]);
  if (!booking || !patient) {
    throw new ApiError(403, 'A confirmed or completed appointment with this patient is required.');
  }
  return Assignment.create({ therapistId, patientId, exercises, schedule });
}

async function list({ role, mongoId }, { patientId, cursor, limit }) {
  const filter = role === 'patient' ? { patientId: mongoId } : { therapistId: mongoId };
  if (role === 'therapist' && patientId) filter.patientId = patientId;
  return paginate(Assignment, filter, { cursor, limit, sort: { _id: -1 } });
}

async function complete(patientId, id) {
  const filter = { _id: id, patientId };
  // Conditional write preserves the first completion time across retries.
  const result = await Assignment.findOneAndUpdate(
    { ...filter, completedAt: null },
    { $set: { completedAt: new Date() } },
    { returnDocument: 'after' }
  ) || await Assignment.findOne(filter);
  if (!result) throw new ApiError(404, 'Assignment not found.');
  return result;
}

module.exports = { assign, list, complete };

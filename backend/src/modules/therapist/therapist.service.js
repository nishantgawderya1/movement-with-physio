'use strict';

const User = require('../../models/User.model');
const Booking = require('../../models/Booking.model');
const Availability = require('../../models/Availability.model');
const cacheManager = require('../../core/cache/cacheManager');
const paginate = require('../../core/utils/paginator');
const ApiError = require('../../core/utils/ApiError');
const { REDIS_TTL } = require('../../core/utils/constants');
const logger = require('../../core/utils/logger');

// Hydrate encrypted fields on a direct, self-scoped read. Plaintext phone
// numbers and push tokens do not belong in the shared profile cache.
async function getProfile(clerkId) {
  return User.findOne({ clerkId, role: 'therapist' }).select('-fcmToken');
}

/**
 * Update therapist profile and invalidate cache.
 */
async function updateProfile(clerkId, updates) {
  const user = await User.findOneAndUpdate(
    { clerkId, role: 'therapist' },
    updates,
    { returnDocument: 'after', runValidators: true }
  ).select('-fcmToken');

  if (user) {
    await cacheManager.invalidate(`therapist:profile:${clerkId}`);
  }
  return user;
}

/**
 * List all verified therapists (paginated).
 * @param {{ specialty?: string, cursor?: string, limit?: number }} filters
 */
async function listTherapists({ specialty, cursor, limit } = {}) {
  const query = { role: 'therapist', isVerified: true };
  if (specialty) query.specialty = specialty;

  return paginate(User, query, {
    cursor,
    limit,
    sort: { rating: -1, _id: -1 },
    select: 'name specialty rating isVerified createdAt',
  });
}

/**
 * Search therapists by specialty, rating, verified status.
 */
async function searchTherapists({ specialty, minRating, cursor, limit } = {}) {
  const query = { role: 'therapist', isVerified: true };
  if (specialty) query.specialty = { $regex: specialty.replace(/[.*+?^$()|[\]\\]/g, '\\$&'), $options: 'i' };
  if (minRating) query.rating = { $gte: minRating };

  return paginate(User, query, {
    cursor,
    limit,
    sort: { rating: -1, _id: -1 },
    select: 'name specialty rating isVerified createdAt',
  });
}

/**
 * Get therapist's clients — patients with confirmed/completed bookings.
 */
async function getClients(clerkId, { cursor, limit } = {}) {
  const therapist = await User.findOne({ clerkId, role: 'therapist' }).lean();
  if (!therapist) return { data: [], pagination: { hasNext: false, cursor: null } };

  const patientIds = await Booking.distinct('patientId', {
    therapistId: therapist._id,
    status: { $in: ['confirmed', 'completed'] },
    isDeleted: { $ne: true },
  });
  const filter = { _id: { $in: patientIds }, role: 'patient' };

  return paginate(User, filter, {
    cursor,
    limit,
    select: 'name email onboardingCompleted createdAt',
    sort: { createdAt: -1 },
  });
}

/**
 * Get a therapist's recurring weekly availability. Resolves the Clerk
 * identity to the Mongo therapist, then reads the Availability doc.
 * Returns an empty-windows default when none exists yet.
 */
async function getAvailability(clerkId) {
  const therapist = await User.findOne({ clerkId, role: 'therapist' }).select('_id').lean();
  if (!therapist) return { windows: [], timezone: 'Asia/Kolkata' };

  const doc = await Availability.findOne({ therapistId: therapist._id }).lean();
  if (!doc) return { windows: [], timezone: 'Asia/Kolkata' };
  return { windows: doc.windows, timezone: doc.timezone };
}

/**
 * Replace a therapist's recurring weekly availability (upsert, one doc per
 * therapist). Busts the per-day slots cache across the booking window so the
 * patient slot grid (step 3) reflects the change. Window shape + cross-window
 * overlap are validated at the route boundary (see therapist.validation.js).
 */
async function updateAvailability(clerkId, payload) {
  const therapist = await User.findOne({ clerkId, role: 'therapist' }).select('_id').lean();
  if (!therapist) throw new ApiError(404, 'Therapist not found');

  const timezone = payload.timezone || 'Asia/Kolkata';
  const doc = await Availability.findOneAndUpdate(
    { therapistId: therapist._id },
    { $set: { windows: payload.windows, timezone } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, runValidators: true }
  ).lean();

  const { invalidateSlotsCache } = require('../booking/booking.service');
  await invalidateSlotsCache(String(therapist._id), timezone);

  return { windows: doc.windows, timezone: doc.timezone };
}

/**
 * Get therapist dashboard — upcoming bookings, client count, recent sessions.
 */
async function getDashboard(clerkId) {
  const cacheKey = `therapist:dashboard:${clerkId}`;
  const cached = await cacheManager.get(cacheKey);
  if (cached) return cached;

  const therapist = await User.findOne({ clerkId, role: 'therapist' }).lean();
  if (!therapist) return null;

  const [upcomingBookings, totalClients, completedSessions] = await Promise.all([
    Booking.find({
      therapistId: therapist._id,
      status: { $in: ['pending', 'confirmed'] },
      slotStart: { $gte: new Date() },
    })
      .sort({ slotStart: 1 })
      .limit(10)
      .populate('patientId', 'name')
      .lean(),

    Booking.distinct('patientId', {
      therapistId: therapist._id,
      status: { $in: ['confirmed', 'completed'] },
    }).then((ids) => ids.length),

    Booking.countDocuments({
      therapistId: therapist._id,
      status: 'completed',
    }),
  ]);

  const dashboard = {
    upcomingBookings,
    totalClients,
    completedSessions,
    isVerified: therapist.isVerified,
    rating: therapist.rating,
  };

  await cacheManager.set(cacheKey, dashboard, REDIS_TTL.DASHBOARD);
  return dashboard;
}

/**
 * Toggle a therapist's instant-call availability.
 * - Sets availableNow + availableNowSince (or clears the timestamp when off).
 * - When turning ON, returns the new availableNowSince timestamp so the
 *   caller can schedule the auto-clear job tied to that exact value.
 *
 * @param {string} clerkId
 * @param {boolean} availableNow
 * @returns {Promise<{ availableNow, availableNowSince }>}
 */
async function setInstantAvailability(clerkId, availableNow) {
  const update = availableNow
    ? { availableNow: true, availableNowSince: new Date() }
    : { availableNow: false, availableNowSince: null };

  const user = await User.findOneAndUpdate(
    { clerkId, role: 'therapist' },
    update,
    { returnDocument: 'after', runValidators: true }
  ).select('availableNow availableNowSince').lean();

  if (!user) {
    const err = new Error('Therapist not found');
    err.statusCode = 404;
    throw err;
  }

  await cacheManager.invalidate(`therapist:profile:${clerkId}`);
  logger.info({
    event: 'THERAPIST_INSTANT_AVAILABILITY',
    clerkId,
    availableNow: user.availableNow,
    availableNowSince: user.availableNowSince,
  });

  return { availableNow: user.availableNow, availableNowSince: user.availableNowSince };
}

/**
 * Admin: verify a therapist.
 */
async function verifyTherapist(therapistId) {
  const therapist = await User.findOneAndUpdate(
    { _id: therapistId, role: 'therapist' },
    { isVerified: true, verifiedAt: new Date() },
    { returnDocument: 'after' }
  );

  if (!therapist) throw Object.assign(new Error('Therapist not found'), { statusCode: 404 });

  await cacheManager.invalidate(`therapist:profile:${therapist.clerkId}`);
  logger.info({ event: 'THERAPIST_VERIFIED', therapistId });
  return therapist;
}

module.exports = {
  getProfile,
  updateProfile,
  listTherapists,
  searchTherapists,
  getClients,
  getAvailability,
  updateAvailability,
  getDashboard,
  verifyTherapist,
  setInstantAvailability,
};

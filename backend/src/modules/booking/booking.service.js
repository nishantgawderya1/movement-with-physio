'use strict';

const { fromZonedTime, toZonedTime, format } = require('date-fns-tz');
const Booking = require('../../models/Booking.model');
const User = require('../../models/User.model');
const Availability = require('../../models/Availability.model');
const Assessment = require('../../models/Assessment.model');
const AssessmentQuestionTemplate = require('../../models/AssessmentQuestionTemplate.model');
const VideoCall = require('../../models/VideoCall.model');
const { getClient } = require('../../config/redis');
const cacheManager = require('../../core/cache/cacheManager');
const { addJob } = require('../../core/jobs/jobQueue');
const paginate = require('../../core/utils/paginator');
const {
  BOOKING_STATUS, NOTIFICATION_TYPES, REDIS_TTL,
  MEETING_TYPE, SCHEDULED_MODE, VIDEO_CALL_STATUS,
  ASSESSMENT_MODE, INSTANT_DELAY_MINUTES, INSTANT_REQUEST_TIMEOUT_MS,
  JOB_NAMES, ROLES, BOOKING_WINDOW_DAYS, SLOT_DURATION_MINUTES, MIN_LEAD_TIME_MINUTES,
} = require('../../core/utils/constants');
const logger = require('../../core/utils/logger');

/**
 * Snapshot question templates for the given body part into an assessment.
 * Falls back to the 'general' bank if the requested body part has no questions.
 * Returns an array of { questionId, questionText, answerType, options }.
 *
 * Snapshotting (not referencing) ensures future edits to the template
 * collection don't retroactively change historical assessments.
 */
async function snapshotQuestionsForBodyPart(bodyPart) {
  const primary = await AssessmentQuestionTemplate.find({ bodyPart, isActive: true })
    .sort({ order: 1 })
    .lean();
  const source = primary.length > 0
    ? primary
    : await AssessmentQuestionTemplate.find({ bodyPart: 'general', isActive: true })
        .sort({ order: 1 })
        .lean();
  return source.map((t) => ({
    questionId: t.questionId,
    questionText: t.questionText,
    answerType: t.answerType,
    options: t.options || [],
  }));
}

/**
 * Create the linked VideoCall + Assessment for a video meeting.
 * Shared between scheduled video bookings (createBooking with meetingType='video')
 * and accepted instant bookings (acceptInstantBooking).
 *
 * @param {object} booking - persisted Booking document (will be mutated to link
 *   the videoCallId + assessmentId and saved).
 * @returns {Promise<{ videoCall, assessment }>}
 */
async function attachVideoCallAndAssessment(booking) {
  // patient.painLocation is the patient's primary body part (set during
  // onboarding once that field lands). Today it's not on the User schema so
  // .select('painLocation') yields undefined and we fall through to 'general'.
  const patient = await User.findById(booking.patientId).select('painLocation').lean();
  const bodyPart = (patient?.painLocation || 'general').toString().toLowerCase();

  const videoCall = await VideoCall.create({
    participants: [booking.patientId, booking.therapistId],
    initiatedBy: booking.patientId,
    status: VIDEO_CALL_STATUS.SCHEDULED,
    scheduledAt: booking.slotStart,
    bookingId: booking._id,
  });

  const questions = await snapshotQuestionsForBodyPart(bodyPart);

  const assessment = await Assessment.create({
    patientId: booking.patientId,
    therapistId: booking.therapistId,
    bodyParts: [bodyPart],
    mode: ASSESSMENT_MODE.THERAPIST_DRIVEN,
    bookingId: booking._id,
    videoCallId: videoCall._id,
    status: 'pending',
    questions,
    responses: [],
  });

  booking.videoCallId = videoCall._id;
  booking.assessmentId = assessment._id;
  await booking.save();

  videoCall.assessmentId = assessment._id;
  await videoCall.save();

  return { videoCall, assessment };
}

const SLOT_LOCK_TTL_SECONDS = 10; // 10s SETNX lock while booking is processed

/**
 * Build the Redis lock key for a therapist+slot pair.
 * @param {string|ObjectId} therapistId
 * @param {Date} slotStart - UTC Date
 */
function slotLockKey(therapistId, slotStart) {
  const ts = new Date(slotStart).getTime();
  return `lock:slot:${therapistId}:${ts}`;
}

/**
 * Acquire a Redis SETNX lock on the slot.
 * Returns true if lock acquired, false if slot is taken.
 */
async function acquireSlotLock(therapistId, slotStart) {
  const redis = getClient(process.env.REDIS_URL);
  const key = slotLockKey(therapistId, slotStart);
  // NX: set only if not exists, EX: auto-release after 10s
  const result = await redis.set(key, '1', 'EX', SLOT_LOCK_TTL_SECONDS, 'NX');
  return result === 'OK';
}

/**
 * Release the Redis slot lock.
 */
async function releaseSlotLock(therapistId, slotStart) {
  const redis = getClient(process.env.REDIS_URL);
  await redis.del(slotLockKey(therapistId, slotStart));
}

/**
 * Convert a zoned time string to UTC Date.
 * @param {string} dateTimeStr - e.g. "2025-06-01T10:00:00"
 * @param {string} timezone - IANA e.g. "Asia/Kolkata"
 * @returns {Date} UTC Date
 */
function toUTC(dateTimeStr, timezone) {
  return fromZonedTime(dateTimeStr, timezone);
}

/**
 * Generate 30-min slot starts for a date against recurring weekly windows.
 * Pure — no DB/IO. Slot starts returned in UTC, ascending.
 *  - Past dates (relative to `now` in `timezone`) → [].
 *  - Only windows whose dayOfWeek matches the date contribute.
 *  - Starts run startMinute → endMinute - SLOT_DURATION_MINUTES (slots fit fully).
 *  - For "today" in `timezone`, starts before now + MIN_LEAD_TIME_MINUTES are dropped.
 *
 * @param {{ windows: Array<{dayOfWeek:number, startMinute:number, endMinute:number}>,
 *           timezone: string, dateStr: string, now: Date }} params
 * @returns {Date[]} slot starts in UTC
 */
function generateSlotsForDate({ windows, timezone, dateStr, now }) {
  const todayStr = format(toZonedTime(now, timezone), 'yyyy-MM-dd', { timeZone: timezone });
  if (dateStr < todayStr) return [];

  // Calendar weekday (0=Sun, matches JS getDay). Noon-UTC avoids tz date-shift.
  const dayOfWeek = new Date(`${dateStr}T12:00:00.000Z`).getUTCDay();

  const slots = [];
  for (const w of windows) {
    if (w.dayOfWeek !== dayOfWeek) continue;
    for (let m = w.startMinute; m <= w.endMinute - SLOT_DURATION_MINUTES; m += SLOT_DURATION_MINUTES) {
      const hh = String(Math.floor(m / 60)).padStart(2, '0');
      const mm = String(m % 60).padStart(2, '0');
      slots.push(fromZonedTime(`${dateStr}T${hh}:${mm}:00`, timezone));
    }
  }
  slots.sort((a, b) => a.getTime() - b.getTime());

  if (dateStr === todayStr) {
    const cutoff = now.getTime() + MIN_LEAD_TIME_MINUTES * 60 * 1000;
    return slots.filter((s) => s.getTime() >= cutoff);
  }
  return slots;
}

/**
 * List bookable 30-min slots for a therapist on a given date. Public.
 * Returns [] for every empty case (therapist missing / not a therapist /
 * no Availability doc / no windows / no free slots / past date). The route
 * validator guarantees a 24-hex therapistId + in-window YYYY-MM-DD date.
 *
 * Duration is fixed (SLOT_DURATION_MINUTES) and timezone is read from the
 * Availability doc; the controller's legacy positional timezone/durationMinutes
 * args are ignored. Cache key is unchanged (`slots:<therapistId>:<date>`) so
 * step 2's invalidateSlotsCache keeps working. A final UTC-instant lead-time
 * filter keeps cached entries correct as "now" advances within the TTL.
 *
 * @param {string} therapistId - Mongo User._id
 * @param {string} date - "YYYY-MM-DD" in the therapist's timezone
 * @returns {Promise<Array<{utc:string, local:string, available:boolean}>>}
 */
async function listSlots(therapistId, date) {
  const cacheKey = `slots:${therapistId}:${date}`;
  let available = await cacheManager.get(cacheKey);

  if (!available) {
    const therapist = await User.findOne({ _id: therapistId, role: 'therapist', isVerified: true }).select('_id').lean();
    if (!therapist) return []; // don't cache — keep TTL pressure off bad input

    const avail = await Availability.findOne({ therapistId }).lean();
    if (!avail || !avail.windows || avail.windows.length === 0) {
      await cacheManager.set(cacheKey, [], REDIS_TTL.SLOTS);
      return [];
    }

    const tz = avail.timezone || 'Asia/Kolkata';
    const rawSlots = generateSlotsForDate({ windows: avail.windows, timezone: tz, dateStr: date, now: new Date() });
    if (rawSlots.length === 0) {
      await cacheManager.set(cacheKey, [], REDIS_TTL.SLOTS);
      return [];
    }

    // Subtract active bookings landing on any generated start.
    const booked = await Booking.find({
      therapistId,
      slotStart: { $lt: new Date(rawSlots.at(-1).getTime() + SLOT_DURATION_MINUTES * 60000) },
      $expr: { $gt: [{ $add: ['$slotStart', { $multiply: ['$durationMinutes', 60000] }] }, rawSlots[0]] },
      status: { $in: [BOOKING_STATUS.PENDING, BOOKING_STATUS.CONFIRMED] },
    })
      .select('slotStart durationMinutes')
      .lean();
    const overlaps = (slot) => booked.some((row) =>
      row.slotStart.getTime() < slot.getTime() + SLOT_DURATION_MINUTES * 60000 &&
      row.slotStart.getTime() + row.durationMinutes * 60000 > slot.getTime()
    );

    available = rawSlots
      .filter((s) => !overlaps(s))
      .map((s) => ({
        utc: s.toISOString(),
        local: format(toZonedTime(s, tz), 'yyyy-MM-dd HH:mm', { timeZone: tz }),
        available: true,
      }));

    await cacheManager.set(cacheKey, available, REDIS_TTL.SLOTS);
  }

  // Lead-time guard on the final list — UTC-instant, tz-agnostic. Future dates
  // are unaffected (far from now); empty/past lists are no-ops.
  const cutoff = Date.now() + MIN_LEAD_TIME_MINUTES * 60 * 1000;
  return available.filter((s) => new Date(s.utc).getTime() >= cutoff);
}

/**
 * Bust the per-day slots cache for a therapist across the booking window.
 * Keyed by Mongo User._id to match the listSlots cache key. Best-effort:
 * entries also self-expire via REDIS_TTL.SLOTS, and cacheManager.invalidate
 * no-ops when Redis is unavailable.
 *
 * @param {string} therapistId - Mongo User._id (string)
 * @param {string} [timezone='Asia/Kolkata'] - IANA tz the date keys are formatted in
 */
async function invalidateSlotsCache(therapistId, timezone = 'Asia/Kolkata') {
  const now = new Date();
  for (let i = 0; i < BOOKING_WINDOW_DAYS; i++) {
    const day = new Date(now.getTime() + i * 24 * 60 * 60 * 1000);
    const dateStr = format(toZonedTime(day, timezone), 'yyyy-MM-dd', { timeZone: timezone });
    await cacheManager.invalidate(`slots:${therapistId}:${dateStr}`);
  }
}

/**
 * Create a new booking with:
 *  1. Redis SETNX slot lock (prevents concurrent double-booking)
 *  2. DB-level uniqueness check (belt-and-suspenders)
 *  3. Notification job enqueue
 *
 * @param {object} data
 * @param {string} data.therapistId
 * @param {string} data.patientId
 * @param {string} data.slotStart - ISO UTC string
 * @param {string} data.timezone
 * @param {number} [data.durationMinutes]
 * @param {string} [data.notes]
 * @param {string} [data.idempotencyKey]
 */
async function createBooking(data) {
  const {
    therapistId, patientId, slotStart, timezone, durationMinutes = 60, notes,
    idempotencyKey,
    meetingType = MEETING_TYPE.IN_PERSON,
  } = data;

  const utcSlot = new Date(slotStart);

  // 1. Acquire Redis lock
  const locked = await acquireSlotLock(therapistId, utcSlot);
  if (!locked) {
    throw Object.assign(
      new Error('This slot is currently being booked by another user. Please try again.'),
      { statusCode: 409, code: 'BOOKING_SLOT_LOCKED' }
    );
  }

  try {
    // 2. Check for existing confirmed/pending booking for this slot (DB guard)
    const existing = await Booking.findOne({
      therapistId,
      slotStart: utcSlot,
      status: { $in: [BOOKING_STATUS.PENDING, BOOKING_STATUS.CONFIRMED] },
    });

    if (existing) {
      throw Object.assign(new Error('This slot is already booked.'), {
        statusCode: 409, code: 'BOOKING_SLOT_TAKEN',
      });
    }

    // 3. Verify therapist exists and is verified
    const therapist = await User.findOne({ _id: therapistId, role: ROLES.THERAPIST }).select('isVerified name').lean();
    if (!therapist || !therapist.isVerified) {
      const err = new Error('Therapist not found or not verified.');
      err.statusCode = 400;
      throw err;
    }

    // Re-read published hours at confirmation. The slot list may be stale
    // after an availability edit or an earlier appointment that ran longer.
    const availability = await Availability.findOne({ therapistId }).lean();
    const zone = availability?.timezone || 'Asia/Kolkata';
    const dateStr = format(toZonedTime(utcSlot, zone), 'yyyy-MM-dd', { timeZone: zone });
    const grid = generateSlotsForDate({
      windows: availability?.windows || [], timezone: zone, dateStr, now: new Date(),
    });
    const offered = new Set(grid.map((slot) => slot.getTime()));
    for (let minute = 0; minute < durationMinutes; minute += SLOT_DURATION_MINUTES) {
      if (!offered.has(utcSlot.getTime() + minute * 60000)) {
        throw Object.assign(new Error('This time is no longer available.'), {
          statusCode: 409, code: 'BOOKING_SLOT_UNAVAILABLE',
        });
      }
    }
    const overlaps = await Booking.exists({
      $or: [{ patientId }, { therapistId }],
      status: { $in: [BOOKING_STATUS.PENDING, BOOKING_STATUS.CONFIRMED] },
      slotStart: { $lt: new Date(utcSlot.getTime() + durationMinutes * 60000) },
      $expr: { $gt: [{ $add: ['$slotStart', { $multiply: ['$durationMinutes', 60000] }] }, utcSlot] },
    });
    if (overlaps) {
      throw Object.assign(new Error('This appointment overlaps another session.'), {
        statusCode: 409, code: 'BOOKING_SLOT_TAKEN',
      });
    }

    // 4. Create booking
    const booking = await Booking.create({
      therapistId,
      patientId,
      slotStart: utcSlot,
      durationMinutes,
      timezone,
      notes,
      status: BOOKING_STATUS.CONFIRMED,
      meetingType,
      scheduledMode: SCHEDULED_MODE.SLOT_BOOKING,
      idempotencyKey: idempotencyKey || undefined,
    });

    logger.info({
      event: 'BOOKING_CREATED',
      bookingId: booking._id,
      therapistId,
      patientId,
      meetingType: booking.meetingType,
    });

    // 5. Invalidate slots cache for this therapist+date
    await cacheManager.invalidate(`slots:${therapistId}:${dateStr}`);

    // 6. Video meetings get a linked VideoCall + therapist-driven Assessment.
    let videoCall = null;
    let assessment = null;
    if (booking.meetingType === MEETING_TYPE.VIDEO) {
      const linked = await attachVideoCallAndAssessment(booking);
      videoCall = linked.videoCall;
      assessment = linked.assessment;
    }

    // 7. Notification: patient
    const isVideo = booking.meetingType === MEETING_TYPE.VIDEO;
    await addJob(JOB_NAMES.SEND_NOTIFICATION, {
      userId: patientId,
      title: isVideo ? 'Video Call Scheduled' : 'Booking Confirmed!',
      body: isVideo
        ? `Your video session with ${therapist.name || 'your therapist'} is scheduled.`
        : `Your session with ${therapist.name || 'your therapist'} is confirmed.`,
      type: isVideo
        ? NOTIFICATION_TYPES.VIDEO_CALL_SCHEDULED
        : NOTIFICATION_TYPES.BOOKING_CONFIRMED,
      data: {
        bookingId: String(booking._id),
        slotStart: utcSlot.toISOString(),
        ...(videoCall ? { videoCallId: String(videoCall._id) } : {}),
      },
    });

    // 8. Notification: therapist
    await addJob(JOB_NAMES.SEND_NOTIFICATION, {
      userId: therapistId,
      title: isVideo ? 'New Video Session' : 'New Booking',
      body: isVideo ? 'A new video session has been booked.' : 'A new session has been booked.',
      type: isVideo
        ? NOTIFICATION_TYPES.VIDEO_CALL_SCHEDULED
        : NOTIFICATION_TYPES.BOOKING_CONFIRMED,
      data: {
        bookingId: String(booking._id),
        ...(videoCall ? { videoCallId: String(videoCall._id) } : {}),
      },
    });

    return { booking, videoCall, assessment };
  } finally {
    // Always release the lock
    await releaseSlotLock(therapistId, utcSlot);
  }
}

/**
 * Get a booking by ID. 3-role gate per route-layer rbac (patient/therapist/
 * admin); each role has a distinct ownership predicate:
 *   - patient: must match booking.patientId._id (populated subdoc)
 *   - therapist: must match booking.therapistId._id (populated subdoc)
 *   - admin: bypass (admin can read any booking by design)
 *   - any other role: 403 BOOKING_GET_ROLE (defense in depth)
 *
 * Soft-delete-aware fetch (findOne with isDeleted: false) mirrors the
 * cancel/complete convention (booking.service.js:360, 437). Soft-deleted
 * bookings 404 instead of being readable.
 *
 * IMPORTANT — populated-doc gotcha (divergence from S6 cancel/complete):
 * cancel/complete load unpopulated patientId/therapistId so String(...)
 * comparison works on bare ObjectIds. getBooking populates both fields
 * (the 200 response shape requires keeping populate), so after .lean()
 * those fields are { _id, name, ... } subdocuments. Comparison MUST use
 * String(booking.patientId._id), NOT String(booking.patientId) — the
 * latter stringifies to "[object Object]" and 403s every legitimate
 * request silently. Tests in getBooking.security.test.js include positive
 * shape assertions on cases 1-3 that lock in the populated-subdoc contract.
 *
 * @param {string} bookingId
 * @param {{ mongoId: string, role: string }} actor - resolved via resolveActor(req)
 */
async function getBooking(bookingId, actor) {
  const booking = await Booking.findOne({ _id: bookingId, isDeleted: false })
    .populate('therapistId', 'name specialty rating')
    .populate('patientId', 'name email')
    .lean();

  if (!booking) {
    throw Object.assign(new Error('Booking not found'), {
      statusCode: 404, code: 'BOOKING_NOT_FOUND',
    });
  }

  if (actor.role === ROLES.PATIENT) {
    if (String(booking.patientId._id) !== String(actor.mongoId)) {
      throw Object.assign(new Error('Forbidden — not your booking'), {
        statusCode: 403, code: 'BOOKING_NOT_PARTICIPANT',
      });
    }
  } else if (actor.role === ROLES.THERAPIST) {
    if (String(booking.therapistId._id) !== String(actor.mongoId)) {
      throw Object.assign(new Error('Forbidden — not your booking'), {
        statusCode: 403, code: 'BOOKING_NOT_PARTICIPANT',
      });
    }
  } else if (actor.role !== ROLES.ADMIN) {
    throw Object.assign(new Error('Forbidden'), {
      statusCode: 403, code: 'BOOKING_GET_ROLE',
    });
  }
  // admin: bypass

  return booking;
}

/**
 * List bookings for a user (patient or therapist), cursor-paginated.
 * @param {object} filters
 */
async function listBookings({ userId, role, status, cursor, limit }) {
  const query = {};
  if (role === 'patient') query.patientId = userId;
  if (role === 'therapist') query.therapistId = userId;
  if (status) query.status = status;

  return paginate(Booking, query, {
    cursor,
    limit,
    sort: { slotStart: -1 },
    populate: (q) => q
      .populate('therapistId', 'name specialty')
      .populate('patientId', 'name'),
  });
}

/**
 * Cancel a booking. 3-role gate per route-layer rbac (patient/therapist/
 * admin); each role has a distinct ownership predicate:
 *   - patient: must match booking.patientId
 *   - therapist: must match booking.therapistId
 *   - admin: bypass (admin can cancel anything by design)
 *   - any other role: 403 BOOKING_CANCEL_ROLE (defense in depth)
 *
 * Without this gate, any authenticated patient/therapist can cancel any
 * other patient/therapist's booking by guessing bookingId, AND the
 * attacker-controlled `reason` field lands in the victim's notification
 * feed.
 *
 * @param {string} bookingId
 * @param {{ mongoId: string, role: string }} actor - resolved from resolveActor(req)
 * @param {string|null} reason
 */
async function cancelBooking(bookingId, actor, reason) {
  // Soft-delete-aware fetch — matches acceptInstantBooking convention.
  const booking = await Booking.findOne({ _id: bookingId, isDeleted: false });
  if (!booking) {
    throw Object.assign(new Error('Booking not found'), {
      statusCode: 404, code: 'BOOKING_NOT_FOUND',
    });
  }
  if (booking.status === BOOKING_STATUS.CANCELLED) {
    const err = new Error('Booking is already cancelled');
    err.statusCode = 400;
    throw err;
  }
  if (booking.status === BOOKING_STATUS.COMPLETED) {
    const err = new Error('Cannot cancel a completed booking');
    err.statusCode = 400;
    throw err;
  }

  // Ownership gate — 3-role branching. Route-layer rbac filters to
  // patient/therapist/admin; this is the service-layer chokepoint.
  if (actor.role === ROLES.PATIENT) {
    if (String(booking.patientId) !== String(actor.mongoId)) {
      throw Object.assign(new Error('Forbidden — not your booking'), {
        statusCode: 403, code: 'BOOKING_NOT_PARTICIPANT',
      });
    }
  } else if (actor.role === ROLES.THERAPIST) {
    if (String(booking.therapistId) !== String(actor.mongoId)) {
      throw Object.assign(new Error('Forbidden — not your booking'), {
        statusCode: 403, code: 'BOOKING_NOT_PARTICIPANT',
      });
    }
  } else if (actor.role !== ROLES.ADMIN) {
    // Defense in depth: rbac already filters to the three roles above;
    // reject anything else explicitly.
    throw Object.assign(new Error('Forbidden'), {
      statusCode: 403, code: 'BOOKING_CANCEL_ROLE',
    });
  }
  // admin: bypass — can cancel any booking

  const priorStatus = booking.status; // capture before the in-place mutation
  booking.status = BOOKING_STATUS.CANCELLED;
  booking.cancellationReason = reason || null;
  booking.cancelledAt = new Date();
  booking.cancelledBy = actor.role;
  await booking.save();

  if (booking.videoCallId) {
    await VideoCall.updateOne(
      { _id: booking.videoCallId, status: { $ne: VIDEO_CALL_STATUS.ENDED } },
      { $set: { status: VIDEO_CALL_STATUS.ENDED, endedAt: booking.cancelledAt } }
    );
    require('../../container').container.messaging?.emitToRoomOnNamespace?.(
      '/video', 'call:' + booking.videoCallId, 'call_ended',
      { callId: String(booking.videoCallId), endedBy: actor.mongoId }
    );
  }

  // Invalidate slots cache
  const timezone = booking.timezone || 'Asia/Kolkata';
  const dateStr = format(toZonedTime(booking.slotStart, timezone), 'yyyy-MM-dd', { timeZone: timezone });
  await cacheManager.invalidate(`slots:${booking.therapistId}:${dateStr}`);

  // Notify patient. Body is the canonical static string regardless of
  // caller-supplied `reason` — the cancelling therapist could otherwise
  // inject URL phishing / social-engineering text into the patient's
  // notification feed via FCM push (S-followup-6). Reason is still
  // persisted on booking.cancellationReason above for admin diagnostic
  // and future UX; `data` carries only `bookingId` so any future renderer
  // must read the reason from the booking doc with proper escaping
  // context, not from the notification payload.
  await addJob('send_notification', {
    userId: String(booking.patientId),
    title: 'Booking Cancelled',
    body: 'Your booking has been cancelled.',
    type: NOTIFICATION_TYPES.BOOKING_CANCELLED,
    data: { bookingId: String(booking._id) },
  });

  logger.info({ event: 'BOOKING_CANCELLED', bookingId, cancelledBy: actor.role });

  // Cancel→chat hook: only patient-cancels of confirmed bookings. Therapist
  // already knows about their own cancels; non-confirmed cancels (instant_pending
  // expiry, etc.) don't represent a lost confirmed session. Best-effort —
  // the cancel is already saved and the patient push already queued, so a
  // chat-emit failure must NOT roll back the cancellation.
  if (actor.role === ROLES.PATIENT && priorStatus === BOOKING_STATUS.CONFIRMED) {
    try {
      const chat = require('../../container').container.chat;
      const localTime = format(
        toZonedTime(booking.slotStart, timezone),
        'EEE, MMM d, h:mm a',
        { timeZone: timezone }
      );
      const room = await chat.createRoom([booking.patientId, booking.therapistId]);
      await chat.sendMessage(
        room._id,
        booking.patientId,
        `Patient cancelled the appointment scheduled for ${localTime}.`,
        { isSystemMessage: true, skipPush: true }
      );
    } catch (err) {
      logger.warn('[cancelBooking] system message failed', {
        bookingId: booking._id?.toString(),
        err: err.message,
      });
    }
  }

  return booking;
}

/**
 * Mark a booking as completed. Therapist-only by route-layer rbac;
 * service-layer gate verifies caller is the booking's therapist.
 *
 * Rewritten from findByIdAndUpdate to read-first/check/write-after,
 * mirroring acceptInstantBooking (booking.service.js:522). Without this
 * gate, any authenticated therapist can flip any other therapist's
 * CONFIRMED booking to COMPLETED via guessed bookingId.
 *
 * @param {string} bookingId
 * @param {string} therapistId - resolved from resolveMongoUserId(req)
 */
async function completeBooking(bookingId, therapistId) {
  const booking = await Booking.findOne({ _id: bookingId, isDeleted: false });
  if (!booking) {
    throw Object.assign(new Error('Booking not found'), {
      statusCode: 404, code: 'BOOKING_NOT_FOUND',
    });
  }
  if (String(booking.therapistId) !== String(therapistId)) {
    throw Object.assign(new Error('Forbidden — not your booking'), {
      statusCode: 403, code: 'BOOKING_NOT_THERAPIST',
    });
  }
  // Idempotency precondition — consistency with cancel's already-cancelled
  // / already-completed preconditions.
  if (booking.status === BOOKING_STATUS.COMPLETED) {
    throw Object.assign(new Error('Booking is already completed'), {
      statusCode: 400, code: 'BOOKING_ALREADY_COMPLETED',
    });
  }

  if (booking.status !== BOOKING_STATUS.CONFIRMED) {
    throw Object.assign(new Error('Only a confirmed session can be completed.'), {
      statusCode: 409, code: 'BOOKING_NOT_CONFIRMED',
    });
  }
  booking.status = BOOKING_STATUS.COMPLETED;
  booking.completedAt = new Date();
  await booking.save();
  logger.info({ event: 'BOOKING_COMPLETED', bookingId });
  return booking;
}

/**
 * Patient requests an instant video call with a therapist they've previously
 * worked with. Booking sits in `instant_pending` until the therapist accepts
 * (turns into `confirmed`) or 5 minutes pass (cron flips to `instant_declined`).
 *
 * Validation gates (in order, each throws with .statusCode + .code):
 *   1) delay must be 15 or 30
 *   2) patient must have at least one prior CONFIRMED/COMPLETED booking with this therapist
 *   3) therapist must have availableNow=true
 *   4) patient must not already have an INSTANT_PENDING request anywhere
 */
async function createInstantBooking({
  therapistId, patientId, instantDelayMinutes, idempotencyKey,
}) {
  if (!INSTANT_DELAY_MINUTES.includes(Number(instantDelayMinutes))) {
    const err = new Error('Invalid instantDelayMinutes — must be 15 or 30');
    err.statusCode = 400;
    err.code = 'INVALID_DELAY';
    throw err;
  }

  // Idempotency short-circuit
  if (idempotencyKey) {
    const existing = await Booking.findOne({ idempotencyKey, patientId, therapistId, scheduledMode: SCHEDULED_MODE.INSTANT });
    if (existing) return { booking: existing, videoCall: null, assessment: null };
  }

  // Validation 1: prior patient↔therapist relationship
  const priorBooking = await Booking.findOne({
    patientId, therapistId,
    status: { $in: [BOOKING_STATUS.CONFIRMED, BOOKING_STATUS.COMPLETED] },
    isDeleted: false,
  }).select('_id').lean();
  if (!priorBooking) {
    const err = new Error('Instant calls are available only with therapists you have previously booked.');
    err.statusCode = 403;
    err.code = 'NO_PRIOR_RELATIONSHIP';
    throw err;
  }

  // Validation 2: therapist availableNow
  const therapist = await User.findById(therapistId).select('availableNow role name isVerified').lean();
  if (!therapist || therapist.role !== ROLES.THERAPIST || !therapist.isVerified || !therapist.availableNow) {
    const err = new Error('Therapist is not available for instant calls right now.');
    err.statusCode = 409;
    err.code = 'THERAPIST_NOT_AVAILABLE';
    throw err;
  }

  // Validation 3: no other pending instant request from this patient
  const pendingInstant = await Booking.findOne({
    patientId,
    status: BOOKING_STATUS.INSTANT_PENDING,
    isDeleted: false,
  }).select('_id').lean();
  if (pendingInstant) {
    const err = new Error('You already have a pending instant call request.');
    err.statusCode = 409;
    err.code = 'INSTANT_ALREADY_PENDING';
    throw err;
  }

  const now = new Date();
  const slotStart = new Date(now.getTime() + Number(instantDelayMinutes) * 60 * 1000);

  const booking = await Booking.create({
    therapistId, patientId,
    slotStart,
    durationMinutes: 30,
    timezone: 'Asia/Kolkata',
    status: BOOKING_STATUS.INSTANT_PENDING,
    meetingType: MEETING_TYPE.VIDEO,
    scheduledMode: SCHEDULED_MODE.INSTANT,
    instantDelayMinutes: Number(instantDelayMinutes),
    instantRequestedAt: now,
    instantExpiresAt: new Date(now.getTime() + INSTANT_REQUEST_TIMEOUT_MS),
    idempotencyKey: idempotencyKey || undefined,
  });

  logger.info({
    event: 'INSTANT_BOOKING_REQUESTED',
    bookingId: booking._id, therapistId, patientId, instantDelayMinutes,
  });

  // Notify therapist
  await addJob(JOB_NAMES.SEND_NOTIFICATION, {
    userId: therapistId,
    title: 'Instant Call Request',
    body: `A patient wants to start a video call in ${instantDelayMinutes} minutes.`,
    type: NOTIFICATION_TYPES.VIDEO_CALL_REQUESTED,
    data: {
      bookingId: String(booking._id),
      patientId: String(patientId),
      delayMinutes: String(instantDelayMinutes),
    },
  });
  try {
      const messaging = require('../../container').container.messaging;
      messaging.emitToUserOnNamespace('/video', therapistId.toString(), 'video_call_requested', {
        bookingId: booking._id.toString(),
        patientId: patientId.toString(),
        delayMinutes: Number(instantDelayMinutes),
      });
    } catch (err) {
      logger.warn({ event: 'INSTANT_CALL_SOCKET_EMIT_FAILED', err: err?.message });
    }

  return { booking, videoCall: null, assessment: null };
}

/**
 * Therapist accepts an instant call request.
 * Transitions INSTANT_PENDING → CONFIRMED and creates the linked
 * VideoCall + Assessment (same shape as a scheduled video booking).
 */
async function acceptInstantBooking({ bookingId, therapistId }) {
  const booking = await Booking.findOne({ _id: bookingId, isDeleted: false });
  if (!booking) {
    throw Object.assign(new Error('Booking not found'), {
      statusCode: 404, code: 'BOOKING_NOT_FOUND',
    });
  }
  if (String(booking.therapistId) !== String(therapistId)) {
    throw Object.assign(new Error('Forbidden — not your booking'), {
      statusCode: 403, code: 'BOOKING_NOT_THERAPIST',
    });
  }
  if (booking.status !== BOOKING_STATUS.INSTANT_PENDING) {
    throw Object.assign(new Error('Booking is not in instant_pending state'), {
      statusCode: 409, code: 'BOOKING_NOT_INSTANT_PENDING',
    });
  }
  if (booking.instantExpiresAt && booking.instantExpiresAt < new Date()) {
    booking.status = BOOKING_STATUS.INSTANT_DECLINED;
    await booking.save();
    throw Object.assign(new Error('Instant request has expired'), {
      statusCode: 410, code: 'INSTANT_REQUEST_EXPIRED',
    });
  }

  booking.status = BOOKING_STATUS.CONFIRMED;
  await booking.save();

  const { videoCall, assessment } = await attachVideoCallAndAssessment(booking);

  logger.info({
    event: 'INSTANT_BOOKING_ACCEPTED',
    bookingId, therapistId, videoCallId: videoCall._id, assessmentId: assessment._id,
  });

  await addJob(JOB_NAMES.SEND_NOTIFICATION, {
    userId: String(booking.patientId),
    title: 'Therapist Accepted',
    body: 'Your therapist accepted the instant call.',
    type: NOTIFICATION_TYPES.VIDEO_CALL_SCHEDULED,
    data: {
      bookingId: String(booking._id),
      videoCallId: String(videoCall._id),
      scheduledAt: booking.slotStart.toISOString(),
    },
  });

  // Bust the slot cache so the freshly-confirmed slot disappears from the
  // patient picker before the 5-min TTL expires.
  await invalidateSlotsCache(String(booking.therapistId), booking.timezone || 'Asia/Kolkata');

  return { booking, videoCall, assessment };
}

/**
 * Therapist declines an instant call request.
 * Sets status to INSTANT_DECLINED and notifies the patient.
 */
async function declineInstantBooking({ bookingId, therapistId }) {
  const booking = await Booking.findOne({ _id: bookingId, isDeleted: false });
  if (!booking) {
    throw Object.assign(new Error('Booking not found'), {
      statusCode: 404, code: 'BOOKING_NOT_FOUND',
    });
  }
  if (String(booking.therapistId) !== String(therapistId)) {
    throw Object.assign(new Error('Forbidden — not your booking'), {
      statusCode: 403, code: 'BOOKING_NOT_THERAPIST',
    });
  }
  if (booking.status !== BOOKING_STATUS.INSTANT_PENDING) {
    throw Object.assign(new Error('Booking is not in instant_pending state'), {
      statusCode: 409, code: 'BOOKING_NOT_INSTANT_PENDING',
    });
  }

  booking.status = BOOKING_STATUS.INSTANT_DECLINED;
  await booking.save();

  logger.info({ event: 'INSTANT_BOOKING_DECLINED', bookingId, therapistId });

  await addJob(JOB_NAMES.SEND_NOTIFICATION, {
    userId: String(booking.patientId),
    title: 'Instant Call Declined',
    body: 'Your therapist is not available right now. You can try booking a regular slot.',
    type: NOTIFICATION_TYPES.VIDEO_CALL_DECLINED,
    data: { bookingId: String(booking._id) },
  });

  return { booking };
}

module.exports = {
  listSlots,
  generateSlotsForDate,
  invalidateSlotsCache,
  createBooking,
  getBooking,
  listBookings,
  cancelBooking,
  completeBooking,
  createInstantBooking,
  acceptInstantBooking,
  declineInstantBooking,
  // Exported for tests/consumers that need the snapshot logic directly.
  attachVideoCallAndAssessment,
  snapshotQuestionsForBodyPart,
};

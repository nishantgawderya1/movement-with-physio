'use strict';

/** Local profile closure. Clinical content and some relationships remain
 * stored. Retention and permanent erasure need a separate policy and job.
 */
const { randomUUID } = require('node:crypto');
const { Types } = require('mongoose');
const User = require('../../models/User.model');
const AuditLog = require('../../models/AuditLog.model');
const SessionNote = require('../../models/SessionNote.model');
const TrackingSession = require('../../models/TrackingSession.model');
const ChatRoom = require('../../models/ChatRoom.model');
const cacheManager = require('../cache/cacheManager');
const logger = require('../utils/logger');

const ANONYMIZED = '[DELETED]';

/**
 * Close an active patient or therapist profile.
 *
 * @param {string} clerkId - Clerk user ID of the account to delete
 * @param {'patient'|'therapist'} role
 * @param {object} container - DI container (for notification provider)
 * @returns {Promise<void>}
 */
async function deleteAccount(clerkId, role, container) {
  logger.info({ event: 'DATA_PRIVACY_DELETE_START', clerkId, role });

  // 1. Anonymize the User document (soft delete + PII scrub)
  const user = await User.findOneAndUpdate(
    { clerkId, role },
    {
      $set: {
        email: randomUUID() + '@deleted.invalid',
        medicalHistory: null,
        painLocation: null,
        name: ANONYMIZED,    // User schema has 'name', not 'firstName'/'lastName'
        phone: ANONYMIZED,
        fcmToken: null,
        isDeleted: true,
        deletedAt: new Date(),
        // Preserve: role, clerkId (needed for referential integrity checks)
      },

    },
    { returnDocument: 'after' }
  );

  if (!user) {
    logger.warn({ event: 'DATA_PRIVACY_USER_NOT_FOUND', clerkId });
    return;
  }

  // Clerk IDs are strings in SessionNote. TrackingSession uses ObjectIds
  // and cannot accept a literal deletion marker.
  const owner = role === 'patient' ? 'patientId' : 'therapistId';
  await Promise.all([
    SessionNote.updateMany({ [owner]: clerkId }, { $set: { [owner]: ANONYMIZED } }),
    TrackingSession.updateMany({ [owner]: user._id }, { $set: { [owner]: new Types.ObjectId() } }),
  ]);

  // 3. Remove user from ChatRooms — participants is ObjectId[], use user._id
  await ChatRoom.updateMany(
    { participants: user._id },
    { $pull: { participants: user._id } }
  );

  // 4. Anonymize audit logs
  await AuditLog.updateMany(
    { userId: clerkId },
    { $set: { userId: ANONYMIZED } }
  );

  // 5. Invalidate Redis cache
  await Promise.allSettled([
    cacheManager.invalidate(`patient:profile:${clerkId}`),
    cacheManager.invalidate(`therapist:profile:${clerkId}`),
    cacheManager.invalidate('patient:dashboard:' + clerkId),
    cacheManager.invalidate('therapist:dashboard:' + clerkId),
    cacheManager.invalidate(`user:${clerkId}`),
  ]);

  // 6. Deletion confirmation is returned in the HTTP response; no push needed
  //    (FCM token was already cleared in step 1, so any push would silently fail)

  logger.info({ event: 'DATA_PRIVACY_DELETE_COMPLETE', clerkId, role, userId: user._id });
}

module.exports = { deleteAccount };

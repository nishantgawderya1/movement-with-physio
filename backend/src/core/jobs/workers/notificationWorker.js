'use strict';

const { CRITICAL_NOTIFICATION_TYPES } = require('../../utils/constants');
const { container } = require('../../../container');
const User = require('../../../models/User.model');
const Notification = require('../../../models/Notification.model');
const logger = require('../../utils/logger');

/**
 * Notification handler — processes 'send_notification' jobs:
 *   1. Tries FCM push.
 *   2. If FCM fails for critical types → sends email fallback.
 *   3. Persists notification record in DB.
 *
 * Now invoked by the unified worker (see unifiedWorker.js) — no longer
 * constructs its own BullMQ Worker (that pattern raced other workers on
 * the shared queue and silently lost jobs to early-return).
 */
async function notificationHandler(job) {
  // `category` (optional) is service-supplied (not type-derived) and threads
  // through to FCMAdapter as apns.payload.aps.category for iOS action buttons.
  // Existing callers that omit it pass `undefined`, which FCMAdapter skips.
  const { userId, title, body, type, data, category } = job.data;

  const user = await User.findById(userId).select('fcmToken email').lean();
  if (!user) {
    logger.warn({ event: 'NOTIF_USER_NOT_FOUND', userId });
    return;
  }

  // 1. Try FCM push
  let pushSuccess = false;
  if (user.fcmToken) {
    try {
      const result = await container.notification.sendPush(user.fcmToken, { title, body, data, category });
      pushSuccess = result !== false;
      if (pushSuccess) logger.info({ event: 'NOTIF_PUSH_SENT', userId, type });
    } catch (err) {
      logger.warn({ event: 'FCM_FAILED', userId, type, err: err.message });
    }
  }

  // 2. Email fallback for critical types
  if (!pushSuccess && CRITICAL_NOTIFICATION_TYPES.includes(type) && user.email) {
    try {
      await container.email.sendTransactional(user.email, {
        subject: title,
        templateId: type,
        variables: { title, body, ...data },
      });
      logger.info({ event: 'EMAIL_FALLBACK_SENT', userId, type });
    } catch (err) {
      logger.error({ event: 'EMAIL_FALLBACK_FAILED', userId, type, err: err.message });
    }
  }

  // 3. Persist notification record
  try {
    await Notification.create({ userId, title, body, type, data });
  } catch (err) {
    logger.error({ event: 'NOTIF_DB_WRITE_FAILED', userId, err: err.message });
  }
}

module.exports = { notificationHandler };

'use strict';

const { randomInt, createHmac } = require('node:crypto');
const ApiError = require('../../core/utils/ApiError');
const User = require('../../models/User.model');
const OTP = require('../../models/OTP.model');
const OnboardingDraft = require('../../models/OnboardingDraft.model');
const { getClient } = require('../../config/redis');
const { REDIS_TTL } = require('../../core/utils/constants');
const cacheManager = require('../../core/cache/cacheManager');
const logger = require('../../core/utils/logger');

const OTP_EXPIRY_SECONDS = 10 * 60; // 10 minutes
const OTP_MAX_ATTEMPTS = 5;
const OTP_LOCK_SECONDS = 15 * 60; // 15 minutes lockout

/**
 * Generate a 6-digit OTP code.
 */
function generateOTP() {
  return String(randomInt(100000, 1000000));
}

function otpDigest(...values) {
  return createHmac('sha256', process.env.FIELD_ENCRYPTION_KEY)
    .update(JSON.stringify(['mwp-sms-v1', ...values])).digest('hex');
}

function assertRole(existing, role) {
  if (existing.role !== role) {
    throw new ApiError(409, 'This account is registered in the other app. Use a different email.', {
      code: 'ACCOUNT_ROLE_MISMATCH',
    });
  }
}

/**
 * Generate and send OTP via SMS.
 * @param {string} phone - normalized phone number
 * @param {object} smsProvider - SMSProvider adapter
 */
async function sendOTP(phone, smsProvider, userId) {
  const redis = getClient(process.env.REDIS_URL);
  const identifier = otpDigest(userId, phone);

  // Check if locked (brute force protection)
  const lockKey = `otp:lock:${identifier}`;
  const locked = await redis.get(lockKey);
  if (locked) {
    const ttl = await redis.ttl(lockKey);
    const err = new Error(`Too many attempts. Try again in ${Math.ceil(ttl / 60)} minute(s).`);
    err.statusCode = 429;
    throw err;
  }

  // Generate and persist OTP
  const code = generateOTP();
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_SECONDS * 1000);

  // Upsert: one active OTP per identifier
  await OTP.findOneAndUpdate(
    { identifier },
    { code: otpDigest(identifier, code), expiresAt },
    { upsert: true, returnDocument: 'after' }
  );

  // Send via SMS provider
  await smsProvider.sendSMS(phone, code);
  logger.info({ event: 'OTP_SENT', phone: phone.slice(-4).padStart(phone.length, '*') });
}

/**
 * Verify OTP and return the normalized phone.
 * @param {string} phone
 * @param {string} code
 * @returns {Promise<void>}
 */
async function verifyOTP(phone, code, userId) {
  const redis = getClient(process.env.REDIS_URL);
  const identifier = otpDigest(userId, phone);

  // Check lock
  const lockKey = `otp:lock:${identifier}`;
  const locked = await redis.get(lockKey);
  if (locked) {
    const err = new Error('Account temporarily locked due to too many failed attempts');
    err.statusCode = 429;
    throw err;
  }

  // Atomically consume to prevent two simultaneous successful checks.
  const record = await OTP.findOneAndDelete({
    identifier, code: otpDigest(identifier, code), expiresAt: { $gt: new Date() },
  });
  if (!record) {
    // Increment attempt counter in Redis
    const attemptsKey = `otp:attempts:${identifier}`;
    const attempts = await redis.incr(attemptsKey);
    await redis.expire(attemptsKey, REDIS_TTL.OTP_ATTEMPTS);

    if (attempts >= OTP_MAX_ATTEMPTS) {
      // Lock the identifier
      await redis.setex(lockKey, OTP_LOCK_SECONDS, '1');
      await redis.del(attemptsKey);
      const err = new Error('Too many failed attempts. Account locked for 15 minutes.');
      err.statusCode = 429;
      throw err;
    }

    const remaining = OTP_MAX_ATTEMPTS - attempts;
    const err = new Error(`Invalid or expired OTP. ${remaining} attempt(s) remaining.`);
    err.statusCode = 400;
    throw err;
  }

  await redis.del('otp:attempts:' + identifier, lockKey);
  logger.info({ event: 'OTP_VERIFIED', phone: phone.slice(-4).padStart(phone.length, '*') });
}

/**
 * Save/update onboarding draft for a user.
 */
async function saveOnboardingDraft(userId, step, data) {
  return OnboardingDraft.findOneAndUpdate(
    { userId },
    { step, data, expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
    { upsert: true, returnDocument: 'after' }
  );
}

/**
 * Provision the Mongo User doc for a freshly signed-in Clerk identity.
 *
 * Called by both apps right after Clerk sign-in completes. Idempotent —
 * safe to call on every app launch. Pulls email from Clerk; takes name
 * from the request (apps capture it during onboarding).
 *
 * Throws 409 if the user already exists with a different role.
 *
 * @param {object} args
 * @param {string} args.clerkId   - Clerk session userId
 * @param {string} args.role      - 'patient' | 'therapist'
 * @param {string} [args.name]    - Full name captured in the app (preferred)
 * @param {object} args.authProvider - container.auth (ClerkAdapter)
 * @returns {Promise<{ user: object, isNew: boolean }>}
 */
async function initUser({ clerkId, role, name, onboardingCompleted, authProvider }) {
  const existing = await User.findOne({ clerkId }).lean();

  if (existing) {
    assertRole(existing, role);
    // Backfill fields when the caller provides them and the existing doc
    // is missing them — saves users from re-onboarding.
    const updates = {};
    if (name && !existing.name) updates.name = name;
    if (onboardingCompleted === true && !existing.onboardingCompleted) {
      updates.onboardingCompleted = true;
    }
    if (Object.keys(updates).length > 0) {
      await User.updateOne({ _id: existing._id }, updates);
      Object.assign(existing, updates);
      // Invalidate cached profile views. Without this, the dashboard / book
      // tab keep showing the pre-backfill snapshot (e.g. email instead of
      // name) for up to 15 minutes — the USER_PROFILE TTL.
      await cacheManager.invalidate(`${role}:profile:${clerkId}`).catch(() => {});
    }
    return { user: existing, isNew: false };
  }

  // Only the verified primary email can anchor first-time enrollment.
  const clerkUser = await authProvider.getUser(clerkId);
  const email = clerkUser?.emailAddresses?.find((address) =>
    address.id === clerkUser.primaryEmailAddressId && address.verification?.status === 'verified'
  )?.emailAddress;
  if (!email) {
    const err = new Error('Verify your primary email before signing in');
    err.statusCode = 400;
    throw err;
  }

  const fallbackName = `${clerkUser?.firstName || ''} ${clerkUser?.lastName || ''}`.trim();
  const finalName = (name && name.trim()) || fallbackName || null;

  try {
    const user = await User.create({
      clerkId,
      email: email.toLowerCase(),
      name: finalName,
      role,
      onboardingCompleted: onboardingCompleted === true,
    });

    logger.info({ event: 'AUTH_ME_INIT', clerkId, role, isNew: true });
    return { user: user.toObject(), isNew: true };
  } catch (err) {
    if (err && err.code === 11000) {
      // Both email and clerkId can collide. Recover only the same Clerk
      // identity and recheck the role, regardless of which index won.
      const raced = await User.findOne({ clerkId }).lean();
      if (raced) {
        assertRole(raced, role);
        return { user: raced, isNew: false };
      }
      // Email is held by another User — possibly soft-deleted, since the
      // unique email index is enforced at the Mongo layer and doesn't honor
      // isDeleted. Surface a clean 409 with an actionable code so the
      // client can show a sensible alert (instead of the raw E11000 500
      // the controller used to leak before this fix).
      if (err.keyPattern && err.keyPattern.email) {
        const conflict = new Error('This email is already registered.');
        conflict.statusCode = 409;
        conflict.code = 'USER_EMAIL_TAKEN';
        throw conflict;
      }
    }
    throw err;
  }
}

module.exports = { sendOTP, verifyOTP, saveOnboardingDraft, initUser };

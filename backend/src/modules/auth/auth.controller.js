'use strict';

const { Webhook } = require('svix');
const authService = require('./auth.service');
const { container } = require('../../container');
const apiResponse = require('../../core/utils/apiResponse');
const asyncHandler = require('../../core/utils/asyncHandler');
const User = require('../../models/User.model');
const { deleteAccount: closeProfile } = require('../../core/privacy/dataPrivacyService');
const cacheManager = require('../../core/cache/cacheManager');
const logger = require('../../core/utils/logger');

/**
 * POST /api/v1/auth/send-otp
 * Send OTP to phone number.
 */
const sendOTP = asyncHandler(async (req, res) => {
  const { phone } = req.body;
  await authService.sendOTP(phone, container.sms, req.user.mongoId);
  return apiResponse.success(res, { message: 'OTP sent successfully' });
});

/**
 * POST /api/v1/auth/verify-otp
 * Verify an additional phone number on this account.
 */
const verifyOTP = asyncHandler(async (req, res) => {
  const { phone, code } = req.body;
  await authService.verifyOTP(phone, code, req.user.mongoId);
  await User.updateOne({ _id: req.user.mongoId, isDeleted: false }, { $set: { phone } });
  await cacheManager.invalidate(req.user.role + ':profile:' + req.user.id);
  return apiResponse.success(res, { verified: true });
});

/**
 * POST /api/v1/auth/me/init
 * Provision (or fetch) the Mongo User doc for the signed-in Clerk identity.
 * Each app calls this once after Clerk sign-in, passing its role.
 * Idempotent.
 *
 * Errors thrown by initUser carry statusCode + code (set by the service),
 * so we let asyncHandler forward them to the global error handler — which
 * maps E11000 backstops to clean 409s. The previous local try/catch swallowed
 * raw E11000s as 500s with the Mongo error message verbatim.
 */
const initMe = asyncHandler(async (req, res) => {
  const { role, name, onboardingCompleted } = req.body;
  const { user, isNew } = await authService.initUser({
    clerkId: req.user.id,
    role,
    name,
    onboardingCompleted,
    authProvider: container.auth,
  });
  return apiResponse.success(res, {
    user: {
      _id: user._id,
      clerkId: user.clerkId,
      email: user.email,
      name: user.name,
      role: user.role,
      isVerified: !!user.isVerified,
      onboardingCompleted: user.onboardingCompleted,
    },
    isNew,
  });
});

/**
 * GET /api/v1/auth/profile
 * Return the authenticated user's profile.
 */
const getProfile = asyncHandler(async (req, res) => {
  const user = await User.findOne({ clerkId: req.user.id }).select('-__v -fcmToken');
  if (!user) {
    return apiResponse.error(res, 'User not found', 404, req.correlationId);
  }
  return apiResponse.success(res, user);
});

/**
 * DELETE /api/v1/auth/profile
 * Soft delete account + send confirmation email.
 */
const deleteAccount = asyncHandler(async (req, res) => {
  const user = await User.findOne({ clerkId: req.user.id });
  if (!user) return apiResponse.error(res, 'User not found', 404, req.correlationId);

  await closeProfile(user.clerkId, user.role, container);
  logger.info({ event: 'ACCOUNT_DELETED', userId: user._id });

  // Fire-and-forget email
  container.email?.sendTransactional(user.email, {
      subject: 'Your MWP account has been deleted',
      templateId: 'account_deleted',
      variables: { name: user.name || 'User' },
    })
    .catch((err) => logger.error({ event: 'DELETE_EMAIL_FAILED', err: err.message }));

  return apiResponse.success(res, { message: 'Account deleted successfully' });
});

/**
 * POST /api/v1/auth/webhook/clerk
 * Handle Clerk webhook events (user.created, user.deleted, etc.)
 */
const clerkWebhook = asyncHandler(async (req, res) => {
  const webhookSecret = process.env.CLERK_WEBHOOK_SECRET;
  const svixId = req.headers['svix-id'];
  const svixTimestamp = req.headers['svix-timestamp'];
  const svixSignature = req.headers['svix-signature'];

  if (!svixId || !svixTimestamp || !svixSignature) {
    return apiResponse.error(res, 'Missing Svix headers', 400, req.correlationId);
  }

  let event;
  try {
    const wh = new Webhook(webhookSecret);
    event = wh.verify(req.body, {
      'svix-id': svixId,
      'svix-timestamp': svixTimestamp,
      'svix-signature': svixSignature,
    });
  } catch (err) {
    logger.warn({ event: 'WEBHOOK_VERIFY_FAILED', err: err.message });
    return apiResponse.error(res, 'Invalid webhook signature', 401, req.correlationId);
  }

  const { type, data } = event;
  logger.info({ event: 'CLERK_WEBHOOK', type });

  // Only /me/init knows the chosen role. A creation webhook arriving
  // first must never bind a therapist account to a default patient role.
  if (type === 'user.deleted') {
    const profile = await User.findOne({ clerkId: data.id }).select('role').lean();
    if (profile) await closeProfile(data.id, profile.role, container);
    logger.info({ event: 'CLERK_USER_DELETED', clerkId: data.id });
  }

  if (type === 'user.updated') {
    const email = data.email_addresses?.find((address) =>
      address.id === data.primary_email_address_id && address.verification?.status === 'verified'
    )?.email_address;
    if (email) {
      const name = [data.first_name, data.last_name].filter(Boolean).join(' ').trim();
      await User.updateOne({ clerkId: data.id, isDeleted: false }, { email, ...(name && { name }) });
    }
  }

  return apiResponse.success(res, { received: true });
});

module.exports = { sendOTP, verifyOTP, initMe, getProfile, deleteAccount, clerkWebhook };

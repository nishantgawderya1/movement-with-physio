'use strict';

require('dotenv').config({ path: `.env.${process.env.NODE_ENV || 'development'}` });

const { connect, disconnect } = require('../src/config/database');
const User = require('../src/models/User.model');
const logger = require('../src/core/utils/logger');

async function seed() {
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const clerkId = process.env.ADMIN_CLERK_ID?.trim();
  if (!adminEmail || !clerkId) throw new Error('Set ADMIN_EMAIL and ADMIN_CLERK_ID for the seed account');
  const { createClerkClient } = require('@clerk/express');
  const clerk = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });
  const account = await clerk.users.getUser(clerkId);
  const verified = account.emailAddresses.some((entry) =>
    entry.id === account.primaryEmailAddressId && entry.verification?.status === 'verified'
      && entry.emailAddress.toLowerCase() === adminEmail
  );
  if (!verified) throw new Error('The admin account must have the configured verified primary email');

  await connect(process.env.MONGODB_URI);
  const existing = await User.findOne({ $or: [{ email: adminEmail }, { clerkId }] });
  if (existing) {
    if (existing.role !== 'admin' || existing.email !== adminEmail ||
        (existing.clerkId && existing.clerkId !== clerkId)) {
      throw new Error('Seed identity conflicts with a different account');
    }
    // Repair an old admin seed without overwriting an existing role or identity.
    if (!existing.clerkId) {
      existing.clerkId = clerkId;
      await existing.save();
    }
  } else {
    await User.create({
      clerkId, email: adminEmail, name: process.env.ADMIN_NAME || 'MWP Admin',
      role: 'admin', isVerified: true, onboardingCompleted: true,
    });
  }

  logger.info({ event: 'ADMIN_SEEDED' });
  await disconnect();
}

seed().catch((err) => {
  logger.error({ event: 'SEED_ERROR', err: err.message });
  process.exit(1);
});

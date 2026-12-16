'use strict';

const User = require('../../models/User.model');

// Both HTTP and Socket.IO use the current persisted role. A new therapist
// may finish their profile, but must be verified before seeing patients.
async function resolveSession({ id, email }, { allowPending = false } = {}) {
  if (!id) return null;
  const user = await User.findOne({ clerkId: id })
    .select('_id role onboardingCompleted isVerified')
    .lean();
  if (!user || (user.role === 'therapist' && !user.isVerified && !allowPending)) return null;
  return {
    id, email,
    role: user.role,
    mongoId: String(user._id),
    onboardingCompleted: !!user.onboardingCompleted,
    isVerified: !!user.isVerified,
  };
}

module.exports = { resolveSession };

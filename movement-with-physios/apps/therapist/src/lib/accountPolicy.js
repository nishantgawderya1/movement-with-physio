// The Clerk session proves identity. Only a matching API account can open this app.
export const appRole = 'therapist';

export function accountState(response, clerkId) {
  if (response?.status === 409) return 'conflict';
  const user = response?.data?.user;
  if (!response?.success || !user?._id || !clerkId || user.clerkId !== clerkId) return 'error';
  if (user.role !== appRole) return 'conflict';
  if (user.isVerified !== true) return user.onboardingCompleted ? 'pending' : 'enroll';
  return 'ready';
}

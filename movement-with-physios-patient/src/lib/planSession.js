// Progress is self-reported. One completed set advances one position only.
export function nextSet(exercises, index, set) {
  const lastSet = set >= (exercises[index].sets || 1);
  if (!lastSet) return { index, set: set + 1 };
  if (index + 1 === exercises.length) return null;
  return { index: index + 1, set: 1 };
}

export function hasStarted(plan, now = Date.now()) {
  return new Date(plan.schedule.startDate).getTime() <= now;
}

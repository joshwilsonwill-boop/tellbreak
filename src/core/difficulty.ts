export function getAttackInterval(previousImpactAtMs: number): number {
  if (
    !Number.isInteger(previousImpactAtMs) ||
    previousImpactAtMs < 0 ||
    previousImpactAtMs >= 60000
  ) {
    throw new RangeError('Previous impact must be an integer within the run')
  }

  if (previousImpactAtMs < 15000) {
    return 1350
  }

  if (previousImpactAtMs < 30000) {
    return 1200
  }

  if (previousImpactAtMs < 50000) {
    return 1050
  }

  return 900
}
export function normalizeEventTimestamp(eventTimestampMs: number, performanceTimeOriginMs: number): number {
  if (!Number.isFinite(eventTimestampMs) || !Number.isFinite(performanceTimeOriginMs)) {
    throw new RangeError('Browser event timestamps and time origins must be finite')
  }
  return eventTimestampMs >= 1_000_000_000_000
    ? eventTimestampMs - performanceTimeOriginMs
    : eventTimestampMs
}
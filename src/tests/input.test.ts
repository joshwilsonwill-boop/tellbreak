import { describe, expect, it } from 'vitest'
import { normalizeEventTimestamp } from '../game/input'

describe('browser input timestamps', () => {
  it('preserves high-resolution monotonic timestamp precision', () => {
    expect(normalizeEventTimestamp(324.375, 1_800_000_000_000)).toBe(324.375)
  })

  it('converts legacy epoch-based event timestamps to the performance time origin', () => {
    expect(normalizeEventTimestamp(1_800_000_000_324.375, 1_800_000_000_000)).toBe(324.375)
  })

  it('rejects non-finite event timestamps', () => {
    expect(() => normalizeEventTimestamp(Number.NaN, 1_800_000_000_000)).toThrow(RangeError)
  })
})
import { describe, expect, it } from 'vitest'
import { scoreCounter } from '../core/scoring'
import type { Attack, Lane } from '../core/types'

const attack: Attack = {
  id: 0,
  telegraphAtMs: -900,
  commitmentAtMs: -420,
  impactAtMs: 0,
  previewLane: 'LEFT',
  committedLane: 'LEFT',
}

describe('counter scoring', () => {
  it.each([
    [-421, 'MISS', 0],
    [-420, 'GUARD', 25],
    [-181, 'GUARD', 25],
    [-180, 'CLEAN', 70],
    [-86, 'CLEAN', 70],
    [-85, 'PERFECT', 120],
    [0, 'PERFECT', 120],
    [85, 'PERFECT', 120],
    [86, 'CLEAN', 70],
    [180, 'CLEAN', 70],
    [181, 'MISS', 0],
  ] as const)('grades timing error %i as %s', (timingErrorMs, grade, basePoints) => {
    const result = scoreCounter(attack, 'LEFT', timingErrorMs, 0)

    expect(result.grade).toBe(grade)
    expect(result.timingErrorMs).toBe(timingErrorMs)
    expect(result.basePoints).toBe(basePoints)
    expect(Number.isInteger(result.points)).toBe(true)
  })

  it('turns every wrong-lane input into a zero-point miss and resets the streak', () => {
    const result = scoreCounter(attack, 'RIGHT', -420, 7)

    expect(result).toMatchObject({
      grade: 'MISS',
      timingErrorMs: -420,
      basePoints: 0,
      points: 0,
      streakAfter: 0,
    })
  })

  it.each([
    [0, 120, 1],
    [1, 120, 2],
    [2, 180, 3],
    [4, 180, 5],
    [5, 240, 6],
    [8, 240, 9],
    [9, 360, 10],
  ] as const)(
    'increments streak before applying the multiplier at prior streak %i',
    (previousStreak, expectedPoints, expectedStreak) => {
      const result = scoreCounter(attack, 'LEFT', 0, previousStreak)

      expect(result.points).toBe(expectedPoints)
      expect(result.streakAfter).toBe(expectedStreak)
    },
  )

  it('uses deterministic integer rounding for a CLEAN counter at x1.5', () => {
    const result = scoreCounter(attack, 'LEFT', 100, 2)

    expect(result).toMatchObject({
      grade: 'CLEAN',
      basePoints: 70,
      points: 105,
      streakAfter: 3,
    })
  })

  it.each([
    ['GUARD', -200],
    ['MISS', 181],
  ] as const)('%s resets the combo', (grade, timingErrorMs) => {
    const result = scoreCounter(attack, 'LEFT', timingErrorMs, 10)

    expect(result.grade).toBe(grade)
    expect(result.streakAfter).toBe(0)
  })

  it('awards GUARD its fixed points without a multiplier', () => {
    const result = scoreCounter(attack, 'LEFT', -200, 9)

    expect(result.points).toBe(25)
    expect(result.streakAfter).toBe(0)
  })

  it('rejects fractional timing and invalid streak values', () => {
    expect(() => scoreCounter(attack, 'LEFT', 0.5, 0)).toThrow(RangeError)
    expect(() => scoreCounter(attack, 'LEFT', 0, -1)).toThrow(RangeError)
  })

  it('rejects a successful counter that would overflow the safe streak range', () => {
    expect(() => scoreCounter(attack, 'LEFT', 0, Number.MAX_SAFE_INTEGER)).toThrow(RangeError)
  })

  it('accepts a lane value with the shared lane type', () => {
    const lane: Lane = 'LEFT'
    expect(scoreCounter(attack, lane, 0, 0).grade).toBe('PERFECT')
  })
})
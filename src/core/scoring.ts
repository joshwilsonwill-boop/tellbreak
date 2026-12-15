import type { Attack, CounterGrade, CounterScore, Lane } from './types'

const PERFECT_WINDOW_MS = 85
const CLEAN_WINDOW_MS = 180
const GUARD_EARLIEST_MS = -420
const GUARD_LATEST_MS = -181

function gradeCounter(timingErrorMs: number, correctLane: boolean): CounterGrade {
  if (!correctLane) {
    return 'MISS'
  }

  const absoluteErrorMs = Math.abs(timingErrorMs)
  if (absoluteErrorMs <= PERFECT_WINDOW_MS) {
    return 'PERFECT'
  }
  if (absoluteErrorMs <= CLEAN_WINDOW_MS) {
    return 'CLEAN'
  }
  if (timingErrorMs >= GUARD_EARLIEST_MS && timingErrorMs <= GUARD_LATEST_MS) {
    return 'GUARD'
  }
  return 'MISS'
}

function basePointsFor(grade: CounterGrade): number {
  switch (grade) {
    case 'PERFECT':
      return 120
    case 'CLEAN':
      return 70
    case 'GUARD':
      return 25
    case 'MISS':
      return 0
  }
}

function multiplierFor(streak: number): Readonly<{ numerator: number; denominator: number }> {
  if (streak >= 10) return { numerator: 3, denominator: 1 }
  if (streak >= 6) return { numerator: 2, denominator: 1 }
  if (streak >= 3) return { numerator: 3, denominator: 2 }
  return { numerator: 1, denominator: 1 }
}

export function scoreCounter(
  attack: Attack,
  lane: Lane,
  inputAtMs: number,
  previousStreak: number,
): CounterScore {
  if (!Number.isSafeInteger(inputAtMs)) {
    throw new RangeError('Input timestamp must be a safe integer')
  }
  if (!Number.isSafeInteger(attack.impactAtMs)) {
    throw new RangeError('Attack impact timestamp must be a safe integer')
  }
  if (!Number.isSafeInteger(previousStreak) || previousStreak < 0) {
    throw new RangeError('Streak must be a non-negative safe integer')
  }

  const timingErrorMs = inputAtMs - attack.impactAtMs
  if (!Number.isSafeInteger(timingErrorMs)) {
    throw new RangeError('Timing error must be a safe integer')
  }

  const grade = gradeCounter(timingErrorMs, lane === attack.committedLane)
  const streakAfter = grade === 'PERFECT' || grade === 'CLEAN' ? previousStreak + 1 : 0
  if (!Number.isSafeInteger(streakAfter)) {
    throw new RangeError('Resulting streak must be a safe integer')
  }
  const basePoints = basePointsFor(grade)
  const multiplier = multiplierFor(streakAfter)
  const points =
    grade === 'GUARD' || grade === 'MISS'
      ? basePoints
      : Math.round((basePoints * multiplier.numerator) / multiplier.denominator)

  return Object.freeze({ grade, timingErrorMs, basePoints, points, streakAfter })
}
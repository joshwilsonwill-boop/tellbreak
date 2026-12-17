import { describe, expect, it } from 'vitest'
import type { Attack, AttackResolution, GameSnapshot, Lane } from '../core/types'
import { getArenaVisualState } from '../game/arenaModel'

const attack: Attack = Object.freeze({
  id: 7,
  telegraphAtMs: 1000,
  commitmentAtMs: 1480,
  impactAtMs: 1900,
  previewLane: 'LEFT',
  committedLane: 'RIGHT',
})

function snapshot(
  elapsedMs: number,
  resolvedAttacks: readonly AttackResolution[] = [],
): GameSnapshot {
  return Object.freeze({
    elapsedMs,
    status: 'ACTIVE',
    score: 0,
    streak: 0,
    bestStreak: 0,
    perfects: 0,
    cleans: 0,
    guards: 0,
    misses: 0,
    resolvedAttacks,
    acceptedAttempts: Object.freeze([]),
    currentActionableAttack: undefined,
    checkpoint: undefined,
  })
}

function resolution(at: number, lane?: Lane, streakAfter = lane === undefined ? 0 : 1): AttackResolution {
  const attempt = lane === undefined
    ? null
    : Object.freeze({ attackId: attack.id, lane, atMs: at })
  return Object.freeze({
    attackId: attack.id,
    grade: lane === undefined ? 'MISS' : 'PERFECT',
    timingErrorMs: lane === undefined ? null : 0,
    basePoints: lane === undefined ? 0 : 120,
    points: lane === undefined ? 0 : 120,
    streakAfter,
    resolvedAtMs: at,
    attempt,
  })
}

describe('arena visual model', () => {
  it('shows only the preview lane before commitment and flips to the committed lane at commitment', () => {
    const before = getArenaVisualState([attack], snapshot(1479))
    const committed = getArenaVisualState([attack], snapshot(1480))

    expect(before.attacks).toEqual([
      { attackId: 7, lane: 'LEFT', progress: 479 / 900, committed: false, feintFlip: false },
    ])
    expect(before.tell).toEqual({
      phase: 'WINDUP',
      lane: 'LEFT',
      windupProgress: 479 / 480,
      msSinceCommit: 0,
      feint: false,
    })
    expect(committed.attacks[0]).toMatchObject({
      attackId: 7,
      lane: 'RIGHT',
      committed: true,
      feintFlip: true,
    })
    expect(committed.tell).toEqual({
      phase: 'COMMITTED',
      lane: 'RIGHT',
      windupProgress: 1,
      msSinceCommit: 0,
      feint: true,
    })
    expect(getArenaVisualState([attack], snapshot(1525)).tell.msSinceCommit).toBe(45)
  })

  it('hides attacks before their telegraph and after their inclusive response window', () => {
    expect(getArenaVisualState([attack], snapshot(999)).attacks).toHaveLength(0)
    expect(getArenaVisualState([attack], snapshot(2080)).attacks).toHaveLength(1)
    expect(getArenaVisualState([attack], snapshot(2081)).attacks).toHaveLength(0)
  })

  it('clamps attack movement progress to the telegraph-to-impact interval', () => {
    const visual = getArenaVisualState([attack], snapshot(1900)).attacks[0]
    expect(visual?.progress).toBe(1)
  })

  it('emits recent resolution effects at the attempted lane and expires them after 700 ms', () => {
    const recent = getArenaVisualState([attack], snapshot(1800, [resolution(1450, 'CENTRE')]))
    const expired = getArenaVisualState([attack], snapshot(2151, [resolution(1450, 'CENTRE')]))

    expect(recent.effects).toEqual([
      { attackId: 7, lane: 'CENTRE', grade: 'PERFECT', ageMs: 350, originProgress: 0.5 },
    ])
    expect(expired.effects).toEqual([])
  })

  it('activates the pressure phase at 50000 ms', () => {
    expect(getArenaVisualState([], snapshot(49_999)).pressureActive).toBe(false)
    expect(getArenaVisualState([], snapshot(50_000)).pressureActive).toBe(true)
    expect(getArenaVisualState([], snapshot(49_999)).pressureProgress).toBe(0)
    expect(getArenaVisualState([], snapshot(55_000)).pressureProgress).toBe(0.5)
    expect(getArenaVisualState([], snapshot(60_000)).pressureProgress).toBe(1)
    expect(getArenaVisualState([], snapshot(61_000)).pressureProgress).toBe(1)
  })

  it.each([
    [3, 1.5],
    [6, 2],
    [10, 3],
  ] as const)('pulses the camera at streak milestone %i with multiplier x%f', (streak, multiplier) => {
    const visual = getArenaVisualState([attack], snapshot(1700, [resolution(1500, 'RIGHT', streak)]))
    expect(visual.streakPulse).toEqual({ multiplier, ageMs: 200 })
  })

  it('does not pulse on a non-milestone and expires the latest streak pulse', () => {
    expect(getArenaVisualState([attack], snapshot(1700, [resolution(1500, 'RIGHT', 2)])).streakPulse).toBeNull()
    expect(getArenaVisualState([attack], snapshot(2301, [resolution(1500, 'RIGHT', 3)])).streakPulse).toBeNull()
  })

  it('does not keep a resolved attack visible while its response window remains open', () => {
    const visual = getArenaVisualState([attack], snapshot(1600, [resolution(1550, 'LEFT')]))
    expect(visual.attacks).toHaveLength(0)
  })
})
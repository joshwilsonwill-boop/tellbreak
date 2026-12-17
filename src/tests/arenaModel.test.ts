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

function resolution(at: number, lane?: Lane): AttackResolution {
  const attempt = lane === undefined
    ? null
    : Object.freeze({ attackId: attack.id, lane, atMs: at })
  return Object.freeze({
    attackId: attack.id,
    grade: lane === undefined ? 'MISS' : 'PERFECT',
    timingErrorMs: lane === undefined ? null : 0,
    basePoints: lane === undefined ? 0 : 120,
    points: lane === undefined ? 0 : 120,
    streakAfter: lane === undefined ? 0 : 1,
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
    expect(committed.attacks[0]).toMatchObject({
      attackId: 7,
      lane: 'RIGHT',
      committed: true,
      feintFlip: true,
    })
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
    const recent = getArenaVisualState([attack], snapshot(2500, [resolution(2000, 'CENTRE')]))
    const expired = getArenaVisualState([attack], snapshot(2701, [resolution(2000, 'CENTRE')]))

    expect(recent.effects).toEqual([
      { attackId: 7, lane: 'CENTRE', grade: 'PERFECT', ageMs: 500 },
    ])
    expect(expired.effects).toEqual([])
  })

  it('activates the pressure phase at 50000 ms', () => {
    expect(getArenaVisualState([], snapshot(49_999)).pressureActive).toBe(false)
    expect(getArenaVisualState([], snapshot(50_000)).pressureActive).toBe(true)
  })

  it('does not keep a resolved attack visible while its response window remains open', () => {
    const visual = getArenaVisualState([attack], snapshot(1600, [resolution(1550, 'LEFT')]))
    expect(visual.attacks).toHaveLength(0)
  })
})
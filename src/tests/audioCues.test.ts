import { describe, expect, it } from 'vitest'
import type { Attack, AttackResolution, GameSnapshot } from '../core/types'
import { deriveAudioCues } from '../game/audioCues'

const attack: Attack = Object.freeze({
  id: 1,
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

function resolution(streakAfter = 0): AttackResolution {
  return Object.freeze({
    attackId: attack.id,
    grade: 'CLEAN',
    timingErrorMs: -100,
    basePoints: 70,
    points: 105,
    streakAfter,
    resolvedAtMs: 1600,
    attempt: Object.freeze({ attackId: attack.id, lane: 'LEFT', atMs: 1600 }),
  })
}

describe('arena audio cues', () => {
  it('emits telegraph and commitment cues once as a delayed snapshot crosses each event', () => {
    const cues = deriveAudioCues([attack], snapshot(900), snapshot(1500))

    expect(cues).toEqual([
      { type: 'TELEGRAPH', attackId: 1, lane: 'LEFT', atMs: 1000 },
      { type: 'COMMIT', attackId: 1, lane: 'RIGHT', feint: true, atMs: 1480 },
    ])
    expect(deriveAudioCues([attack], snapshot(1500), snapshot(1500))).toEqual([])
  })

  it('emits a grade cue and streak milestone for a newly resolved counter at the same elapsed time', () => {
    expect(deriveAudioCues([attack], snapshot(1600), snapshot(1600, [resolution(3)]))).toEqual([
      { type: 'COUNTER', attackId: 1, lane: 'LEFT', grade: 'CLEAN', atMs: 1600 },
      { type: 'STREAK_MILESTONE', attackId: 1, multiplier: 1.5, atMs: 1600 },
    ])
  })

  it('emits pressure start once when the timestamp crosses 50000 ms', () => {
    expect(deriveAudioCues([], snapshot(49_999), snapshot(50_000))).toEqual([
      { type: 'PRESSURE_START', atMs: 50_000 },
    ])
    expect(deriveAudioCues([], snapshot(50_000), snapshot(50_001))).toEqual([])
  })

  it('emits no cue when the previous and next snapshots are unchanged', () => {
    expect(deriveAudioCues([attack], snapshot(1200), snapshot(1200))).toEqual([])
  })
})
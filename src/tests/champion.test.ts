import { describe, expect, it } from 'vitest'
import { PRODUCTION_CHALLENGE } from '../core/challenge'
import { createSeatState, submitChallenge, validateSeatState } from '../core/champion'
import { createReplayRecorder, reconstructReplay } from '../core/replay'
import { generateSchedule } from '../core/schedule'
import type { ReplayData } from '../core/types'

function completedReplay(perfects: number): ReplayData {
  const recorder = createReplayRecorder(PRODUCTION_CHALLENGE)
  for (const attack of generateSchedule(PRODUCTION_CHALLENGE).slice(0, perfects)) {
    recorder.submitInput(attack.committedLane, attack.impactAtMs)
  }
  recorder.finishRun()
  return recorder.getReplay()
}

function run(id: string, perfects: number, expectedRevision: number, completedAtMs: number) {
  return { runId: id, initials: 'ABC', replay: completedReplay(perfects), expectedRevision, completedAtMs }
}

describe('champion seat', () => {
  it('claims an open seat, defends losses and ties, and resets progression on takeover', () => {
    const empty = createSeatState(PRODUCTION_CHALLENGE)
    const claimed = submitChallenge(empty, PRODUCTION_CHALLENGE, run('one', 2, 0, 100))
    expect(claimed.outcome).toBe('SEAT_CLAIMED')
    expect(claimed.state.champion).toMatchObject({ runId: 'one', defences: 0, challengersFaced: 0, reignStartedAtMs: 100, lastDefenceAtMs: null })
    const newChampion = claimed.state.champion
    if (newChampion === null || 'replayStatus' in newChampion) throw new Error('Expected verified champion')
    expect(claimed.challengerSummary).toEqual(reconstructReplay(newChampion.replay, PRODUCTION_CHALLENGE))
    const lost = submitChallenge(claimed.state, PRODUCTION_CHALLENGE, run('two', 1, 1, 200))
    expect(lost.outcome).toBe('SEAT_DEFENDED')
    expect(lost.state.champion).toMatchObject({ runId: 'one', defences: 1, challengersFaced: 1, lastDefenceAtMs: 200 })
    const tied = submitChallenge(lost.state, PRODUCTION_CHALLENGE, run('three', 2, 2, 300))
    expect(tied.outcome).toBe('SEAT_DEFENDED')
    expect(tied.state.champion).toMatchObject({ runId: 'one', defences: 2, challengersFaced: 2, lastDefenceAtMs: 300 })
    const taken = submitChallenge(tied.state, PRODUCTION_CHALLENGE, run('four', 3, 3, 400))
    expect(taken.outcome).toBe('SEAT_TAKEN')
    expect(taken.state.champion).toMatchObject({ runId: 'four', defences: 0, challengersFaced: 0, reignStartedAtMs: 400, lastDefenceAtMs: null })
    expect(empty.champion).toBeNull()
  })

  it('ranks at most ten summaries by score, then earlier completion and run ID', () => {
    let state = createSeatState(PRODUCTION_CHALLENGE)
    for (let index = 0; index < 12; index += 1) {
      state = submitChallenge(state, PRODUCTION_CHALLENGE, run(`run-${String(index).padStart(2, '0')}`, index % 3, index, 1000 + index)).state
    }
    expect(state.leaderboard).toHaveLength(10)
    expect(state.leaderboard.map((entry) => entry.runId)).toEqual([
      'run-02', 'run-05', 'run-08', 'run-11', 'run-01', 'run-04', 'run-07', 'run-10', 'run-00', 'run-03',
    ])
    expect(state.leaderboard[0]).toMatchObject({ score: 240, perfects: 2, misses: 50 })
    expect(state.leaderboard[0]).not.toHaveProperty('replay')
  })

  it('orders ties deterministically even when completion times are equal', () => {
    let state = createSeatState(PRODUCTION_CHALLENGE)
    state = submitChallenge(state, PRODUCTION_CHALLENGE, run('z', 1, 0, 100)).state
    state = submitChallenge(state, PRODUCTION_CHALLENGE, run('a', 1, 1, 100)).state
    expect(state.leaderboard.map((entry) => entry.runId)).toEqual(['a', 'z'])
  })

  it('rejects duplicate or stale submissions without changing the existing state', () => {
    const result = submitChallenge(createSeatState(PRODUCTION_CHALLENGE), PRODUCTION_CHALLENGE, run('one', 1, 0, 100))
    expect(() => submitChallenge(result.state, PRODUCTION_CHALLENGE, run('one', 1, 0, 100))).toThrow()
    expect(() => submitChallenge(result.state, PRODUCTION_CHALLENGE, run('one', 1, 1, 100))).toThrow()
    expect(result.state.revision).toBe(1)
    expect(result.state.champion?.defences).toBe(0)
  })

  it('rejects invalid challenger data and quarantines a corrupted incumbent replay', () => {
    const empty = createSeatState(PRODUCTION_CHALLENGE)
    const challenger = run('one', 1, 0, 100)
    expect(() => submitChallenge(empty, PRODUCTION_CHALLENGE, { ...challenger, replay: { ...challenger.replay, schemaVersion: 2 } })).toThrow()
    expect(() => submitChallenge(empty, PRODUCTION_CHALLENGE, { ...challenger, replay: { ...challenger.replay, challenge: { ...PRODUCTION_CHALLENGE, seed: 1 } } })).toThrow()
    expect(() => submitChallenge(empty, PRODUCTION_CHALLENGE, { ...challenger, replay: {} })).toThrow()
    expect(() => submitChallenge(empty, PRODUCTION_CHALLENGE, { ...challenger, initials: 'A!' })).toThrow()
    const claimed = submitChallenge(empty, PRODUCTION_CHALLENGE, challenger).state
    expect(() => validateSeatState({ ...claimed, champion: { ...claimed.champion, defences: 3 } }, PRODUCTION_CHALLENGE)).toThrow()
    expect(validateSeatState({ ...claimed, champion: { ...claimed.champion, replay: {} } }, PRODUCTION_CHALLENGE))
      .toMatchObject({ champion: { runId: 'one', replayStatus: 'QUARANTINED', replay: {} } })
    expect(() => validateSeatState(claimed, { ...PRODUCTION_CHALLENGE, id: 'another' })).toThrow()
  })

  it('copies and freezes nested state and reconstructs instead of trusting scores', () => {
    const claimed = submitChallenge(createSeatState(PRODUCTION_CHALLENGE), PRODUCTION_CHALLENGE, run('one', 1, 0, 100))
    const copied = validateSeatState(JSON.parse(JSON.stringify(claimed.state)), PRODUCTION_CHALLENGE)
    expect(Object.isFrozen(copied)).toBe(true)
    if (copied.champion === null || 'replayStatus' in copied.champion) throw new Error('Expected verified champion')
    expect(Object.isFrozen(copied.champion.replay.inputs)).toBe(true)
    expect(Object.isFrozen(copied.leaderboard[0])).toBe(true)
    expect(() => validateSeatState({ ...copied, champion: { ...copied.champion, score: 999999 } }, PRODUCTION_CHALLENGE)).toThrow()
    expect(copied).toEqual(claimed.state)
  })

  it('rejects plausible cached champion scores inconsistent with the replay', () => {
    const claimed = submitChallenge(createSeatState(PRODUCTION_CHALLENGE), PRODUCTION_CHALLENGE, run('one', 3, 0, 100))
    const entry = claimed.state.leaderboard[0]
    if (entry === undefined) throw new Error('Expected leaderboard entry')
    expect(() => validateSeatState({ ...claimed.state, leaderboard: [{ ...entry, score: 400 }] }, PRODUCTION_CHALLENGE)).toThrow()
    expect(claimed.challengerSummary.score).toBe(420)
  })

  it('quarantines an invalid incumbent replay and admits a valid challenger without changing the seat', () => {
    const claimed = submitChallenge(createSeatState(PRODUCTION_CHALLENGE), PRODUCTION_CHALLENGE, run('one', 2, 0, 100)).state
    const incumbent = claimed.champion
    if (incumbent === null || 'replayStatus' in incumbent) throw new Error('Expected verified champion')
    const corrupted = { ...claimed, champion: { ...incumbent, replay: { ...incumbent.replay, scheduleFingerprint: 'wrong' } } }
    const transition = submitChallenge(corrupted, PRODUCTION_CHALLENGE, run('two', 10, 1, 200))
    expect(transition.outcome).toBe('RUN_COMPLETE')
    expect(transition.incumbentSummary).toBeNull()
    expect(transition.challengerSummary.score).toBeGreaterThan(claimed.leaderboard[0]?.score ?? 0)
    expect(transition.state.champion).toMatchObject({ runId: 'one', defences: 0, challengersFaced: 0, replayStatus: 'QUARANTINED' })
    const quarantined = transition.state.champion
    if (quarantined === null || !('replayStatus' in quarantined)) throw new Error('Expected quarantined champion')
    expect(quarantined.replay).not.toBe(corrupted.champion.replay)
    expect(Object.isFrozen(quarantined.replay)).toBe(true)
    expect(transition.state.leaderboard.map((entry) => entry.runId)).toEqual(['two', 'one'])
    expect(transition.state.revision).toBe(2)
    expect(claimed.champion?.runId).toBe('one')
    expect(claimed.revision).toBe(1)
  })

  it('rejects malformed, unordered, duplicate and sparse leaderboard records', () => {
    let state = createSeatState(PRODUCTION_CHALLENGE)
    state = submitChallenge(state, PRODUCTION_CHALLENGE, run('one', 1, 0, 100)).state
    state = submitChallenge(state, PRODUCTION_CHALLENGE, run('two', 2, 1, 200)).state
    const first = state.leaderboard[0]
    if (first === undefined) throw new Error('Expected leaderboard entry')
    expect(() => validateSeatState({ ...state, leaderboard: [...state.leaderboard].reverse() }, PRODUCTION_CHALLENGE)).toThrow()
    expect(() => validateSeatState({ ...state, leaderboard: [first, first] }, PRODUCTION_CHALLENGE)).toThrow()
    expect(() => validateSeatState({ ...state, leaderboard: Array(1) }, PRODUCTION_CHALLENGE)).toThrow()
    expect(() => validateSeatState({ ...state, leaderboard: [{ ...first, accuracy: -1 }] }, PRODUCTION_CHALLENGE)).toThrow()
  })
})
import { describe, expect, it } from 'vitest'
import { PRODUCTION_CHALLENGE } from '../core/challenge'
import { createReplayRecorder, reconstructReplay, validateReplay } from '../core/replay'
import { generateSchedule } from '../core/schedule'
import type { Lane, ReplayData, ReplayInputEvent } from '../core/types'

const lanes: readonly Lane[] = ['LEFT', 'CENTRE', 'RIGHT']

function makeCompletedReplay(): ReplayData {
  const recorder = createReplayRecorder(PRODUCTION_CHALLENGE)
  recorder.finishRun()
  return recorder.getReplay()
}

function expectReplayError(action: () => unknown, code: string): void {
  expect(action).toThrow(expect.objectContaining({ code }))
}

describe('deterministic replay', () => {
  it('records accepted inputs only, including wrong lanes, without attack IDs or cached results', () => {
    const attacks = generateSchedule(PRODUCTION_CHALLENGE)
    const first = attacks[0]
    expect(first).toBeDefined()
    if (first === undefined) return
    const wrongLane = lanes.find((lane) => lane !== first.committedLane)
    expect(wrongLane).toBeDefined()
    if (wrongLane === undefined) return

    const recorder = createReplayRecorder(PRODUCTION_CHALLENGE, { runId: 'run-1' })
    expect(recorder.submitInput(first.committedLane, first.commitmentAtMs - 1).status).toBe('IGNORED')
    expect(recorder.submitInput(wrongLane, first.impactAtMs).status).toBe('ACCEPTED')
    expect(recorder.submitInput(first.committedLane, first.impactAtMs).status).toBe('IGNORED')
    const summary = recorder.finishRun()
    const replay = recorder.getReplay()

    expect(replay).toMatchObject({
      schemaVersion: 1,
      challenge: PRODUCTION_CHALLENGE,
      metadata: { runId: 'run-1' },
      inputs: [{ lane: wrongLane, atMs: first.impactAtMs }],
    })
    expect(replay.inputs[0]).not.toHaveProperty('attackId')
    expect(replay).not.toHaveProperty('score')
    expect(reconstructReplay(replay, PRODUCTION_CHALLENGE)).toEqual(summary)
  })

  it('preserves timestamp precision and the original order of recorded events', () => {
    const attacks = generateSchedule(PRODUCTION_CHALLENGE)
    const first = attacks[0]
    const second = attacks[1]
    expect(first).toBeDefined()
    expect(second).toBeDefined()
    if (first === undefined || second === undefined) return
    const recorder = createReplayRecorder(PRODUCTION_CHALLENGE)
    const firstAtMs = first.impactAtMs + 86
    const secondAtMs = second.impactAtMs - 85

    recorder.submitInput(first.committedLane, firstAtMs)
    recorder.submitInput(second.committedLane, secondAtMs)
    const summary = recorder.finishRun()
    const replay = recorder.getReplay()

    expect(replay.inputs).toEqual([
      { lane: first.committedLane, atMs: firstAtMs },
      { lane: second.committedLane, atMs: secondAtMs },
    ])
    expect(replay.inputs[0]?.atMs).toBe(first.impactAtMs + 86)
    expect(reconstructReplay(replay, PRODUCTION_CHALLENGE)).toEqual(summary)
  })

  it('does not record a repeated identical-time press after the first accepted event', () => {
    const first = generateSchedule(PRODUCTION_CHALLENGE)[0]
    expect(first).toBeDefined()
    if (first === undefined) return
    const wrongLane = lanes.find((lane) => lane !== first.committedLane)
    expect(wrongLane).toBeDefined()
    if (wrongLane === undefined) return
    const recorder = createReplayRecorder(PRODUCTION_CHALLENGE)

    recorder.submitInput(wrongLane, first.impactAtMs)
    recorder.submitInput(first.committedLane, first.impactAtMs)
    const summary = recorder.finishRun()

    expect(recorder.getReplay().inputs).toEqual([
      { lane: wrongLane, atMs: first.impactAtMs },
    ])
    expect(summary.acceptedAttempts).toHaveLength(1)
    expect(summary.misses).toBe(52)
    expect(summary.resolvedAttacks[0]).toMatchObject({ attackId: first.id, grade: 'MISS' })
    expect(reconstructReplay(recorder.getReplay(), PRODUCTION_CHALLENGE)).toEqual(summary)
  })

  it('reconstructs an empty input sequence by deriving unanswered misses', () => {
    const replay = makeCompletedReplay()
    const summary = reconstructReplay(replay, PRODUCTION_CHALLENGE)

    expect(replay.inputs).toEqual([])
    expect(summary).toMatchObject({
      totalScheduledAttacks: 52,
      misses: 52,
      score: 0,
      accuracy: 0,
      elapsedMs: PRODUCTION_CHALLENGE.durationMs,
    })
  })

  it('reconstructs repeatedly with identical authoritative results', () => {
    const attacks = generateSchedule(PRODUCTION_CHALLENGE)
    const recorder = createReplayRecorder(PRODUCTION_CHALLENGE)
    for (const [index, attack] of attacks.entries()) {
      if (index % 3 === 0) {
        recorder.submitInput(attack.committedLane, attack.impactAtMs)
      }
    }
    const recordedSummary = recorder.finishRun()
    const replay = recorder.getReplay()

    expect(reconstructReplay(replay, PRODUCTION_CHALLENGE)).toEqual(recordedSummary)
    expect(reconstructReplay(replay, PRODUCTION_CHALLENGE)).toEqual(recordedSummary)
  })

  it('round-trips reproducible input patterns across multiple challenge seeds', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const challenge = { ...PRODUCTION_CHALLENGE, seed }
      const recorder = createReplayRecorder(challenge)
      const attacks = generateSchedule(challenge)

      for (const [index, attack] of attacks.entries()) {
        if (index % 4 !== 0) continue
        const offsets = [-420, 0, 86] as const
        const lane =
          index % 8 === 0
            ? lanes.find((candidate) => candidate !== attack.committedLane)
            : attack.committedLane
        const offset = offsets[index % offsets.length]
        if (lane === undefined || offset === undefined) continue
        recorder.submitInput(lane, attack.impactAtMs + offset)
      }

      const recordedSummary = recorder.finishRun()
      expect(reconstructReplay(recorder.getReplay(), challenge), `seed=${seed}`).toEqual(
        recordedSummary,
      )
    }
  })

  it('allows the inclusive response deadline and omits an input after it', () => {
    const first = generateSchedule(PRODUCTION_CHALLENGE)[0]
    expect(first).toBeDefined()
    if (first === undefined) return
    const recorder = createReplayRecorder(PRODUCTION_CHALLENGE)

    expect(recorder.submitInput(first.committedLane, first.impactAtMs + 180).status).toBe('ACCEPTED')
    expect(recorder.submitInput(first.committedLane, first.impactAtMs + 181).status).toBe('IGNORED')
    const summary = recorder.finishRun()

    expect(recorder.getReplay().inputs).toEqual([
      { lane: first.committedLane, atMs: first.impactAtMs + 180 },
    ])
    expect(reconstructReplay(recorder.getReplay(), PRODUCTION_CHALLENGE)).toEqual(summary)
  })

  it('validates against the caller expected challenge and exact canonical schedule', () => {
    const replay = makeCompletedReplay()
    const attacks = generateSchedule(PRODUCTION_CHALLENGE)
    const canonicalSchedule = attacks.map((attack) => [
      attack.id,
      attack.telegraphAtMs,
      attack.commitmentAtMs,
      attack.impactAtMs,
      attack.previewLane,
      attack.committedLane,
    ])

    expect(replay.scheduleFingerprint).toBe(
      `tellbreak-schedule-v1:${JSON.stringify(canonicalSchedule)}`,
    )
    expect(validateReplay(replay, PRODUCTION_CHALLENGE)).toEqual(replay)
  })

  it('returns a defensive immutable copy from validation', () => {
    const first = generateSchedule(PRODUCTION_CHALLENGE)[0]
    expect(first).toBeDefined()
    if (first === undefined) return
    const recorder = createReplayRecorder(PRODUCTION_CHALLENGE, { runId: 'immutable-run' })
    recorder.submitInput(first.committedLane, first.impactAtMs)
    recorder.finishRun()
    const replay = recorder.getReplay()
    const validated = validateReplay(replay, PRODUCTION_CHALLENGE)
    const event = validated.inputs[0]

    expect(validated).not.toBe(replay)
    expect(Object.isFrozen(validated)).toBe(true)
    expect(Object.isFrozen(validated.challenge)).toBe(true)
    expect(Object.isFrozen(validated.inputs)).toBe(true)
    expect(validated.challenge).not.toBe(replay.challenge)
    expect(validated.inputs).not.toBe(replay.inputs)
    expect(validated.metadata).not.toBe(replay.metadata)
    expect(validated.metadata && Object.isFrozen(validated.metadata)).toBe(true)
    expect(event).toBeDefined()
    if (event === undefined) return
    expect(Object.isFrozen(event)).toBe(true)
    expect(Reflect.set(event, 'lane', 'RIGHT')).toBe(false)
    expect(replay.inputs[0]?.lane).toBe(first.committedLane)
  })

  it('rejects malformed schemas, unsupported versions, incompatible challenges, and schedules', () => {
    const replay = makeCompletedReplay()
    const malformedValues: readonly unknown[] = [null, [], 'replay', { ...replay, inputs: {} }]
    for (const value of malformedValues) {
      expectReplayError(() => validateReplay(value, PRODUCTION_CHALLENGE), 'MALFORMED')
    }

    expectReplayError(
      () => validateReplay({ ...replay, schemaVersion: 2 }, PRODUCTION_CHALLENGE),
      'UNSUPPORTED_SCHEMA_VERSION',
    )
    expectReplayError(
      () =>
        validateReplay(
          { ...replay, challenge: { ...replay.challenge, engineVersion: 2 } },
          PRODUCTION_CHALLENGE,
        ),
      'INCOMPATIBLE_ENGINE_VERSION',
    )
    expectReplayError(
      () =>
        validateReplay(
          { ...replay, challenge: { ...replay.challenge, seed: 20270102 } },
          PRODUCTION_CHALLENGE,
        ),
      'CHALLENGE_MISMATCH',
    )
    expectReplayError(
      () =>
        validateReplay(
          { ...replay, challenge: { ...replay.challenge, id: 'another-challenge' } },
          PRODUCTION_CHALLENGE,
        ),
      'CHALLENGE_MISMATCH',
    )
    expectReplayError(
      () => validateReplay({ ...replay, score: 999999 }, PRODUCTION_CHALLENGE),
      'MALFORMED',
    )
    expectReplayError(
      () => validateReplay({ ...replay, scheduleFingerprint: 'wrong-schedule' }, PRODUCTION_CHALLENGE),
      'SCHEDULE_MISMATCH',
    )
  })

  it('rejects invalid event times, lanes, and event sequences the engine would ignore', () => {
    const replay = makeCompletedReplay()
    const first = generateSchedule(PRODUCTION_CHALLENGE)[0]
    expect(first).toBeDefined()
    if (first === undefined) return

    const invalidEvents: readonly ReplayInputEvent[] = [
      { lane: first.committedLane, atMs: first.impactAtMs + 1.5 },
      { lane: first.committedLane, atMs: -1 },
      { lane: first.committedLane, atMs: Number.NaN },
      { lane: first.committedLane, atMs: Number.POSITIVE_INFINITY },
      { lane: first.committedLane, atMs: PRODUCTION_CHALLENGE.durationMs + 1 },
    ]
    for (const event of invalidEvents) {
      expectReplayError(
        () => validateReplay({ ...replay, inputs: [event] }, PRODUCTION_CHALLENGE),
        'INVALID_EVENT',
      )
    }
    expectReplayError(
      () =>
        validateReplay(
          { ...replay, inputs: [{ lane: 'UP', atMs: first.impactAtMs }] },
          PRODUCTION_CHALLENGE,
        ),
      'INVALID_EVENT',
    )
    expectReplayError(
      () =>
        validateReplay(
          {
            ...replay,
            inputs: [{ lane: first.committedLane, atMs: first.impactAtMs, attackId: first.id }],
          },
          PRODUCTION_CHALLENGE,
        ),
      'INVALID_EVENT',
    )
    expectReplayError(
      () =>
        validateReplay(
          {
            ...replay,
            inputs: [
              { lane: first.committedLane, atMs: first.impactAtMs },
              { lane: first.committedLane, atMs: first.impactAtMs - 1 },
            ],
          },
          PRODUCTION_CHALLENGE,
        ),
      'UNACCEPTED_EVENT',
    )
  })

  it('rejects recorded presses that were outside a response window or repeated', () => {
    const replay = makeCompletedReplay()
    const first = generateSchedule(PRODUCTION_CHALLENGE)[0]
    expect(first).toBeDefined()
    if (first === undefined) return

    expectReplayError(
      () =>
        validateReplay(
          { ...replay, inputs: [{ lane: first.committedLane, atMs: first.commitmentAtMs - 1 }] },
          PRODUCTION_CHALLENGE,
        ),
      'UNACCEPTED_EVENT',
    )
    expectReplayError(
      () =>
        validateReplay(
          {
            ...replay,
            inputs: [
              { lane: first.committedLane, atMs: first.impactAtMs },
              { lane: 'RIGHT', atMs: first.impactAtMs },
            ],
          },
          PRODUCTION_CHALLENGE,
        ),
      'UNACCEPTED_EVENT',
    )
  })

  it('only exposes a replay after the run is finalized', () => {
    const recorder = createReplayRecorder(PRODUCTION_CHALLENGE)

    expect(() => recorder.getReplay()).toThrowError(/finalized/i)
    recorder.finishRun()
    expect(recorder.getReplay().schemaVersion).toBe(1)
    expect(() => recorder.submitInput('LEFT', 0)).toThrowError(/finalized/i)
  })
})
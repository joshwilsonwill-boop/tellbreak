import { describe, expect, it } from 'vitest'
import { PRODUCTION_CHALLENGE } from '../core/challenge'
import { createGameEngine } from '../core/engine'
import { generateSchedule } from '../core/schedule'
import type { Attack, Lane } from '../core/types'

const lanes: readonly Lane[] = ['LEFT', 'CENTRE', 'RIGHT']

function attackAt(impactAtMs: number, id = 0): Attack {
  return {
    id,
    telegraphAtMs: impactAtMs - 900,
    commitmentAtMs: impactAtMs - 420,
    impactAtMs,
    previewLane: 'LEFT',
    committedLane: 'LEFT',
  }
}

function createEngine(attacks?: readonly Attack[]) {
  return createGameEngine(PRODUCTION_CHALLENGE, attacks)
}

function expectAccepted(engine: ReturnType<typeof createEngine>, lane: Lane, atMs: number) {
  const result = engine.submitInput(lane, atMs)
  expect(result.status).toBe('ACCEPTED')
  return result
}

describe('event-time game engine', () => {
  it('accepts the first valid counter and records the assigned attempt', () => {
    const attacks = generateSchedule(PRODUCTION_CHALLENGE)
    const first = attacks[0]
    expect(first).toBeDefined()
    if (first === undefined) return
    const engine = createEngine()

    expectAccepted(engine, first.committedLane, first.impactAtMs)

    expect(engine.getSnapshot()).toMatchObject({
      elapsedMs: first.impactAtMs,
      status: 'ACTIVE',
      score: 120,
      streak: 1,
      bestStreak: 1,
      perfects: 1,
      cleans: 0,
      guards: 0,
      misses: 0,
      acceptedAttempts: [{ attackId: first.id, lane: first.committedLane, atMs: first.impactAtMs }],
    })
  })

  it('ignores a pre-window input without recording an attempt', () => {
    const first = generateSchedule(PRODUCTION_CHALLENGE)[0]
    expect(first).toBeDefined()
    if (first === undefined) return
    const engine = createEngine()

    expect(engine.submitInput(first.committedLane, first.commitmentAtMs - 1)).toMatchObject({
      status: 'IGNORED',
      reason: 'NO_ACTIONABLE_ATTACK',
    })
    expect(engine.getSnapshot().acceptedAttempts).toHaveLength(0)
    expect(engine.getSnapshot().resolvedAttacks).toHaveLength(0)
  })

  it('allows only one accepted input per attack', () => {
    const first = generateSchedule(PRODUCTION_CHALLENGE)[0]
    expect(first).toBeDefined()
    if (first === undefined) return
    const engine = createEngine()

    expectAccepted(engine, first.committedLane, first.impactAtMs)
    expect(engine.submitInput('RIGHT', first.impactAtMs).status).toBe('IGNORED')
    expect(engine.getSnapshot().acceptedAttempts).toHaveLength(1)
    expect(engine.getSnapshot().resolvedAttacks).toHaveLength(1)
  })

  it('records a wrong-lane first attempt and resolves it as MISS', () => {
    const first = generateSchedule(PRODUCTION_CHALLENGE)[0]
    expect(first).toBeDefined()
    if (first === undefined) return
    const engine = createEngine()
    const wrongLane = lanes.find((lane) => lane !== first.committedLane)
    expect(wrongLane).toBeDefined()
    if (wrongLane === undefined) return

    const submission = expectAccepted(engine, wrongLane, first.impactAtMs)

    expect(submission).toMatchObject({ resolution: { grade: 'MISS', points: 0 } })
    expect(engine.getSnapshot()).toMatchObject({ score: 0, streak: 0, misses: 1 })
    expect(engine.getSnapshot().acceptedAttempts[0]).toMatchObject({ lane: wrongLane })
  })

  it('does not expire an attack at its inclusive response deadline', () => {
    const first = generateSchedule(PRODUCTION_CHALLENGE)[0]
    expect(first).toBeDefined()
    if (first === undefined) return
    const engine = createEngine()
    const deadline = first.impactAtMs + 180

    engine.advanceTo(deadline)
    expect(engine.getSnapshot().misses).toBe(0)
    expect(engine.getSnapshot().currentActionableAttack?.id).toBe(first.id)
    expectAccepted(engine, first.committedLane, deadline)

    expect(engine.getSnapshot()).toMatchObject({ score: 70, cleans: 1, misses: 0 })
  })

  it('expires only after the inclusive deadline and rejects a +181 ms input', () => {
    const first = generateSchedule(PRODUCTION_CHALLENGE)[0]
    expect(first).toBeDefined()
    if (first === undefined) return
    const engine = createEngine()

    expect(engine.submitInput(first.committedLane, first.impactAtMs + 181).status).toBe('IGNORED')
    expect(engine.getSnapshot()).toMatchObject({ misses: 1, resolvedAttacks: [{ grade: 'MISS' }] })
  })

  it('processes missed attacks chronologically after a delayed update', () => {
    const attacks = generateSchedule(PRODUCTION_CHALLENGE)
    const engine = createEngine()
    const targetTime = (attacks[5]?.impactAtMs ?? 0) + 181

    engine.advanceTo(targetTime)

    expect(engine.getSnapshot().resolvedAttacks.map(({ attackId }) => attackId)).toEqual([
      0, 1, 2, 3, 4, 5,
    ])
    expect(engine.getSnapshot().elapsedMs).toBe(targetTime)
    expect(engine.getSnapshot().misses).toBe(6)
    expect(engine.getSnapshot().resolvedAttacks.some(({ attackId }) => attackId === 6)).toBe(false)
  })

  it('rejects out-of-order timestamps without changing prior state', () => {
    const first = generateSchedule(PRODUCTION_CHALLENGE)[0]
    expect(first).toBeDefined()
    if (first === undefined) return
    const engine = createEngine()
    engine.advanceTo(first.impactAtMs)
    const before = engine.getSnapshot()

    expect(() => engine.submitInput(first.committedLane, first.impactAtMs - 1)).toThrow(RangeError)
    expect(engine.getSnapshot()).toEqual(before)
  })

  it('captures an accepted input timestamped exactly at 30000 ms in the checkpoint', () => {
    const syntheticAttack = attackAt(30000)
    const engine = createEngine([syntheticAttack])

    engine.advanceTo(30000)
    expectAccepted(engine, 'LEFT', 30000)

    expect(engine.getSnapshot().checkpoint).toEqual({ elapsedMs: 30000, score: 120, streak: 1 })
  })

  it('captures the checkpoint before processing misses after 30000 ms', () => {
    const engine = createEngine([attackAt(29900)])

    engine.advanceTo(30000 + 81)

    expect(engine.getSnapshot().checkpoint).toEqual({ elapsedMs: 30000, score: 0, streak: 0 })
    expect(engine.getSnapshot().misses).toBe(1)
  })

  it('handles an input exactly at the checkpoint consistently whichever API reaches it first', () => {
    const schedule = [attackAt(30000)]
    const advanceFirst = createEngine(schedule)
    const inputFirst = createEngine(schedule)

    advanceFirst.advanceTo(30000)
    expectAccepted(advanceFirst, 'LEFT', 30000)
    expectAccepted(inputFirst, 'LEFT', 30000)
    inputFirst.advanceTo(30000)

    expect(inputFirst.getSnapshot()).toEqual(advanceFirst.getSnapshot())
  })

  it('accepts the exact response-opening timestamp at -420 ms', () => {
    const first = attackAt(1800)
    const engine = createEngine([first])

    expectAccepted(engine, first.committedLane, first.commitmentAtMs)

    expect(engine.getSnapshot()).toMatchObject({ score: 25, guards: 1, misses: 0 })
  })

  it('does not expire an unanswered attack whose inclusive deadline is exactly the checkpoint', () => {
    const engine = createEngine([attackAt(29820)])

    engine.advanceTo(30000)

    expect(engine.getSnapshot()).toMatchObject({
      misses: 0,
      resolvedAttacks: [],
      checkpoint: { elapsedMs: 30000, score: 0, streak: 0 },
    })

    engine.advanceTo(30001)

    expect(engine.getSnapshot()).toMatchObject({
      misses: 1,
      resolvedAttacks: [{ grade: 'MISS', resolvedAtMs: 30001 }],
      checkpoint: { elapsedMs: 30000, score: 0, streak: 0 },
    })
  })

  it('includes a +180 ms checkpoint input in the checkpoint in either call order', () => {
    const schedule = [attackAt(29820)]
    const advanceFirst = createEngine(schedule)
    const inputFirst = createEngine(schedule)

    advanceFirst.advanceTo(30000)
    expectAccepted(advanceFirst, 'LEFT', 30000)
    expectAccepted(inputFirst, 'LEFT', 30000)
    inputFirst.advanceTo(30000)

    expect(inputFirst.getSnapshot()).toEqual(advanceFirst.getSnapshot())
    expect(advanceFirst.getSnapshot().checkpoint).toEqual({ elapsedMs: 30000, score: 70, streak: 1 })
  })

  it('expires the prior attack before attributing an adjacent-window handoff input', () => {
    const first = attackAt(1800, 0)
    const next = attackAt(2401, 1)
    const engine = createEngine([first, next])

    expectAccepted(engine, 'LEFT', 1981)

    expect(engine.getSnapshot()).toMatchObject({
      cleans: 0,
      guards: 1,
      misses: 1,
      resolvedAttacks: [
        { attackId: 0, grade: 'MISS', resolvedAtMs: 1981 },
        { attackId: 1, grade: 'GUARD', resolvedAtMs: 1981 },
      ],
    })
  })

  it('rejects backward and post-duration timestamps', () => {
    const engine = createEngine()
    engine.advanceTo(100)
    expect(() => engine.advanceTo(99)).toThrow(RangeError)
    expect(() => engine.advanceTo(60001)).toThrow(RangeError)
    expect(() => engine.submitInput('LEFT', 60001)).toThrow(RangeError)
  })

  it('accepts an input at the final inclusive response timestamp before finalization', () => {
    const finalAttack = attackAt(59820)
    const engine = createEngine([finalAttack])

    engine.advanceTo(60000)
    expectAccepted(engine, 'LEFT', 60000)

    expect(engine.finishRun()).toMatchObject({
      totalScheduledAttacks: 1,
      cleans: 1,
      misses: 0,
      accuracy: 100,
    })
  })

  it('resolves a response window closing exactly at duration during finalization', () => {
    const finalAttack = attackAt(59820)
    const engine = createEngine([finalAttack])

    const summary = engine.finishRun()

    expect(summary).toMatchObject({
      totalScheduledAttacks: 1,
      misses: 1,
      accuracy: 0,
      resolvedAttacks: [{ attackId: 0, grade: 'MISS', resolvedAtMs: 60000 }],
    })
  })

  it('finishes every scheduled attack and returns an immutable complete summary once', () => {
    const engine = createEngine()
    const summary = engine.finishRun()

    expect(summary).toMatchObject({
      score: 0,
      totalScheduledAttacks: 52,
      perfects: 0,
      cleans: 0,
      guards: 0,
      misses: 52,
      accuracy: 0,
      acceptedAttempts: [],
    })
    expect(engine.getSnapshot()).toMatchObject({ elapsedMs: 60000, status: 'FINISHED' })
    expect(Object.isFrozen(summary)).toBe(true)
    expect(Object.isFrozen(summary.resolvedAttacks)).toBe(true)
    const firstResolution = summary.resolvedAttacks[0]
    expect(firstResolution).toBeDefined()
    if (firstResolution !== undefined) {
      expect(Object.isFrozen(firstResolution)).toBe(true)
      expect(Reflect.set(firstResolution, 'grade', 'PERFECT')).toBe(false)
    }
    expect(() => engine.finishRun()).toThrow(Error)
    expect(() => engine.submitInput('LEFT', 60000)).toThrow(Error)
  })

  it('reports zero accuracy for an empty schedule', () => {
    const summary = createEngine([]).finishRun()

    expect(summary).toMatchObject({ totalScheduledAttacks: 0, accuracy: 0, resolvedAttacks: [] })
  })

  it('keeps accepted attempts in a finished summary runtime-immutable', () => {
    const engine = createEngine([attackAt(1800)])
    expectAccepted(engine, 'LEFT', 1800)
    const summary = engine.finishRun()
    const attempt = summary.acceptedAttempts[0]

    expect(attempt).toBeDefined()
    if (attempt === undefined) return
    expect(Object.isFrozen(attempt)).toBe(true)
    expect(Reflect.set(attempt, 'lane', 'RIGHT')).toBe(false)
    expect(engine.getSnapshot().acceptedAttempts[0]?.lane).toBe('LEFT')
  })

  it('produces the same summary for frequent, irregular, delayed, and event-only updates', () => {
    const schedule = generateSchedule(PRODUCTION_CHALLENGE)
    const inputAttackIds = [0, 1, 3, 10, 20, 40] as const
    const inputs = inputAttackIds.flatMap((id, index) => {
      const attack = schedule[id]
      if (attack === undefined) return []
      return [{
        atMs: attack.impactAtMs,
        lane: index === 2 ? 'RIGHT' as const : attack.committedLane,
      }]
    })

    function run(mode: 'frequent' | 'irregular' | 'delayed' | 'event-only') {
      const engine = createEngine()
      let elapsed = 0
      let stepIndex = 0
      for (const input of inputs) {
        const stepSize = mode === 'frequent' ? 16 : mode === 'irregular' ? 37 : 0
        while (stepSize > 0 && elapsed + stepSize <= input.atMs) {
          elapsed += stepSize
          engine.advanceTo(elapsed)
        }
        if (mode === 'delayed' && input.atMs - elapsed > 5000) {
          elapsed = input.atMs - 1000
          engine.advanceTo(elapsed)
        }
        if (mode === 'irregular' && stepIndex % 2 === 0 && elapsed < input.atMs) {
          elapsed = input.atMs - 1
          engine.advanceTo(elapsed)
        }
        expectAccepted(engine, input.lane, input.atMs)
        elapsed = input.atMs
        stepIndex += 1
      }
      const summary = engine.finishRun()
      return { summary, snapshot: engine.getSnapshot() }
    }

    const reference = run('frequent')
    expect(run('irregular')).toEqual(reference)
    expect(run('delayed')).toEqual(reference)
    expect(run('event-only')).toEqual(reference)
  })

  it('returns immutable snapshots with defensively isolated result objects', () => {
    const engine = createEngine()
    const first = generateSchedule(PRODUCTION_CHALLENGE)[0]
    expect(first).toBeDefined()
    if (first === undefined) return
    expectAccepted(engine, first.committedLane, first.impactAtMs)
    const snapshot = engine.getSnapshot()

    expect(Object.isFrozen(snapshot)).toBe(true)
    expect(Object.isFrozen(snapshot.resolvedAttacks)).toBe(true)
    const resolution = snapshot.resolvedAttacks[0]
    const attempt = snapshot.acceptedAttempts[0]
    expect(resolution).toBeDefined()
    expect(attempt).toBeDefined()
    if (resolution === undefined || attempt === undefined) return
    expect(Object.isFrozen(resolution)).toBe(true)
    expect(Object.isFrozen(attempt)).toBe(true)
    expect(Reflect.set(resolution, 'grade', 'MISS')).toBe(false)
    expect(Reflect.set(attempt, 'lane', 'RIGHT')).toBe(false)
    expect(engine.getSnapshot().resolvedAttacks[0]?.grade).toBe('PERFECT')
    expect(engine.getSnapshot().acceptedAttempts[0]?.lane).toBe(first.committedLane)
  })

  it('rejects non-integer event times', () => {
    const engine = createEngine()
    expect(() => engine.advanceTo(1.5)).toThrow(RangeError)
    expect(() => engine.submitInput('LEFT', 1.5)).toThrow(RangeError)
    expect(() => engine.advanceTo(Number.NaN)).toThrow(RangeError)
    expect(() => engine.submitInput('LEFT', Number.POSITIVE_INFINITY)).toThrow(RangeError)
    expect(() => engine.advanceTo(-1)).toThrow(RangeError)
  })
})
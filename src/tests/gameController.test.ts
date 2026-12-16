import { describe, expect, it } from 'vitest'
import { PRODUCTION_CHALLENGE } from '../core/challenge'
import { LANES } from '../core/types'
import { generateSchedule } from '../core/schedule'
import { createReplayRecorder, reconstructReplay } from '../core/replay'
import { createGameplayController } from '../game/controller'
import { createSeatRepository, SEAT_STORAGE_KEY } from '../persistence/seatStorage'

function memoryStorage(initialValue: string | null = null) {
  let value = initialValue
  let writes = 0
  return {
    port: {
      getItem: (key: string) => key === SEAT_STORAGE_KEY ? value : null,
      setItem: (key: string, next: string) => {
        if (key === SEAT_STORAGE_KEY) {
          value = next
          writes += 1
        }
      },
    },
    contents: () => value,
    writes: () => writes,
  }
}

function setup(storage = memoryStorage(), options: { readFails?: boolean; writeFails?: boolean } = {}) {
  const port = {
    getItem: (key: string) => {
      if (options.readFails) throw new Error('read unavailable')
      return storage.port.getItem(key)
    },
    setItem: (key: string, value: string) => {
      if (options.writeFails) throw new Error('write unavailable')
      storage.port.setItem(key, value)
    },
  }
  const repository = createSeatRepository(port, PRODUCTION_CHALLENGE)
  const controller = createGameplayController({
    challenge: PRODUCTION_CHALLENGE,
    repository,
    runId: 'run-controller-1',
    wallNow: () => 1_800_000_000_000,
  })
  return { controller, repository, storage }
}

function completeRun(controller: ReturnType<typeof createGameplayController>, startAtMs = 10000): void {
  controller.startRun(startAtMs)
  controller.advanceTo(startAtMs + PRODUCTION_CHALLENGE.durationMs)
}

describe('gameplay controller', () => {
  it('records accepted wrong-lane attempts and reconstructs the completed result through the replay engine', () => {
    const { controller } = setup()
    const attack = generateSchedule(PRODUCTION_CHALLENGE)[0]
    if (attack === undefined) throw new Error('Production schedule must have a first attack')
    const wrongLane = LANES.find((lane) => lane !== attack.committedLane)
    if (wrongLane === undefined) throw new Error('A different lane must exist')

    controller.startRun(10000)
    expect(controller.submitInput(wrongLane, 11800)).toMatchObject({ status: 'ACCEPTED' })
    expect(controller.submitInput(attack.committedLane, 11800)).toMatchObject({ status: 'IGNORED' })
    controller.advanceTo(70000)

    const completed = controller.getSnapshot()
    expect(completed.phase).toBe('INITIALS')
    if (completed.phase !== 'INITIALS') throw new Error('Expected initials phase')
    if (completed.game === null || completed.summary === null || completed.replay === null) {
      throw new Error('Completed run must include its game, summary, and replay')
    }
    expect(completed.game.acceptedAttempts).toHaveLength(1)
    expect(completed.game.acceptedAttempts[0]).toMatchObject({ lane: wrongLane, atMs: 1800 })
    expect(completed.summary.misses).toBeGreaterThan(0)
    expect(completed.summary).toEqual(reconstructReplay(completed.replay, PRODUCTION_CHALLENGE))
  })

  it('rounds browser event timestamps once to the engine millisecond and preserves accepted event order', () => {
    const { controller } = setup()
    controller.startRun(20000)
    expect(controller.submitInput('LEFT', 21380.4)).toMatchObject({ status: 'ACCEPTED' })
    controller.advanceTo(21380.4)
    const snapshot = controller.getSnapshot()
    expect(snapshot.phase).toBe('ACTIVE')
    if (snapshot.phase !== 'ACTIVE' || snapshot.game === null) throw new Error('Expected active phase')
    expect(snapshot.game.acceptedAttempts[0]).toMatchObject({ atMs: 1380, lane: 'LEFT' })
    expect(snapshot.game.elapsedMs).toBe(1380)
  })

  it('persists a replay-verified first champion once, then exposes the saved seat result', () => {
    const { controller, repository, storage } = setup()
    completeRun(controller)

    expect(controller.submitInitials('ABC')).toBe('SAVED')
    expect(controller.submitInitials('ABC')).toBe('ALREADY_SUBMITTED')
    expect(storage.writes()).toBe(1)
    const saved = repository.load()
    expect(saved).toMatchObject({ status: 'LOADED', state: { revision: 1, champion: { initials: 'ABC' } } })
    expect(controller.getSnapshot()).toMatchObject({
      phase: 'RESULTS',
      result: { outcome: 'SEAT_CLAIMED', saved: true },
    })
  })

  it('does not present a takeover when persistence fails after a valid completed run', () => {
    const { controller, storage } = setup(memoryStorage(), { writeFails: true })
    completeRun(controller)

    expect(controller.submitInitials('GUE')).toBe('NOT_SAVED')
    expect(controller.getSnapshot()).toMatchObject({
      phase: 'RESULTS',
      result: { outcome: 'RUN_COMPLETE', saved: false, errorCode: 'WRITE_FAILED' },
    })
    expect(storage.contents()).toBeNull()
    expect(storage.writes()).toBe(0)
  })

  it('plays without readable storage but marks the result RUN COMPLETE and does not attempt a write', () => {
    const { controller, storage } = setup(memoryStorage(), { readFails: true })
    completeRun(controller)

    expect(controller.submitInitials('GUE')).toBe('NOT_SAVED')
    expect(controller.getSnapshot()).toMatchObject({
      phase: 'RESULTS',
      result: { outcome: 'RUN_COMPLETE', saved: false, errorCode: 'READ_FAILED' },
    })
    expect(storage.writes()).toBe(0)
  })

  it('rejects a stale start-of-run revision without presenting a saved seat transition', () => {
    const { controller, repository } = setup()
    controller.startRun(10000)
    const emptyReplay = createReplayRecorder(PRODUCTION_CHALLENGE)
    emptyReplay.finishRun()
    expect(repository.commit({
      expectedRevision: 0,
      runId: 'other-run',
      initials: 'OTH',
      completedAtMs: 1,
      replay: emptyReplay.getReplay(),
    })).toMatchObject({ status: 'SAVED' })

    controller.advanceTo(70000)
    expect(controller.submitInitials('GUE')).toBe('NOT_SAVED')
    expect(controller.getSnapshot()).toMatchObject({
      phase: 'RESULTS',
      result: { outcome: 'RUN_COMPLETE', saved: false, errorCode: 'STALE_REVISION' },
    })
  })

  it('abandons an active run without finalizing or persisting it', () => {
    const { controller, storage } = setup()
    controller.startRun(10000)
    controller.advanceTo(20000)

    controller.abandon()
    controller.advanceTo(70000)

    expect(controller.getSnapshot().phase).toBe('ABANDONED')
    expect(storage.writes()).toBe(0)
  })

  it('rejects invalid initials without consuming the completed run', () => {
    const { controller } = setup()
    completeRun(controller)

    expect(controller.submitInitials('A!')).toBe('INVALID_INITIALS')
    expect(controller.getSnapshot().phase).toBe('INITIALS')
    expect(controller.submitInitials('GUE')).toBe('SAVED')
  })
})
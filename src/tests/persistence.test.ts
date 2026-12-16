import { describe, expect, it } from 'vitest'
import { PRODUCTION_CHALLENGE } from '../core/challenge'
import { createReplayRecorder } from '../core/replay'
import { generateSchedule } from '../core/schedule'
import { createSeatRepository } from '../persistence/seatStorage'

function submission(runId: string, expectedRevision = 0, perfects = 0) {
  const recorder = createReplayRecorder(PRODUCTION_CHALLENGE)
  for (const attack of generateSchedule(PRODUCTION_CHALLENGE).slice(0, perfects)) {
    recorder.submitInput(attack.committedLane, attack.impactAtMs)
  }
  recorder.finishRun()
  return { runId, expectedRevision, initials: 'GUE', completedAtMs: 100, replay: recorder.getReplay() }
}

function memoryStorage(initial: string | null = null) {
  let value = initial
  let writes = 0
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => { value = next; writes += 1 },
    contents: () => value,
    writes: () => writes,
  }
}

describe('seat storage', () => {
  it('distinguishes missing storage and a missing record from a read failure', () => {
    expect(createSeatRepository(undefined, PRODUCTION_CHALLENGE).load()).toMatchObject({ status: 'ERROR', code: 'UNAVAILABLE' })
    expect(createSeatRepository(memoryStorage(), PRODUCTION_CHALLENGE).load()).toEqual({ status: 'MISSING' })
    const broken = { getItem: () => { throw new Error('denied') }, setItem: () => {} }
    expect(createSeatRepository(broken, PRODUCTION_CHALLENGE).load()).toMatchObject({ status: 'ERROR', code: 'READ_FAILED' })
    expect(createSeatRepository(broken, PRODUCTION_CHALLENGE).commit(submission('one'))).toMatchObject({ status: 'ERROR', code: 'READ_FAILED' })
  })

  it('commits a complete envelope once and reloads an equivalent frozen state', () => {
    const storage = memoryStorage()
    const repository = createSeatRepository(storage, PRODUCTION_CHALLENGE)
    const saved = repository.commit(submission('one'))
    expect(saved.status).toBe('SAVED')
    if (saved.status !== 'SAVED') throw new Error('Expected save')
    expect(storage.writes()).toBe(1)
    const loaded = createSeatRepository(storage, PRODUCTION_CHALLENGE).load()
    expect(loaded).toEqual({ status: 'LOADED', state: saved.transition.state })
    if (loaded.status !== 'LOADED') throw new Error('Expected load')
    if (loaded.state.champion === null || 'replayStatus' in loaded.state.champion) throw new Error('Expected verified champion')
    expect(Object.isFrozen(loaded.state.champion.replay.inputs)).toBe(true)
    expect(repository.commit(submission('one'))).toMatchObject({ status: 'ERROR', code: 'STALE_REVISION' })
    expect(storage.writes()).toBe(1)
    expect(repository.commit(submission('two', 1))).toMatchObject({ status: 'SAVED', transition: { outcome: 'SEAT_DEFENDED' } })
  })

  it.each([
    ['broken JSON', '{', 'MALFORMED_JSON'],
    ['oversized record', 'x'.repeat(65537), 'TOO_LARGE'],
    ['unsupported schema', '{"schemaVersion":2}', 'UNSUPPORTED_SCHEMA_VERSION'],
    ['missing schema', '{}', 'INVALID_STATE'],
    ['non-integer schema', '{"schemaVersion":"1"}', 'INVALID_STATE'],
    ['invalid state', '{"schemaVersion":1}', 'INVALID_STATE'],
  ])('does not overwrite %s', (_label, original, code) => {
    const storage = memoryStorage(original)
    const repository = createSeatRepository(storage, PRODUCTION_CHALLENGE)
    expect(repository.load()).toMatchObject({ status: 'ERROR', code })
    expect(repository.commit(submission('one'))).toMatchObject({ status: 'ERROR', code })
    expect(storage.contents()).toBe(original)
    expect(storage.writes()).toBe(0)
  })

  it('rejects incompatible seat challenges and quarantines incompatible incumbent replays', () => {
    const storage = memoryStorage()
    const repository = createSeatRepository(storage, PRODUCTION_CHALLENGE)
    expect(repository.commit(submission('one')).status).toBe('SAVED')
    const original = storage.contents()
    const differentChallenge = { ...PRODUCTION_CHALLENGE, id: 'different' }
    expect(createSeatRepository(storage, differentChallenge).load()).toMatchObject({ status: 'ERROR', code: 'INCOMPATIBLE' })
    if (original === null) throw new Error('Expected stored value')
    const data: unknown = JSON.parse(original)
    if (typeof data !== 'object' || data === null || !('champion' in data) || typeof data.champion !== 'object' || data.champion === null || !('replay' in data.champion) || typeof data.champion.replay !== 'object' || data.champion.replay === null) throw new Error('Expected champion')
    Object.assign(data.champion.replay, { schemaVersion: 999 })
    const corrupt = JSON.stringify(data)
    const incompatible = memoryStorage(corrupt)
    const badRepository = createSeatRepository(incompatible, PRODUCTION_CHALLENGE)
    expect(badRepository.load()).toMatchObject({ status: 'LOADED', state: { champion: { replayStatus: 'QUARANTINED' } } })
    expect(badRepository.commit(submission('two', 1, 1))).toMatchObject({ status: 'SAVED', transition: { outcome: 'RUN_COMPLETE' } })
    const reloaded = badRepository.load()
    expect(reloaded).toMatchObject({
      status: 'LOADED',
      state: { champion: { runId: 'one', replayStatus: 'QUARANTINED' }, lastRunId: 'two' },
    })
    if (reloaded.status !== 'LOADED' || reloaded.state.champion === null || !('replayStatus' in reloaded.state.champion)) {
      throw new Error('Expected quarantined champion')
    }
    expect(reloaded.state.champion.replay).toMatchObject({ schemaVersion: 999 })
  })

  it('reports write failures and preserves the existing state', () => {
    const storage = memoryStorage()
    expect(createSeatRepository(storage, PRODUCTION_CHALLENGE).commit(submission('one')).status).toBe('SAVED')
    const original = storage.contents()
    const broken = { getItem: storage.getItem, setItem: () => { throw new Error('quota') } }
    expect(createSeatRepository(broken, PRODUCTION_CHALLENGE).commit(submission('two', 1))).toMatchObject({ status: 'ERROR', code: 'WRITE_FAILED' })
    expect(storage.contents()).toBe(original)
  })

  it('preserves a quarantined incumbent while saving a valid challenger to the leaderboard', () => {
    const seedStorage = memoryStorage()
    const first = createSeatRepository(seedStorage, PRODUCTION_CHALLENGE).commit(submission('one', 0, 1))
    if (first.status !== 'SAVED') throw new Error('Expected initial save')
    const incumbent = first.transition.state.champion
    if (incumbent === null || 'replayStatus' in incumbent) throw new Error('Expected verified incumbent')
    const corruptedState = {
      ...first.transition.state,
      champion: { ...incumbent, replay: { ...incumbent.replay, scheduleFingerprint: 'wrong' } },
    }
    const originalReplay = corruptedState.champion.replay
    const storage = memoryStorage(JSON.stringify(corruptedState))
    const repository = createSeatRepository(storage, PRODUCTION_CHALLENGE)
    expect(repository.load()).toMatchObject({ status: 'LOADED', state: { champion: { replayStatus: 'QUARANTINED' } } })

    const result = repository.commit(submission('two', 1, 2))
    expect(result).toMatchObject({ status: 'SAVED', transition: { outcome: 'RUN_COMPLETE' } })
    expect(storage.writes()).toBe(1)
    const loaded = repository.load()
    expect(loaded).toMatchObject({
      status: 'LOADED',
      state: {
        champion: { runId: 'one', defences: 0, replayStatus: 'QUARANTINED', replay: originalReplay },
        revision: 2,
        lastRunId: 'two',
      },
    })
    if (loaded.status !== 'LOADED') throw new Error('Expected loaded state')
    if (loaded.state.champion === null || !('replayStatus' in loaded.state.champion)) throw new Error('Expected quarantined champion')
    expect(Object.isFrozen(loaded.state.champion)).toBe(true)
    expect(Object.isFrozen(loaded.state.champion.replay)).toBe(true)
    expect(loaded.state.leaderboard.map((entry) => entry.runId)).toEqual(['two', 'one'])
  })

  it('rejects an oversized new envelope without writing', () => {
    const storage = memoryStorage()
    const recorder = createReplayRecorder(PRODUCTION_CHALLENGE, { runId: 'x'.repeat(65537) })
    recorder.finishRun()
    const result = createSeatRepository(storage, PRODUCTION_CHALLENGE).commit({ ...submission('one'), replay: recorder.getReplay() })
    expect(result).toMatchObject({ status: 'ERROR', code: 'TOO_LARGE' })
    expect(storage.contents()).toBeNull()
    expect(storage.writes()).toBe(0)
  })

  it('does not write invalid challenger data or silently reset corrupt summaries', () => {
    const storage = memoryStorage()
    const repository = createSeatRepository(storage, PRODUCTION_CHALLENGE)
    expect(repository.commit({ ...submission('one'), replay: {} })).toMatchObject({ status: 'ERROR' })
    expect(storage.writes()).toBe(0)
    expect(repository.commit(submission('one')).status).toBe('SAVED')
    const original = storage.contents()
    if (original === null) throw new Error('Expected stored value')
    const corrupt = original.replace('"score":0', '"score":99999')
    expect(corrupt).not.toBe(original)
    const corruptStorage = memoryStorage(corrupt)
    const corruptRepository = createSeatRepository(corruptStorage, PRODUCTION_CHALLENGE)
    expect(corruptRepository.load()).toMatchObject({ status: 'ERROR', code: 'INVALID_STATE' })
    expect(corruptRepository.commit(submission('two', 1))).toMatchObject({ status: 'ERROR', code: 'INVALID_STATE' })
    expect(corruptStorage.contents()).toBe(corrupt)
  })
})
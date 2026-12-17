import { describe, expect, it } from 'vitest'
import { PRODUCTION_CHALLENGE } from '../core/challenge'
import { generateSchedule } from '../core/schedule'
import { createReplayRecorder, reconstructReplay } from '../core/replay'
import type { ReplayData } from '../core/types'
import { createReplayPlayback } from '../game/replayPlayback'

function makeReplay(): ReplayData {
  const schedule = generateSchedule(PRODUCTION_CHALLENGE)
  const firstAttack = schedule[0]
  if (firstAttack === undefined) throw new Error('Production schedule must include an attack')
  const recorder = createReplayRecorder(PRODUCTION_CHALLENGE, { runId: 'playback-test' })
  recorder.submitInput(firstAttack.committedLane, firstAttack.impactAtMs)
  recorder.finishRun()
  return recorder.getReplay()
}

describe('attract replay playback', () => {
  it('reconstructs the verified replay score at the full challenge duration', () => {
    const replay = makeReplay()
    const playback = createReplayPlayback(replay, PRODUCTION_CHALLENGE)
    const snapshot = playback.snapshotAt(PRODUCTION_CHALLENGE.durationMs)
    const summary = reconstructReplay(replay, PRODUCTION_CHALLENGE)

    expect(playback.label).toBe('CHAMPION REPLAY')
    expect(snapshot.score).toBe(summary.score)
    expect(snapshot.perfects).toBe(summary.perfects)
    expect(snapshot.misses).toBe(summary.misses)
    expect(snapshot.status).toBe('FINISHED')
  })

  it('rebuilds correctly when attract playback rewinds and loops', () => {
    const playback = createReplayPlayback(makeReplay(), PRODUCTION_CHALLENGE)
    expect(playback.snapshotAt(2500).score).toBe(120)
    expect(playback.snapshotAt(1700).score).toBe(0)
    expect(playback.snapshotAt(2500).score).toBe(120)
  })

  it('creates an engine-valid perfect demo stream when no champion replay exists', () => {
    const playback = createReplayPlayback(null, PRODUCTION_CHALLENGE)
    const snapshot = playback.snapshotAt(PRODUCTION_CHALLENGE.durationMs)

    expect(playback.label).toBe('DEMO RUN')
    expect(snapshot.perfects).toBe(generateSchedule(PRODUCTION_CHALLENGE).length)
    expect(snapshot.misses).toBe(0)
    expect(snapshot.status).toBe('FINISHED')
  })

  it('produces the same snapshots across independent playback instances', () => {
    const replay = makeReplay()
    const first = createReplayPlayback(replay, PRODUCTION_CHALLENGE)
    const second = createReplayPlayback(replay, PRODUCTION_CHALLENGE)

    expect(first.snapshotAt(10_000)).toEqual(second.snapshotAt(10_000))
  })
})
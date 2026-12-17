import { createGameEngine } from '../core/engine'
import { generateSchedule } from '../core/schedule'
import { validateReplay } from '../core/replay'
import type { ChallengeConfig, GameSnapshot, ReplayData, ReplayInputEvent } from '../core/types'

export type ReplayPlayback = Readonly<{
  label: 'CHAMPION REPLAY' | 'DEMO RUN'
  snapshotAt: (elapsedMs: number) => GameSnapshot
}>

function validateElapsedMs(elapsedMs: number, durationMs: number): void {
  if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0 || elapsedMs > durationMs) {
    throw new RangeError(`Playback time must be an integer from 0 to ${durationMs}`)
  }
}

export function createReplayPlayback(
  sourceReplay: ReplayData | null,
  challenge: ChallengeConfig,
): ReplayPlayback {
  const schedule = generateSchedule(challenge)
  const replay = sourceReplay === null ? null : validateReplay(sourceReplay, challenge)
  const inputs: readonly ReplayInputEvent[] = replay === null
    ? Object.freeze(schedule.map((attack) => Object.freeze({ lane: attack.committedLane, atMs: attack.impactAtMs })))
    : replay.inputs

  let engine = createGameEngine(challenge, schedule)
  let inputIndex = 0
  let elapsedMs = 0
  let finished = false

  function reset(): void {
    engine = createGameEngine(challenge, schedule)
    inputIndex = 0
    elapsedMs = 0
    finished = false
  }

  return Object.freeze({
    label: replay === null ? 'DEMO RUN' : 'CHAMPION REPLAY',
    snapshotAt(requestedElapsedMs: number): GameSnapshot {
      validateElapsedMs(requestedElapsedMs, challenge.durationMs)
      if (requestedElapsedMs < elapsedMs) reset()
      if (finished) return engine.getSnapshot()

      while (inputIndex < inputs.length) {
        const event = inputs[inputIndex]
        if (event === undefined || event.atMs > requestedElapsedMs) break
        const submission = engine.submitInput(event.lane, event.atMs)
        if (submission.status !== 'ACCEPTED') {
          throw new Error('Validated replay input was not accepted by the gameplay engine')
        }
        inputIndex += 1
      }

      if (requestedElapsedMs === challenge.durationMs) {
        engine.advanceTo(requestedElapsedMs)
        engine.finishRun()
        finished = true
      } else {
        engine.advanceTo(requestedElapsedMs)
      }
      elapsedMs = requestedElapsedMs
      return engine.getSnapshot()
    },
  })
}
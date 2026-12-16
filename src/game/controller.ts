import { PRODUCTION_CHALLENGE } from '../core/challenge'
import { reconstructReplay, createReplayRecorder } from '../core/replay'
import type {
  ChallengeConfig,
  GameSnapshot,
  InputSubmission,
  Lane,
  ReplayData,
  RunSummary,
} from '../core/types'
import { createSeatState } from '../core/champion'
import type { SeatState, SeatTransition } from '../core/champion'
import { createSeatRepository } from '../persistence/seatStorage'

type SeatRepository = ReturnType<typeof createSeatRepository>
type SeatLoadResult = ReturnType<SeatRepository['load']>
type SeatCommitResult = ReturnType<SeatRepository['commit']>
type StorageErrorCode =
  | Extract<SeatLoadResult, { status: 'ERROR' }>['code']
  | Extract<SeatCommitResult, { status: 'ERROR' }>['code']

export type ControllerPhase = 'READY' | 'ACTIVE' | 'INITIALS' | 'RESULTS' | 'ABANDONED'

export type ControllerInputResult = InputSubmission | Readonly<{
  status: 'IGNORED'
  reason: 'OUTSIDE_RUN' | 'STALE_EVENT' | 'NOT_ACTIVE'
}>

export type InitialsSubmissionResult = 'SAVED' | 'NOT_SAVED' | 'INVALID_INITIALS' | 'ALREADY_SUBMITTED' | 'NOT_WAITING'

export type ControllerResult = Readonly<{
  outcome: SeatTransition['outcome']
  saved: boolean
  errorCode: string | null
  initials: string
  transition: SeatTransition | null
}>

export type GameplayControllerSnapshot = Readonly<{
  phase: ControllerPhase
  challenge: ChallengeConfig
  game: GameSnapshot | null
  summary: RunSummary | null
  replay: ReplayData | null
  seatState: SeatState | null
  storageError: StorageErrorCode | null
  result: ControllerResult | null
}>

export type GameplayController = Readonly<{
  startRun: (monotonicStartMs: number) => void
  advanceTo: (monotonicTimeMs: number) => void
  submitInput: (lane: Lane, eventTimestampMs: number) => ControllerInputResult
  submitInitials: (initials: string) => InitialsSubmissionResult
  abandon: () => void
  getSnapshot: () => GameplayControllerSnapshot
}>

export type GameplayControllerOptions = Readonly<{
  repository: SeatRepository
  runId: string
  challenge?: ChallengeConfig
  wallNow?: () => number
}>

function ignored(reason: 'OUTSIDE_RUN' | 'STALE_EVENT' | 'NOT_ACTIVE'): ControllerInputResult {
  return Object.freeze({ status: 'IGNORED', reason })
}

function copyChallenge(challenge: ChallengeConfig): ChallengeConfig {
  return Object.freeze({
    id: challenge.id,
    seed: challenge.seed,
    engineVersion: challenge.engineVersion,
    durationMs: challenge.durationMs,
  })
}

export function createGameplayController(options: GameplayControllerOptions): GameplayController {
  if (options.runId.length === 0 || options.runId.length > 128) {
    throw new RangeError('Run ID must contain between 1 and 128 characters')
  }

  const challenge = copyChallenge(options.challenge ?? PRODUCTION_CHALLENGE)
  const wallNow = options.wallNow ?? Date.now
  let phase: ControllerPhase = 'READY'
  let runStartedAtMs: number | undefined
  let startRevision: number | undefined
  let recorder: ReturnType<typeof createReplayRecorder> | undefined
  let summary: RunSummary | null = null
  let replay: ReplayData | null = null
  let completedAtMs: number | undefined
  let seatState: SeatState | null = null
  let storageError: StorageErrorCode | null = null
  let result: ControllerResult | null = null
  let submissionAttempted = false

  function finalize(): void {
    if (phase !== 'ACTIVE' || recorder === undefined) return

    const recordedSummary = recorder.finishRun()
    replay = recorder.getReplay()
    const reconstructedSummary = reconstructReplay(replay, challenge)
    if (JSON.stringify(recordedSummary) !== JSON.stringify(reconstructedSummary)) {
      throw new Error('Completed replay did not reconstruct the recorded run summary')
    }
    summary = reconstructedSummary
    completedAtMs = wallNow()
    phase = 'INITIALS'
  }

  function toElapsedMs(monotonicTimeMs: number): number {
    if (!Number.isFinite(monotonicTimeMs) || runStartedAtMs === undefined) {
      throw new RangeError('A finite monotonic timestamp is required for an active run')
    }
    return Math.round(monotonicTimeMs - runStartedAtMs)
  }

  function snapshot(): GameplayControllerSnapshot {
    return Object.freeze({
      phase,
      challenge,
      game: recorder?.getSnapshot() ?? null,
      summary,
      replay,
      seatState,
      storageError,
      result,
    })
  }

  function advanceTo(monotonicTimeMs: number): void {
    if (phase !== 'ACTIVE' || recorder === undefined) return
    const requestedElapsedMs = toElapsedMs(monotonicTimeMs)
    if (requestedElapsedMs < 0) throw new RangeError('Gameplay time cannot precede the run start')

    const elapsedMs = Math.min(requestedElapsedMs, challenge.durationMs)
    if (elapsedMs < recorder.getSnapshot().elapsedMs) {
      throw new RangeError('Gameplay controller time cannot move backwards')
    }
    recorder.advanceTo(elapsedMs)
    if (elapsedMs === challenge.durationMs) finalize()
  }

  return Object.freeze({
    startRun(monotonicStartMs: number): void {
      if (phase !== 'READY') throw new Error('Gameplay controller can start only once')
      if (!Number.isFinite(monotonicStartMs) || monotonicStartMs < 0) {
        throw new RangeError('Run start must be a non-negative monotonic timestamp')
      }

      runStartedAtMs = monotonicStartMs
      const loaded = options.repository.load()
      if (loaded.status === 'LOADED') {
        seatState = loaded.state
      } else if (loaded.status === 'MISSING') {
        seatState = createSeatState(challenge)
      } else {
        storageError = loaded.code
      }
      startRevision = seatState?.revision
      recorder = createReplayRecorder(challenge, { runId: options.runId })
      phase = 'ACTIVE'
    },

    advanceTo(monotonicTimeMs: number): void {
      advanceTo(monotonicTimeMs)
    },

    submitInput(lane: Lane, eventTimestampMs: number): ControllerInputResult {
      if (phase !== 'ACTIVE' || recorder === undefined) return ignored('NOT_ACTIVE')
      const elapsedMs = toElapsedMs(eventTimestampMs)
      if (elapsedMs < 0) return ignored('OUTSIDE_RUN')
      if (elapsedMs > challenge.durationMs) {
        advanceTo(eventTimestampMs)
        return ignored('OUTSIDE_RUN')
      }
      if (elapsedMs < recorder.getSnapshot().elapsedMs) return ignored('STALE_EVENT')
      return recorder.submitInput(lane, elapsedMs)
    },

    submitInitials(initials: string): InitialsSubmissionResult {
      if (phase !== 'INITIALS') return submissionAttempted ? 'ALREADY_SUBMITTED' : 'NOT_WAITING'
      if (!/^[A-Za-z0-9]{3}$/.test(initials)) return 'INVALID_INITIALS'
      if (submissionAttempted) return 'ALREADY_SUBMITTED'
      submissionAttempted = true

      if (seatState === null || startRevision === undefined || replay === null || summary === null) {
        result = Object.freeze({
          outcome: 'RUN_COMPLETE',
          saved: false,
          errorCode: storageError ?? 'UNAVAILABLE',
          initials,
          transition: null,
        })
        phase = 'RESULTS'
        return 'NOT_SAVED'
      }

      if (typeof completedAtMs !== 'number' || !Number.isSafeInteger(completedAtMs) || completedAtMs < 0) {
        result = Object.freeze({
          outcome: 'RUN_COMPLETE',
          saved: false,
          errorCode: 'INVALID_SUBMISSION',
          initials,
          transition: null,
        })
        phase = 'RESULTS'
        return 'NOT_SAVED'
      }

      let committed: SeatCommitResult
      try {
        committed = options.repository.commit({
          expectedRevision: startRevision,
          runId: options.runId,
          initials,
          completedAtMs,
          replay,
        })
      } catch {
        result = Object.freeze({
          outcome: 'RUN_COMPLETE',
          saved: false,
          errorCode: 'COMMIT_FAILED',
          initials,
          transition: null,
        })
        phase = 'RESULTS'
        return 'NOT_SAVED'
      }

      if (committed.status === 'SAVED') {
        seatState = committed.transition.state
        storageError = null
        result = Object.freeze({
          outcome: committed.transition.outcome,
          saved: true,
          errorCode: null,
          initials,
          transition: committed.transition,
        })
        phase = 'RESULTS'
        return 'SAVED'
      }

      storageError = committed.code
      result = Object.freeze({
        outcome: 'RUN_COMPLETE',
        saved: false,
        errorCode: committed.code,
        initials,
        transition: null,
      })
      phase = 'RESULTS'
      return 'NOT_SAVED'
    },

    abandon(): void {
      if (phase === 'ACTIVE') phase = 'ABANDONED'
    },

    getSnapshot(): GameplayControllerSnapshot {
      return snapshot()
    },
  })
}
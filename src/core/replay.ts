import { createGameEngine } from './engine'
import { generateSchedule } from './schedule'
import { LANES } from './types'
import type {
  Attack,
  ChallengeConfig,
  Lane,
  ReplayData,
  ReplayInputEvent,
  ReplayMetadata,
  ReplayRecorder,
  RunSummary,
} from './types'

export const REPLAY_SCHEMA_VERSION = 1

const SUPPORTED_ENGINE_VERSION = 1
const SCHEDULE_FINGERPRINT_PREFIX = 'tellbreak-schedule-v1:'

export type ReplayValidationErrorCode =
  | 'MALFORMED'
  | 'UNSUPPORTED_SCHEMA_VERSION'
  | 'INCOMPATIBLE_ENGINE_VERSION'
  | 'CHALLENGE_MISMATCH'
  | 'SCHEDULE_MISMATCH'
  | 'INVALID_EVENT'
  | 'UNACCEPTED_EVENT'

export class ReplayValidationError extends Error {
  readonly code: ReplayValidationErrorCode

  constructor(
    code: ReplayValidationErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'ReplayValidationError'
    this.code = code
  }
}

type ReplayReconstruction = Readonly<{
  replay: ReplayData
  summary: RunSummary
}>

type ScheduleFingerprintTuple = readonly [
  number,
  number,
  number,
  number,
  Lane,
  Lane,
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasOnlyKeys(value: Record<string, unknown>, allowedKeys: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowedKeys.includes(key))
}

function isLane(value: unknown): value is Lane {
  return LANES.some((lane) => lane === value)
}

function fail(code: ReplayValidationErrorCode, message: string): never {
  throw new ReplayValidationError(code, message)
}

function copyChallenge(challenge: ChallengeConfig): ChallengeConfig {
  return Object.freeze({
    id: challenge.id,
    seed: challenge.seed,
    engineVersion: challenge.engineVersion,
    durationMs: challenge.durationMs,
  })
}

function fingerprintSchedule(schedule: readonly Attack[]): string {
  const tuples = schedule.map(
    (attack): ScheduleFingerprintTuple => [
      attack.id,
      attack.telegraphAtMs,
      attack.commitmentAtMs,
      attack.impactAtMs,
      attack.previewLane,
      attack.committedLane,
    ],
  )
  const canonicalSchedule = JSON.stringify(tuples)
  if (canonicalSchedule === undefined) {
    throw new Error('Unable to serialize generated schedule')
  }
  return `${SCHEDULE_FINGERPRINT_PREFIX}${canonicalSchedule}`
}

function parseChallenge(value: unknown): ChallengeConfig {
  if (!isRecord(value) || !hasOnlyKeys(value, ['id', 'seed', 'engineVersion', 'durationMs'])) {
    return fail('MALFORMED', 'Replay challenge configuration is malformed')
  }

  const { id, seed, engineVersion, durationMs } = value
  if (
    typeof id !== 'string' ||
    id.length === 0 ||
    typeof seed !== 'number' ||
    !Number.isSafeInteger(seed) ||
    seed < 0 ||
    seed > 0xffff_ffff ||
    typeof engineVersion !== 'number' ||
    !Number.isSafeInteger(engineVersion) ||
    typeof durationMs !== 'number' ||
    !Number.isSafeInteger(durationMs) ||
    durationMs < 0
  ) {
    return fail('MALFORMED', 'Replay challenge configuration is malformed')
  }

  if (engineVersion !== SUPPORTED_ENGINE_VERSION) {
    return fail('INCOMPATIBLE_ENGINE_VERSION', `Unsupported engine version: ${engineVersion}`)
  }

  return Object.freeze({ id, seed, engineVersion, durationMs })
}

function parseMetadata(value: unknown): ReplayMetadata {
  if (!isRecord(value) || !hasOnlyKeys(value, ['runId'])) {
    return fail('MALFORMED', 'Replay metadata is malformed')
  }
  if (typeof value.runId !== 'string' || value.runId.length === 0) {
    return fail('MALFORMED', 'Replay metadata run ID must be a non-empty string')
  }
  return Object.freeze({ runId: value.runId })
}

function validateInputEvent(value: unknown, durationMs: number): ReplayInputEvent {
  if (!isRecord(value) || !hasOnlyKeys(value, ['lane', 'atMs'])) {
    return fail('INVALID_EVENT', 'Replay input event must contain only a lane and timestamp')
  }
  if (
    !isLane(value.lane) ||
    typeof value.atMs !== 'number' ||
    !Number.isSafeInteger(value.atMs) ||
    value.atMs < 0 ||
    value.atMs > durationMs
  ) {
    return fail('INVALID_EVENT', 'Replay input event has an invalid lane or timestamp')
  }
  return Object.freeze({ lane: value.lane, atMs: value.atMs })
}

function validateAndReconstruct(
  value: unknown,
  expectedChallenge: ChallengeConfig,
): ReplayReconstruction {
  if (!isRecord(value)) {
    return fail('MALFORMED', 'Replay must be an object')
  }
  if (
    typeof value.schemaVersion !== 'number' ||
    !Number.isSafeInteger(value.schemaVersion)
  ) {
    return fail('MALFORMED', 'Replay schema version must be an integer')
  }
  if (value.schemaVersion !== REPLAY_SCHEMA_VERSION) {
    return fail(
      'UNSUPPORTED_SCHEMA_VERSION',
      `Unsupported replay schema version: ${value.schemaVersion}`,
    )
  }
  if (
    !hasOnlyKeys(value, [
      'schemaVersion',
      'challenge',
      'scheduleFingerprint',
      'inputs',
      'metadata',
    ]) ||
    !Array.isArray(value.inputs) ||
    typeof value.scheduleFingerprint !== 'string' ||
    (value.metadata !== undefined && !isRecord(value.metadata))
  ) {
    return fail('MALFORMED', 'Replay structure is malformed')
  }

  const challenge = parseChallenge(value.challenge)
  if (expectedChallenge.engineVersion !== SUPPORTED_ENGINE_VERSION) {
    return fail(
      'INCOMPATIBLE_ENGINE_VERSION',
      `Unsupported expected engine version: ${expectedChallenge.engineVersion}`,
    )
  }
  if (
    challenge.id !== expectedChallenge.id ||
    challenge.seed !== expectedChallenge.seed ||
    challenge.engineVersion !== expectedChallenge.engineVersion ||
    challenge.durationMs !== expectedChallenge.durationMs
  ) {
    return fail('CHALLENGE_MISMATCH', 'Replay challenge does not match the expected challenge')
  }

  const schedule = generateSchedule(expectedChallenge)
  if (value.scheduleFingerprint !== fingerprintSchedule(schedule)) {
    return fail('SCHEDULE_MISMATCH', 'Replay schedule fingerprint does not match the challenge')
  }
  if (value.inputs.length > schedule.length) {
    return fail('UNACCEPTED_EVENT', 'Replay contains more inputs than scheduled attacks')
  }

  const inputs = Object.freeze(
    Array.from(value.inputs, (event) => validateInputEvent(event, expectedChallenge.durationMs)),
  )
  const metadata = value.metadata === undefined ? undefined : parseMetadata(value.metadata)
  const replay: ReplayData = Object.freeze({
    schemaVersion: REPLAY_SCHEMA_VERSION,
    challenge: copyChallenge(challenge),
    scheduleFingerprint: value.scheduleFingerprint,
    inputs,
    ...(metadata === undefined ? {} : { metadata }),
  })
  const engine = createGameEngine(expectedChallenge, schedule)

  for (const event of inputs) {
    try {
      if (engine.submitInput(event.lane, event.atMs).status !== 'ACCEPTED') {
        return fail('UNACCEPTED_EVENT', 'Replay contains an input the engine would ignore')
      }
    } catch (error) {
      if (error instanceof ReplayValidationError) throw error
      if (error instanceof RangeError) {
        return fail('UNACCEPTED_EVENT', 'Replay input order is invalid for the expected challenge')
      }
      throw error
    }
  }

  return Object.freeze({ replay, summary: engine.finishRun() })
}

export function createReplayRecorder(
  challengeConfig: ChallengeConfig,
  metadata?: ReplayMetadata,
): ReplayRecorder {
  const challenge = copyChallenge(challengeConfig)
  const schedule = generateSchedule(challenge)
  const scheduleFingerprint = fingerprintSchedule(schedule)
  const engine = createGameEngine(challenge, schedule)
  const inputs: ReplayInputEvent[] = []
  const copiedMetadata = metadata === undefined ? undefined : parseMetadata(metadata)
  let completedReplay: ReplayData | undefined

  return Object.freeze({
    advanceTo(elapsedMs: number): void {
      engine.advanceTo(elapsedMs)
    },

    submitInput(lane: Lane, elapsedMs: number) {
      const submission = engine.submitInput(lane, elapsedMs)
      if (submission.status === 'ACCEPTED') {
        inputs.push(Object.freeze({ lane, atMs: elapsedMs }))
      }
      return submission
    },

    getSnapshot() {
      return engine.getSnapshot()
    },

    finishRun() {
      const summary = engine.finishRun()
      completedReplay = Object.freeze({
        schemaVersion: REPLAY_SCHEMA_VERSION,
        challenge,
        scheduleFingerprint,
        inputs: Object.freeze([...inputs]),
        ...(copiedMetadata === undefined ? {} : { metadata: copiedMetadata }),
      })
      return summary
    },

    getReplay() {
      if (completedReplay === undefined) {
        throw new Error('Replay is available only after the run is finalized')
      }
      return completedReplay
    },
  })
}

export function validateReplay(value: unknown, expectedChallenge: ChallengeConfig): ReplayData {
  return validateAndReconstruct(value, expectedChallenge).replay
}

export function reconstructReplay(value: unknown, expectedChallenge: ChallengeConfig): RunSummary {
  return validateAndReconstruct(value, expectedChallenge).summary
}
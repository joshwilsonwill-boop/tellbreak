import { createSeatState, SeatError, submitChallenge, validateSeatState } from '../core/champion'
import { ReplayValidationError } from '../core/replay'
import type { ChallengeSubmission, SeatState, SeatTransition } from '../core/champion'
import type { ChallengeConfig } from '../core/types'

export type StoragePort = Readonly<{
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}>

type StorageErrorCode =
  | 'UNAVAILABLE'
  | 'READ_FAILED'
  | 'WRITE_FAILED'
  | 'TOO_LARGE'
  | 'MALFORMED_JSON'
  | 'INVALID_STATE'
  | 'UNSUPPORTED_SCHEMA_VERSION'
  | 'INCOMPATIBLE'
  | 'INVALID_SUBMISSION'
  | 'STALE_REVISION'
  | 'DUPLICATE_RUN'

type StorageFailure = Readonly<{ status: 'ERROR'; code: StorageErrorCode }>
type LoadResult = Readonly<{ status: 'MISSING' }> | Readonly<{ status: 'LOADED'; state: SeatState }> | StorageFailure
type CommitResult = Readonly<{ status: 'SAVED'; transition: SeatTransition }> | StorageFailure

export const MAX_SEAT_RECORD_LENGTH = 65536
export const SEAT_STORAGE_KEY = 'tellbreak-seat-v1'

function error(code: StorageErrorCode): StorageFailure {
  return Object.freeze({ status: 'ERROR', code })
}

function classify(cause: unknown, fromSubmission: boolean): StorageFailure {
  if (cause instanceof SeatError) {
    switch (cause.code) {
      case 'INCOMPATIBLE_CHALLENGE': return error('INCOMPATIBLE')
      case 'UNSUPPORTED_SCHEMA_VERSION': return error('UNSUPPORTED_SCHEMA_VERSION')
      case 'STALE_REVISION': return error('STALE_REVISION')
      case 'DUPLICATE_RUN': return error('DUPLICATE_RUN')
      case 'INVALID_SUBMISSION': return error('INVALID_SUBMISSION')
      case 'INVALID_STATE': return error('INVALID_STATE')
    }
  }
  if (cause instanceof ReplayValidationError) {
    if (fromSubmission) return error('INVALID_SUBMISSION')
    if (cause.code === 'UNSUPPORTED_SCHEMA_VERSION' || cause.code === 'INCOMPATIBLE_ENGINE_VERSION' ||
      cause.code === 'CHALLENGE_MISMATCH' || cause.code === 'SCHEDULE_MISMATCH') return error('INCOMPATIBLE')
    return error('INVALID_STATE')
  }
  throw cause
}

export function createSeatRepository(storage: StoragePort | undefined, challengeConfig: ChallengeConfig) {
  const challenge = Object.freeze({ ...challengeConfig })

  function load(): LoadResult {
    if (storage === undefined) return error('UNAVAILABLE')
    let raw: string | null
    try {
      raw = storage.getItem(SEAT_STORAGE_KEY)
    } catch {
      return error('READ_FAILED')
    }
    if (raw === null) return Object.freeze({ status: 'MISSING' })
    if (raw.length > MAX_SEAT_RECORD_LENGTH) return error('TOO_LARGE')
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return error('MALFORMED_JSON')
    }
    try {
      return Object.freeze({ status: 'LOADED', state: validateSeatState(parsed, challenge) })
    } catch (cause) {
      return classify(cause, false)
    }
  }

  function commit(submission: ChallengeSubmission): CommitResult {
    const current = load()
    if (current.status === 'ERROR') return current
    const state = current.status === 'MISSING' ? createSeatState(challenge) : current.state
    let transition: SeatTransition
    try {
      transition = submitChallenge(state, challenge, submission)
    } catch (cause) {
      return classify(cause, true)
    }
    const raw = JSON.stringify(transition.state)
    if (raw.length > MAX_SEAT_RECORD_LENGTH) return error('TOO_LARGE')
    if (storage === undefined) return error('UNAVAILABLE')
    try {
      storage.setItem(SEAT_STORAGE_KEY, raw)
    } catch {
      return error('WRITE_FAILED')
    }
    return Object.freeze({ status: 'SAVED', transition })
  }

  return Object.freeze({ load, commit })
}
import { ReplayValidationError, reconstructReplay, validateReplay } from './replay'
import { generateSchedule } from './schedule'
import type { ChallengeConfig, ReplayData, RunSummary } from './types'

export type Champion = Readonly<{
  runId: string
  initials: string
  replay: ReplayData
  defences: number
  challengersFaced: number
  reignStartedAtMs: number
  lastDefenceAtMs: number | null
}>

export type QuarantinedChampion = Readonly<Omit<Champion, 'replay'> & {
  replay: unknown
  replayStatus: 'QUARANTINED'
}>

type ChampionRecord = Champion | QuarantinedChampion

export type LeaderboardEntry = Readonly<{
  runId: string
  initials: string
  completedAtMs: number
  score: number
  perfects: number
  cleans: number
  guards: number
  misses: number
  bestStreak: number
  accuracy: number
}>

export type SeatState = Readonly<{
  schemaVersion: 1
  challenge: ChallengeConfig
  revision: number
  champion: ChampionRecord | null
  leaderboard: readonly LeaderboardEntry[]
  lastRunId: string | null
}>

export type ChallengeSubmission = Readonly<{
  expectedRevision: number
  runId: string
  initials: string
  completedAtMs: number
  replay: unknown
}>

export type SeatTransition = Readonly<{
  outcome: 'SEAT_CLAIMED' | 'SEAT_TAKEN' | 'SEAT_DEFENDED' | 'RUN_COMPLETE'
  state: SeatState
  challengerSummary: RunSummary
  incumbentSummary: RunSummary | null
}>

export type SeatErrorCode =
  | 'INVALID_STATE'
  | 'UNSUPPORTED_SCHEMA_VERSION'
  | 'INCOMPATIBLE_CHALLENGE'
  | 'STALE_REVISION'
  | 'DUPLICATE_RUN'
  | 'INVALID_SUBMISSION'

export class SeatError extends Error {
  readonly code: SeatErrorCode

  constructor(code: SeatErrorCode, message: string) {
    super(message)
    this.name = 'SeatError'
    this.code = code
  }
}

function fail(code: SeatErrorCode, message: string): never {
  throw new SeatError(code, message)
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
}

function nonnegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function validRunId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128
}

function validInitials(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9]{3}$/.test(value)
}

function freezeJsonValue(value: unknown, ancestors = new Set<object>()): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value !== 'object' || value === null || ancestors.has(value)) {
    return fail('INVALID_STATE', 'Quarantined replay must be JSON-compatible')
  }
  ancestors.add(value)
  if (Array.isArray(value)) {
    const copy = Object.freeze(value.map((item) => freezeJsonValue(item, ancestors)))
    ancestors.delete(value)
    return copy
  }
  if (!record(value)) return fail('INVALID_STATE', 'Quarantined replay must be JSON-compatible')
  const copy: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    Object.defineProperty(copy, key, {
      value: freezeJsonValue(item, ancestors),
      enumerable: true,
      configurable: false,
      writable: false,
    })
  }
  ancestors.delete(value)
  return Object.freeze(copy)
}

function copyChallenge(challenge: ChallengeConfig): ChallengeConfig {
  return Object.freeze({
    id: challenge.id,
    seed: challenge.seed,
    engineVersion: challenge.engineVersion,
    durationMs: challenge.durationMs,
  })
}

function compareEntries(a: LeaderboardEntry, b: LeaderboardEntry): number {
  return b.score - a.score || a.completedAtMs - b.completedAtMs ||
    (a.runId < b.runId ? -1 : a.runId > b.runId ? 1 : 0)
}

function entryFor(runId: string, initials: string, completedAtMs: number, summary: RunSummary): LeaderboardEntry {
  return Object.freeze({
    runId,
    initials,
    completedAtMs,
    score: summary.score,
    perfects: summary.perfects,
    cleans: summary.cleans,
    guards: summary.guards,
    misses: summary.misses,
    bestStreak: summary.bestStreak,
    accuracy: summary.accuracy,
  })
}

function parseEntry(value: unknown, attackCount: number): LeaderboardEntry {
  if (!record(value) || !exactKeys(value, ['runId', 'initials', 'completedAtMs', 'score', 'perfects', 'cleans', 'guards', 'misses', 'bestStreak', 'accuracy'])) {
    return fail('INVALID_STATE', 'Malformed leaderboard entry')
  }
  const { runId, initials, completedAtMs, score, perfects, cleans, guards, misses, bestStreak, accuracy } = value
  if (!validRunId(runId) || !validInitials(initials) || !nonnegativeInteger(completedAtMs) ||
    !nonnegativeInteger(score) || !nonnegativeInteger(perfects) || !nonnegativeInteger(cleans) ||
    !nonnegativeInteger(guards) || !nonnegativeInteger(misses) || !nonnegativeInteger(bestStreak) ||
    typeof accuracy !== 'number' || !Number.isFinite(accuracy) ||
    perfects + cleans + guards + misses !== attackCount || bestStreak > perfects + cleans ||
    score < perfects * 120 + cleans * 70 + guards * 25 ||
    score > perfects * 360 + cleans * 210 + guards * 25 ||
    accuracy !== (attackCount === 0 ? 0 : (perfects + cleans + guards) / attackCount * 100)) {
    return fail('INVALID_STATE', 'Invalid leaderboard summary')
  }
  return Object.freeze({ runId, initials, completedAtMs, score, perfects, cleans, guards, misses, bestStreak, accuracy })
}

function parseChampion(value: unknown, expected: ChallengeConfig): ChampionRecord {
  if (!record(value) || !(exactKeys(value, ['runId', 'initials', 'replay', 'defences', 'challengersFaced', 'reignStartedAtMs', 'lastDefenceAtMs']) ||
    exactKeys(value, ['runId', 'initials', 'replay', 'defences', 'challengersFaced', 'reignStartedAtMs', 'lastDefenceAtMs', 'replayStatus']))) {
    return fail('INVALID_STATE', 'Malformed champion')
  }
  const { runId, initials, defences, challengersFaced, reignStartedAtMs, lastDefenceAtMs } = value
  if (!validRunId(runId) || !validInitials(initials) || !nonnegativeInteger(defences) ||
    !nonnegativeInteger(challengersFaced) || defences !== challengersFaced ||
    !nonnegativeInteger(reignStartedAtMs) ||
    !(lastDefenceAtMs === null || nonnegativeInteger(lastDefenceAtMs)) ||
    (defences === 0 ? lastDefenceAtMs !== null : lastDefenceAtMs === null)) {
    return fail('INVALID_STATE', 'Invalid champion progression')
  }
  if (Object.hasOwn(value, 'replayStatus') && value.replayStatus !== 'QUARANTINED') {
    return fail('INVALID_STATE', 'Invalid champion replay status')
  }
  try {
    return Object.freeze({ runId, initials, replay: validateReplay(value.replay, expected), defences, challengersFaced, reignStartedAtMs, lastDefenceAtMs })
  } catch (cause) {
    if (!(cause instanceof ReplayValidationError)) throw cause
    const quarantined: QuarantinedChampion = {
      runId,
      initials,
      replay: freezeJsonValue(value.replay),
      replayStatus: 'QUARANTINED',
      defences,
      challengersFaced,
      reignStartedAtMs,
      lastDefenceAtMs,
    }
    return Object.freeze(quarantined)
  }
}

export function createSeatState(challenge: ChallengeConfig): SeatState {
  generateSchedule(challenge)
  return Object.freeze({
    schemaVersion: 1,
    challenge: copyChallenge(challenge),
    revision: 0,
    champion: null,
    leaderboard: Object.freeze([]),
    lastRunId: null,
  })
}

export function validateSeatState(value: unknown, expected: ChallengeConfig): SeatState {
  if (!record(value)) return fail('INVALID_STATE', 'Seat state must be an object')
  if (!nonnegativeInteger(value.schemaVersion)) return fail('INVALID_STATE', 'Seat schema version must be an integer')
  if (value.schemaVersion !== 1) return fail('UNSUPPORTED_SCHEMA_VERSION', 'Unsupported seat schema version')
  if (!exactKeys(value, ['schemaVersion', 'challenge', 'revision', 'champion', 'leaderboard', 'lastRunId']) ||
    !record(value.challenge) || !exactKeys(value.challenge, ['id', 'seed', 'engineVersion', 'durationMs'])) {
    return fail('INVALID_STATE', 'Malformed seat state')
  }
  if (value.challenge.id !== expected.id || value.challenge.seed !== expected.seed ||
    value.challenge.engineVersion !== expected.engineVersion || value.challenge.durationMs !== expected.durationMs) {
    return fail('INCOMPATIBLE_CHALLENGE', 'Seat challenge does not match expected challenge')
  }
  const attacks = generateSchedule(expected)
  if (!nonnegativeInteger(value.revision) || !Array.isArray(value.leaderboard) || value.leaderboard.length > 10 ||
    !(value.lastRunId === null || validRunId(value.lastRunId))) {
    return fail('INVALID_STATE', 'Invalid seat state fields')
  }
  const champion = value.champion === null ? null : parseChampion(value.champion, expected)
  const leaderboard = Array.from(value.leaderboard, (entry: unknown) => parseEntry(entry, attacks.length))
  const ids = new Set(leaderboard.map((entry) => entry.runId))
  if (ids.size !== leaderboard.length || leaderboard.some((entry, index) => {
    const previous = leaderboard[index - 1]
    return previous !== undefined && compareEntries(previous, entry) > 0
  }) ||
    (value.revision === 0 ? champion !== null || leaderboard.length !== 0 || value.lastRunId !== null : champion === null || value.lastRunId === null || leaderboard.length === 0) ||
    (champion !== null && champion.defences >= value.revision) || leaderboard.length > value.revision) {
    return fail('INVALID_STATE', 'Inconsistent seat state')
  }
  if (champion !== null) {
    const stored = leaderboard.find((entry) => entry.runId === champion.runId)
    if (stored !== undefined && !('replayStatus' in champion)) {
      const actual = entryFor(champion.runId, champion.initials, champion.reignStartedAtMs, reconstructReplay(champion.replay, expected))
      if (JSON.stringify(stored) !== JSON.stringify(actual)) return fail('INVALID_STATE', 'Champion leaderboard summary does not match replay')
    }
  }
  return Object.freeze({
    schemaVersion: 1,
    challenge: copyChallenge(expected),
    revision: value.revision,
    champion,
    leaderboard: Object.freeze(leaderboard),
    lastRunId: value.lastRunId,
  })
}

export function submitChallenge(
  stateValue: unknown,
  expected: ChallengeConfig,
  submission: ChallengeSubmission,
): SeatTransition {
  const state = validateSeatState(stateValue, expected)
  if (!nonnegativeInteger(submission.expectedRevision) || submission.expectedRevision !== state.revision) {
    return fail('STALE_REVISION', 'Run was started against a different seat revision')
  }
  if (!validRunId(submission.runId) || !validInitials(submission.initials) || !nonnegativeInteger(submission.completedAtMs)) {
    return fail('INVALID_SUBMISSION', 'Invalid run metadata')
  }
  if (submission.runId === state.lastRunId || submission.runId === state.champion?.runId ||
    state.leaderboard.some((entry) => entry.runId === submission.runId)) {
    return fail('DUPLICATE_RUN', 'Run already submitted')
  }
  if (!Number.isSafeInteger(state.revision + 1)) return fail('INVALID_STATE', 'Seat revision overflow')
  const replay = validateReplay(submission.replay, expected)
  const challengerSummary = reconstructReplay(replay, expected)
  let incumbentSummary: RunSummary | null = null
  if (state.champion !== null && !('replayStatus' in state.champion)) {
    incumbentSummary = reconstructReplay(state.champion.replay, expected)
  }
  const outcome = state.champion === null
    ? 'SEAT_CLAIMED'
    : incumbentSummary === null
      ? 'RUN_COMPLETE'
      : challengerSummary.score > incumbentSummary.score ? 'SEAT_TAKEN' : 'SEAT_DEFENDED'
  let champion: ChampionRecord
  if (outcome === 'RUN_COMPLETE' && state.champion !== null) {
    champion = state.champion
  } else if (outcome === 'SEAT_DEFENDED' && state.champion !== null) {
    if (!Number.isSafeInteger(state.champion.defences + 1)) return fail('INVALID_STATE', 'Champion progression overflow')
    champion = Object.freeze({
      ...state.champion,
      defences: state.champion.defences + 1,
      challengersFaced: state.champion.challengersFaced + 1,
      lastDefenceAtMs: submission.completedAtMs,
    })
  } else {
    champion = Object.freeze({
      runId: submission.runId,
      initials: submission.initials,
      replay,
      defences: 0,
      challengersFaced: 0,
      reignStartedAtMs: submission.completedAtMs,
      lastDefenceAtMs: null,
    })
  }
  const entry = entryFor(submission.runId, submission.initials, submission.completedAtMs, challengerSummary)
  const leaderboard = Object.freeze([...state.leaderboard, entry].sort(compareEntries).slice(0, 10))
  const next: SeatState = Object.freeze({
    schemaVersion: 1,
    challenge: state.challenge,
    revision: state.revision + 1,
    champion,
    leaderboard,
    lastRunId: submission.runId,
  })
  return Object.freeze({ outcome, state: next, challengerSummary, incumbentSummary })
}
import { generateSchedule } from './schedule'
import { initializeSeed } from './prng'
import { scoreCounter } from './scoring'
import { LANES } from './types'
import type {
  Attack,
  AttackResolution,
  ChallengeConfig,
  CounterAttempt,
  CounterGrade,
  GameSnapshot,
  InputSubmission,
  Lane,
  RunCheckpoint,
  RunStatus,
  RunSummary,
} from './types'

const RESPONSE_EARLY_MS = 420
const RESPONSE_LATE_MS = 180
const TELEGRAPH_LEAD_MS = 900
const CHECKPOINT_AT_MS = 30000
const ENGINE_VERSION = 1

type EngineCounters = {
  score: number
  streak: number
  bestStreak: number
  perfects: number
  cleans: number
  guards: number
  misses: number
}

export type GameEngine = Readonly<{
  advanceTo: (elapsedMs: number) => void
  submitInput: (lane: Lane, elapsedMs: number) => InputSubmission
  getSnapshot: () => GameSnapshot
  finishRun: () => RunSummary
}>

function validateElapsedTime(elapsedMs: number, durationMs: number): void {
  if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0 || elapsedMs > durationMs) {
    throw new RangeError(`Elapsed time must be an integer from 0 to ${durationMs}`)
  }
}

function copyAndValidateSchedule(
  attacks: readonly Attack[],
  durationMs: number,
): readonly Attack[] {
  const copied = attacks.map((attack) => {
    if (
      !Number.isSafeInteger(attack.id) ||
      attack.id < 0 ||
      !Number.isSafeInteger(attack.telegraphAtMs) ||
      !Number.isSafeInteger(attack.commitmentAtMs) ||
      !Number.isSafeInteger(attack.impactAtMs) ||
      attack.telegraphAtMs < 0 ||
      attack.telegraphAtMs !== attack.impactAtMs - TELEGRAPH_LEAD_MS ||
      attack.commitmentAtMs !== attack.impactAtMs - RESPONSE_EARLY_MS ||
      attack.impactAtMs + RESPONSE_LATE_MS > durationMs ||
      !LANES.includes(attack.previewLane) ||
      !LANES.includes(attack.committedLane)
    ) {
      throw new RangeError(`Invalid attack in schedule: ${attack.id}`)
    }
    return Object.freeze({ ...attack })
  })

  const ids = new Set<number>()
  for (let index = 0; index < copied.length; index += 1) {
    const attack = copied[index]
    if (attack === undefined || ids.has(attack.id)) {
      throw new RangeError('Schedule attack IDs must be unique')
    }
    ids.add(attack.id)

    const previous = copied[index - 1]
    if (
      previous !== undefined &&
      (attack.impactAtMs <= previous.impactAtMs ||
        attack.commitmentAtMs <= previous.impactAtMs + RESPONSE_LATE_MS)
    ) {
      throw new RangeError('Schedule attacks must be chronological with non-overlapping windows')
    }
  }

  return Object.freeze(copied)
}

function freezeCheckpoint(counters: EngineCounters): RunCheckpoint {
  return Object.freeze({ elapsedMs: CHECKPOINT_AT_MS, score: counters.score, streak: counters.streak })
}

export function createGameEngine(
  challenge: ChallengeConfig,
  suppliedSchedule?: readonly Attack[],
): GameEngine {
  const durationMs = challenge.durationMs
  if (challenge.engineVersion !== ENGINE_VERSION) {
    throw new RangeError(`Unsupported engine version: ${challenge.engineVersion}`)
  }
  if (challenge.id.length === 0) {
    throw new RangeError('Challenge ID must not be empty')
  }
  initializeSeed(challenge.seed)
  if (!Number.isSafeInteger(durationMs) || durationMs < 0) {
    throw new RangeError('Challenge duration must be a non-negative safe integer')
  }
  const attacks = copyAndValidateSchedule(
    suppliedSchedule ?? generateSchedule(challenge),
    durationMs,
  )
  const resolvedIds = new Set<number>()
  const resolvedAttacks: AttackResolution[] = []
  const acceptedAttempts: CounterAttempt[] = []
  const counters: EngineCounters = {
    score: 0,
    streak: 0,
    bestStreak: 0,
    perfects: 0,
    cleans: 0,
    guards: 0,
    misses: 0,
  }
  let elapsedMs = 0
  let status: RunStatus = 'ACTIVE'
  let checkpoint: RunCheckpoint | undefined

  function ensureActive(): void {
    if (status !== 'ACTIVE') {
      throw new Error('Run has already been finalized')
    }
  }

  function updateCounters(grade: CounterGrade, points: number, streakAfter: number): void {
    counters.score += points
    counters.streak = streakAfter
    switch (grade) {
      case 'PERFECT':
        counters.perfects += 1
        counters.bestStreak = Math.max(counters.bestStreak, streakAfter)
        break
      case 'CLEAN':
        counters.cleans += 1
        counters.bestStreak = Math.max(counters.bestStreak, streakAfter)
        break
      case 'GUARD':
        counters.guards += 1
        break
      case 'MISS':
        counters.misses += 1
        break
    }
  }

  function resolve(
    attack: Attack,
    attempt: CounterAttempt | null,
    resolvedAtMs: number,
  ): AttackResolution {
    const scored = attempt
      ? scoreCounter(attack, attempt.lane, attempt.atMs, counters.streak)
      : Object.freeze({
          grade: 'MISS' as const,
          timingErrorMs: null,
          basePoints: 0,
          points: 0,
          streakAfter: 0,
        })
    updateCounters(scored.grade, scored.points, scored.streakAfter)
    const resolution = Object.freeze({
      attackId: attack.id,
      grade: scored.grade,
      timingErrorMs: scored.timingErrorMs,
      basePoints: scored.basePoints,
      points: scored.points,
      streakAfter: scored.streakAfter,
      resolvedAtMs,
      attempt,
    })
    resolvedIds.add(attack.id)
    resolvedAttacks.push(resolution)
    return resolution
  }

  function captureCheckpoint(): void {
    if (checkpoint === undefined) {
      checkpoint = freezeCheckpoint(counters)
    }
  }

  function processTo(targetMs: number): void {
    for (const attack of attacks) {
      if (resolvedIds.has(attack.id)) continue
      const closesAtMs = attack.impactAtMs + RESPONSE_LATE_MS
      const expiresAtMs = closesAtMs + 1
      if (expiresAtMs > targetMs) continue

      if (checkpoint === undefined && expiresAtMs > CHECKPOINT_AT_MS) {
        captureCheckpoint()
      }
      resolve(attack, null, expiresAtMs)
    }

    elapsedMs = targetMs
    if (elapsedMs >= CHECKPOINT_AT_MS) {
      captureCheckpoint()
    }
  }

  function actionableAttackAt(atMs: number): Attack | undefined {
    return attacks.find(
      (attack) =>
        !resolvedIds.has(attack.id) &&
        attack.commitmentAtMs <= atMs &&
        atMs <= attack.impactAtMs + RESPONSE_LATE_MS,
    )
  }

  function snapshot(): GameSnapshot {
    return Object.freeze({
      elapsedMs,
      status,
      score: counters.score,
      streak: counters.streak,
      bestStreak: counters.bestStreak,
      perfects: counters.perfects,
      cleans: counters.cleans,
      guards: counters.guards,
      misses: counters.misses,
      resolvedAttacks: Object.freeze([...resolvedAttacks]),
      acceptedAttempts: Object.freeze([...acceptedAttempts]),
      currentActionableAttack: status === 'ACTIVE' ? actionableAttackAt(elapsedMs) : undefined,
      checkpoint,
    })
  }

  function buildSummary(): RunSummary {
    const validCounters = counters.perfects + counters.cleans + counters.guards
    return Object.freeze({
      elapsedMs,
      score: counters.score,
      streak: counters.streak,
      bestStreak: counters.bestStreak,
      perfects: counters.perfects,
      cleans: counters.cleans,
      guards: counters.guards,
      misses: counters.misses,
      totalScheduledAttacks: attacks.length,
      accuracy: attacks.length === 0 ? 0 : (validCounters / attacks.length) * 100,
      acceptedAttempts: Object.freeze([...acceptedAttempts]),
      resolvedAttacks: Object.freeze([...resolvedAttacks]),
      checkpoint,
    })
  }

  return Object.freeze({
    advanceTo(targetMs: number): void {
      ensureActive()
      validateElapsedTime(targetMs, durationMs)
      if (targetMs < elapsedMs) {
        throw new RangeError('Engine time cannot move backwards')
      }
      processTo(targetMs)
    },

    submitInput(lane: Lane, atMs: number): InputSubmission {
      ensureActive()
      if (!LANES.includes(lane)) {
        throw new RangeError(`Unknown lane: ${lane}`)
      }
      validateElapsedTime(atMs, durationMs)
      if (atMs < elapsedMs) {
        throw new RangeError('Input timestamp cannot precede engine time')
      }
      processTo(atMs)
      const attack = actionableAttackAt(atMs)
      if (attack === undefined) {
        return Object.freeze({ status: 'IGNORED', reason: 'NO_ACTIONABLE_ATTACK' })
      }

      const attempt: CounterAttempt = Object.freeze({ attackId: attack.id, lane, atMs })
      acceptedAttempts.push(attempt)
      const resolution = resolve(attack, attempt, atMs)
      if (atMs === CHECKPOINT_AT_MS) {
        checkpoint = freezeCheckpoint(counters)
      }
      return Object.freeze({ status: 'ACCEPTED', attempt, resolution })
    },

    getSnapshot(): GameSnapshot {
      return snapshot()
    },

    finishRun(): RunSummary {
      ensureActive()
      processTo(durationMs)
      for (const attack of attacks) {
        if (!resolvedIds.has(attack.id)) {
          resolve(attack, null, durationMs)
        }
      }
      status = 'FINISHED'
      return buildSummary()
    },
  })
}
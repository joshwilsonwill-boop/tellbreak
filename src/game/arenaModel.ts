import type { Attack, AttackResolution, GameSnapshot, Lane } from '../core/types'

export type ArenaAttackVisual = Readonly<{
  attackId: number
  lane: Lane
  progress: number
  committed: boolean
  feintFlip: boolean
}>

export type ArenaEffectVisual = Readonly<{
  attackId: number
  lane: Lane
  grade: AttackResolution['grade']
  ageMs: number
  originProgress: number
}>

export type ArenaTellVisual = Readonly<{
  phase: 'IDLE' | 'WINDUP' | 'COMMITTED'
  lane: Lane | null
  windupProgress: number
  msSinceCommit: number
  feint: boolean
}>

export type ArenaStreakPulse = Readonly<{
  multiplier: 1.5 | 2 | 3
  ageMs: number
}>

export type ArenaVisualState = Readonly<{
  attacks: readonly ArenaAttackVisual[]
  effects: readonly ArenaEffectVisual[]
  tell: ArenaTellVisual
  streakPulse: ArenaStreakPulse | null
  pressureActive: boolean
  pressureProgress: number
}>

const RESPONSE_LATE_WINDOW_MS = 180
const PRESSURE_PHASE_START_MS = 50_000
const PRESSURE_PHASE_DURATION_MS = 10_000
const EFFECT_DURATION_MS = 700

function clampProgress(progress: number): number {
  return Math.max(0, Math.min(1, progress))
}

function streakMultiplier(streak: number): ArenaStreakPulse['multiplier'] | undefined {
  switch (streak) {
    case 3: return 1.5
    case 6: return 2
    case 10: return 3
    default: return undefined
  }
}

export function getArenaVisualState(
  schedule: readonly Attack[],
  snapshot: GameSnapshot,
): ArenaVisualState {
  const resolvedIds = new Set(snapshot.resolvedAttacks.map((resolution) => resolution.attackId))
  const attacks = schedule
    .filter((attack) =>
      attack.telegraphAtMs <= snapshot.elapsedMs &&
      snapshot.elapsedMs <= attack.impactAtMs + RESPONSE_LATE_WINDOW_MS &&
      !resolvedIds.has(attack.id),
    )
    .map((attack): ArenaAttackVisual => {
      const committed = snapshot.elapsedMs >= attack.commitmentAtMs
      return Object.freeze({
        attackId: attack.id,
        lane: committed ? attack.committedLane : attack.previewLane,
        progress: Math.max(0, Math.min(1, (snapshot.elapsedMs - attack.telegraphAtMs) / (attack.impactAtMs - attack.telegraphAtMs))),
        committed,
        feintFlip: committed && attack.previewLane !== attack.committedLane,
      })
    })

  const attackById = new Map(schedule.map((attack) => [attack.id, attack]))
  const effects = snapshot.resolvedAttacks
    .flatMap((resolution): readonly ArenaEffectVisual[] => {
      const ageMs = snapshot.elapsedMs - resolution.resolvedAtMs
      if (ageMs < 0 || ageMs > EFFECT_DURATION_MS) return []
      const attack = attackById.get(resolution.attackId)
      const lane = resolution.attempt?.lane ?? attack?.committedLane
      if (lane === undefined) return []
      return [Object.freeze({
        attackId: resolution.attackId,
        lane,
        grade: resolution.grade,
        ageMs,
        originProgress: attack === undefined
          ? 0
          : clampProgress(
            (resolution.resolvedAtMs - attack.telegraphAtMs) /
              (attack.impactAtMs - attack.telegraphAtMs),
          ),
      })]
    })

  const activeAttack = attacks[0]
  const scheduledAttack = activeAttack === undefined
    ? undefined
    : schedule.find((attack) => attack.id === activeAttack.attackId)
  const committed = activeAttack?.committed ?? false
  const tell: ArenaTellVisual = Object.freeze({
    phase: activeAttack === undefined ? 'IDLE' : committed ? 'COMMITTED' : 'WINDUP',
    lane: activeAttack?.lane ?? null,
    windupProgress: scheduledAttack === undefined || committed
      ? activeAttack === undefined ? 0 : 1
      : clampProgress(
        (snapshot.elapsedMs - scheduledAttack.telegraphAtMs) /
          (scheduledAttack.commitmentAtMs - scheduledAttack.telegraphAtMs),
      ),
    msSinceCommit: committed && scheduledAttack !== undefined
      ? Math.max(0, snapshot.elapsedMs - scheduledAttack.commitmentAtMs)
      : 0,
    feint: activeAttack?.feintFlip ?? false,
  })

  let streakPulse: ArenaStreakPulse | null = null
  for (let index = snapshot.resolvedAttacks.length - 1; index >= 0; index -= 1) {
    const resolution = snapshot.resolvedAttacks[index]
    if (resolution === undefined) continue
    const multiplier = streakMultiplier(resolution.streakAfter)
    if (multiplier === undefined) continue
    const ageMs = snapshot.elapsedMs - resolution.resolvedAtMs
    if (ageMs >= 0 && ageMs <= EFFECT_DURATION_MS) {
      streakPulse = Object.freeze({ multiplier, ageMs })
    }
    break
  }

  return Object.freeze({
    attacks: Object.freeze(attacks),
    effects: Object.freeze(effects),
    tell,
    streakPulse,
    pressureActive: snapshot.elapsedMs >= PRESSURE_PHASE_START_MS,
    pressureProgress: clampProgress(
      (snapshot.elapsedMs - PRESSURE_PHASE_START_MS) / PRESSURE_PHASE_DURATION_MS,
    ),
  })
}
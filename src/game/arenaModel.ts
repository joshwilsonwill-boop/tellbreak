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
}>

export type ArenaVisualState = Readonly<{
  attacks: readonly ArenaAttackVisual[]
  effects: readonly ArenaEffectVisual[]
  pressureActive: boolean
}>

const RESPONSE_LATE_WINDOW_MS = 180
const PRESSURE_PHASE_START_MS = 50_000
const EFFECT_DURATION_MS = 700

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
      })]
    })

  return Object.freeze({
    attacks: Object.freeze(attacks),
    effects: Object.freeze(effects),
    pressureActive: snapshot.elapsedMs >= PRESSURE_PHASE_START_MS,
  })
}
import type { Attack, AttackResolution, GameSnapshot, Lane } from '../core/types'

export type AudioCue =
  | Readonly<{ type: 'TELEGRAPH'; attackId: number; lane: Lane; atMs: number }>
  | Readonly<{ type: 'COMMIT'; attackId: number; lane: Lane; feint: boolean; atMs: number }>
  | Readonly<{ type: 'COUNTER'; attackId: number; lane: Lane; grade: AttackResolution['grade']; atMs: number }>
  | Readonly<{ type: 'STREAK_MILESTONE'; attackId: number; multiplier: 1.5 | 2 | 3; atMs: number }>
  | Readonly<{ type: 'PRESSURE_START'; atMs: number }>

type TimedCue = Readonly<{ cue: AudioCue; order: number }>

const PRESSURE_PHASE_START_MS = 50_000

function streakMultiplier(streak: number): 1.5 | 2 | 3 | undefined {
  switch (streak) {
    case 3: return 1.5
    case 6: return 2
    case 10: return 3
    default: return undefined
  }
}

function cueOrder(cue: AudioCue): number {
  switch (cue.type) {
    case 'TELEGRAPH': return 0
    case 'COMMIT': return 1
    case 'COUNTER': return 2
    case 'STREAK_MILESTONE': return 3
    case 'PRESSURE_START': return 4
  }
}

export function deriveAudioCues(
  schedule: readonly Attack[],
  previous: GameSnapshot,
  next: GameSnapshot,
): readonly AudioCue[] {
  if (next.elapsedMs < previous.elapsedMs) return Object.freeze([])

  const timedCues: TimedCue[] = []
  const previousResolvedIds = new Set(previous.resolvedAttacks.map((resolution) => resolution.attackId))
  const attacksById = new Map(schedule.map((attack) => [attack.id, attack]))

  for (const attack of schedule) {
    if (previous.elapsedMs < attack.telegraphAtMs && next.elapsedMs >= attack.telegraphAtMs) {
      timedCues.push({
        cue: Object.freeze({
          type: 'TELEGRAPH',
          attackId: attack.id,
          lane: attack.previewLane,
          atMs: attack.telegraphAtMs,
        }),
        order: 0,
      })
    }
    if (previous.elapsedMs < attack.commitmentAtMs && next.elapsedMs >= attack.commitmentAtMs) {
      const cue: AudioCue = Object.freeze({
        type: 'COMMIT',
        attackId: attack.id,
        lane: attack.committedLane,
        feint: attack.previewLane !== attack.committedLane,
        atMs: attack.commitmentAtMs,
      })
      timedCues.push({ cue, order: cueOrder(cue) })
    }
  }

  for (const resolution of next.resolvedAttacks) {
    if (previousResolvedIds.has(resolution.attackId)) continue
    const attack = attacksById.get(resolution.attackId)
    const lane = resolution.attempt?.lane ?? attack?.committedLane
    if (lane === undefined) continue

    const counterCue: AudioCue = Object.freeze({
      type: 'COUNTER',
      attackId: resolution.attackId,
      lane,
      grade: resolution.grade,
      atMs: resolution.resolvedAtMs,
    })
    timedCues.push({ cue: counterCue, order: cueOrder(counterCue) })

    const multiplier = streakMultiplier(resolution.streakAfter)
    if (multiplier !== undefined) {
      const streakCue: AudioCue = Object.freeze({
        type: 'STREAK_MILESTONE',
        attackId: resolution.attackId,
        multiplier,
        atMs: resolution.resolvedAtMs,
      })
      timedCues.push({ cue: streakCue, order: cueOrder(streakCue) })
    }
  }

  if (previous.elapsedMs < PRESSURE_PHASE_START_MS && next.elapsedMs >= PRESSURE_PHASE_START_MS) {
    const cue: AudioCue = Object.freeze({ type: 'PRESSURE_START', atMs: PRESSURE_PHASE_START_MS })
    timedCues.push({ cue, order: cueOrder(cue) })
  }

  timedCues.sort((left, right) => left.cue.atMs - right.cue.atMs || left.order - right.order)
  return Object.freeze(timedCues.map(({ cue }) => cue))
}
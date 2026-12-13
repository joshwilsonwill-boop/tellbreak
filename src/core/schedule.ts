import { getAttackInterval } from './difficulty'
import { deriveSeed, initializeSeed, nextUint32 } from './prng'
import { LANES } from './types'
import type { Attack, ChallengeConfig, Lane } from './types'

const ENGINE_VERSION = 1
const FIRST_IMPACT_AT_MS = 1800
const TELEGRAPH_LEAD_MS = 900
const COMMITMENT_LEAD_MS = 420
const LATE_RESPONSE_WINDOW_MS = 180
const FEINT_PHASE_START_MS = 50000

type AttackDraft = {
  id: number
  telegraphAtMs: number
  commitmentAtMs: number
  impactAtMs: number
  previewLane: Lane
  committedLane: Lane
}

function validateChallenge(challenge: ChallengeConfig): void {
  if (challenge.engineVersion !== ENGINE_VERSION) {
    throw new RangeError(`Unsupported engine version: ${challenge.engineVersion}`)
  }

  if (challenge.id.length === 0) {
    throw new RangeError('Challenge ID must not be empty')
  }

  initializeSeed(challenge.seed)

  if (!Number.isInteger(challenge.durationMs) || challenge.durationMs < 0) {
    throw new RangeError('Challenge duration must be a non-negative integer')
  }
}

function chooseCommittedLane(
  state: number,
  previousLane: Lane | undefined,
  previousPreviousLane: Lane | undefined,
): Readonly<{ lane: Lane; nextState: number }> {
  const repeatsPreviousPair =
    previousLane !== undefined &&
    previousPreviousLane !== undefined &&
    previousLane === previousPreviousLane
  const allowedLanes = repeatsPreviousPair
    ? LANES.filter((lane) => lane !== previousLane)
    : LANES
  const step = nextUint32(state)
  const lane = allowedLanes[step.value % allowedLanes.length]

  if (lane === undefined) {
    throw new RangeError('Unable to select a committed lane')
  }

  return { lane, nextState: step.nextState }
}

function chooseFeintIndexes(attacks: readonly AttackDraft[], seed: number): Set<number> {
  const finalPhaseIndexes = attacks
    .map((attack, index) => (attack.impactAtMs >= FEINT_PHASE_START_MS ? index : undefined))
    .filter((index) => index !== undefined)
  const requiredFeintCount = Math.round(finalPhaseIndexes.length * 0.25)
  const remainingIndexes = [...finalPhaseIndexes]
  const selectedIndexes = new Set<number>()
  let state = initializeSeed(seed)

  for (let count = 0; count < requiredFeintCount; count += 1) {
    const step = nextUint32(state)
    state = step.nextState
    const selectedPosition = step.value % remainingIndexes.length
    const selectedIndex = remainingIndexes[selectedPosition]

    if (selectedIndex === undefined) {
      throw new RangeError('Unable to select a feint attack')
    }

    selectedIndexes.add(selectedIndex)
    remainingIndexes.splice(selectedPosition, 1)
  }

  return selectedIndexes
}

function applyFeintPreviews(attacks: AttackDraft[], challengeSeed: number): void {
  const selectedFeintIndexes = chooseFeintIndexes(
    attacks,
    deriveSeed(challengeSeed, 'feint-selection'),
  )
  let state = initializeSeed(deriveSeed(challengeSeed, 'feint-preview-lanes'))

  for (const index of selectedFeintIndexes) {
    const attack = attacks[index]
    if (attack === undefined) {
      throw new RangeError('Selected feint attack does not exist')
    }

    const alternativeLanes = LANES.filter((lane) => lane !== attack.committedLane)
    const step = nextUint32(state)
    state = step.nextState
    const previewLane = alternativeLanes[step.value % alternativeLanes.length]

    if (previewLane === undefined) {
      throw new RangeError('Unable to select a feint preview lane')
    }

    attack.previewLane = previewLane
  }
}

export function generateSchedule(challenge: ChallengeConfig): readonly Attack[] {
  validateChallenge(challenge)

  const attacks: AttackDraft[] = []
  let laneState = initializeSeed(deriveSeed(challenge.seed, 'committed-lanes'))
  let impactAtMs = FIRST_IMPACT_AT_MS

  while (impactAtMs + LATE_RESPONSE_WINDOW_MS <= challenge.durationMs) {
    const previousAttack = attacks[attacks.length - 1]
    const previousPreviousAttack = attacks[attacks.length - 2]
    const commitmentAtMs = impactAtMs - COMMITMENT_LEAD_MS

    if (
      previousAttack !== undefined &&
      commitmentAtMs <= previousAttack.impactAtMs + LATE_RESPONSE_WINDOW_MS
    ) {
      throw new RangeError('Generated attack response windows overlap')
    }

    const laneChoice = chooseCommittedLane(
      laneState,
      previousAttack?.committedLane,
      previousPreviousAttack?.committedLane,
    )
    laneState = laneChoice.nextState
    attacks.push({
      id: attacks.length,
      telegraphAtMs: impactAtMs - TELEGRAPH_LEAD_MS,
      commitmentAtMs,
      impactAtMs,
      previewLane: laneChoice.lane,
      committedLane: laneChoice.lane,
    })

    impactAtMs += getAttackInterval(impactAtMs)
  }

  applyFeintPreviews(attacks, challenge.seed)

  return Object.freeze(
    attacks.map((attack): Attack =>
      Object.freeze({
        ...attack,
      }),
    ),
  )
}
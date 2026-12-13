import { describe, expect, it } from 'vitest'
import { PRODUCTION_CHALLENGE } from '../core/challenge'
import { getAttackInterval } from '../core/difficulty'
import type { Attack, ChallengeConfig, Lane } from '../core/types'
import { generateSchedule } from '../core/schedule'

const LANES: readonly Lane[] = ['LEFT', 'CENTRE', 'RIGHT']

function makeChallenge(seed: number): ChallengeConfig {
  return { ...PRODUCTION_CHALLENGE, seed }
}

function expectFairSchedule(
  attacks: readonly Attack[],
  challenge: ChallengeConfig,
  seed: number,
): void {
  const context = `seed=${seed}`
  const attackIds = attacks.map(({ id }) => id)

  expect(attacks.length, context).toBeGreaterThan(0)
  expect(new Set(attackIds).size, context).toBe(attacks.length)
  expect(attackIds, context).toEqual(attacks.map((_, index) => index))

  for (let index = 0; index < attacks.length; index += 1) {
    const attack = attacks[index]
    expect(attack, `${context}, attack=${index}`).toBeDefined()
    if (attack === undefined) {
      continue
    }

    expect(Number.isInteger(attack.telegraphAtMs), `${context}, attack=${index}`).toBe(true)
    expect(Number.isInteger(attack.commitmentAtMs), `${context}, attack=${index}`).toBe(true)
    expect(Number.isInteger(attack.impactAtMs), `${context}, attack=${index}`).toBe(true)
    expect(attack.telegraphAtMs, `${context}, attack=${index}`).toBe(attack.impactAtMs - 900)
    expect(attack.commitmentAtMs, `${context}, attack=${index}`).toBe(attack.impactAtMs - 420)
    expect(attack.telegraphAtMs, `${context}, attack=${index}`).toBeLessThan(attack.commitmentAtMs)
    expect(attack.commitmentAtMs, `${context}, attack=${index}`).toBeLessThan(attack.impactAtMs)
    expect(attack.impactAtMs + 180, `${context}, attack=${index}`).toBeLessThanOrEqual(
      challenge.durationMs,
    )
    expect(LANES, `${context}, attack=${index}`).toContain(attack.previewLane)
    expect(LANES, `${context}, attack=${index}`).toContain(attack.committedLane)

    if (index === 0) {
      expect(attack.impactAtMs, context).toBe(1800)
      continue
    }

    const previousAttack = attacks[index - 1]
    expect(previousAttack, `${context}, previous attack=${index - 1}`).toBeDefined()
    if (previousAttack === undefined) {
      continue
    }

    expect(attack.impactAtMs, `${context}, attack=${index}`).toBeGreaterThan(
      previousAttack.impactAtMs,
    )
    expect(attack.impactAtMs - previousAttack.impactAtMs, `${context}, attack=${index}`).toBe(
      getAttackInterval(previousAttack.impactAtMs),
    )
    expect(attack.telegraphAtMs, `${context}, attack=${index}`).toBeGreaterThan(
      previousAttack.telegraphAtMs,
    )
    expect(attack.commitmentAtMs, `${context}, attack=${index}`).toBeGreaterThan(
      previousAttack.commitmentAtMs,
    )
    expect(attack.commitmentAtMs, `${context}, attack=${index}`).toBeGreaterThan(
      previousAttack.impactAtMs + 180,
    )

    const previousPreviousAttack = attacks[index - 2]
    if (
      previousPreviousAttack !== undefined &&
      attack.committedLane === previousAttack.committedLane
    ) {
      expect(attack.committedLane, `${context}, attack=${index}`).not.toBe(
        previousPreviousAttack.committedLane,
      )
    }
  }

  const feints = attacks.filter(({ previewLane, committedLane }) => previewLane !== committedLane)
  const finalPhaseAttacks = attacks.filter(({ impactAtMs }) => impactAtMs >= 50000)
  expect(feints, context).toEqual(
    attacks.filter(({ impactAtMs, previewLane, committedLane }) =>
      impactAtMs >= 50000 && previewLane !== committedLane,
    ),
  )
  expect(feints.length, context).toBe(Math.round(finalPhaseAttacks.length * 0.25))

  for (const attack of attacks) {
    if (attack.previewLane !== attack.committedLane) {
      expect(attack.impactAtMs, `${context}, feint=${attack.id}`).toBeGreaterThanOrEqual(50000)
    } else {
      expect(attack.previewLane, `${context}, attack=${attack.id}`).toBe(attack.committedLane)
    }
  }
}

describe('challenge schedule', () => {
  it('uses the locked production challenge and keeps its configuration immutable', () => {
    expect(PRODUCTION_CHALLENGE).toEqual({
      id: 'tellbreak-booth-2027-01',
      seed: 20270101,
      engineVersion: 1,
      durationMs: 60000,
    })
    expect(Object.isFrozen(PRODUCTION_CHALLENGE)).toBe(true)
  })

  it('uses the phase containing the previous impact to select the next interval', () => {
    expect(getAttackInterval(0)).toBe(1350)
    expect(getAttackInterval(14999)).toBe(1350)
    expect(getAttackInterval(15000)).toBe(1200)
    expect(getAttackInterval(29999)).toBe(1200)
    expect(getAttackInterval(30000)).toBe(1050)
    expect(getAttackInterval(49999)).toBe(1050)
    expect(getAttackInterval(50000)).toBe(900)
    expect(getAttackInterval(59999)).toBe(900)
  })

  it('produces identical schedules and feint positions for the same seed', () => {
    const first = generateSchedule(makeChallenge(20270101))
    const second = generateSchedule(makeChallenge(20270101))

    expect(second).toEqual(first)
    expect(
      second
        .filter(({ previewLane, committedLane }) => previewLane !== committedLane)
        .map(({ id }) => id),
    ).toEqual(
      first
        .filter(({ previewLane, committedLane }) => previewLane !== committedLane)
        .map(({ id }) => id),
    )
  })

  it('allows different seeds to produce different lane schedules', () => {
    expect(generateSchedule(makeChallenge(20270101))).not.toEqual(
      generateSchedule(makeChallenge(20270102)),
    )
  })

  it('rejects unsupported engine versions', () => {
    expect(() => generateSchedule({ ...PRODUCTION_CHALLENGE, engineVersion: 2 })).toThrow(
      RangeError,
    )
  })

  it('satisfies every schedule invariant across 1000 reproducible seeds', () => {
    for (let seed = 0; seed < 1000; seed += 1) {
      const challenge = makeChallenge(seed)
      const first = generateSchedule(challenge)
      const second = generateSchedule(challenge)

      expect(second, `seed=${seed}, repeat generation`).toEqual(first)
      expectFairSchedule(first, challenge, seed)
    }
  }, 20000)

  it('generates the production schedule with the same fairness invariants', () => {
    const attacks = generateSchedule(PRODUCTION_CHALLENGE)
    expectFairSchedule(
      attacks,
      PRODUCTION_CHALLENGE,
      PRODUCTION_CHALLENGE.seed,
    )
    expect(attacks).toHaveLength(52)
    expect(
      attacks.filter(({ previewLane, committedLane }) => previewLane !== committedLane),
    ).toHaveLength(3)
  })

  it('pins the complete production version 1 schedule', async () => {
    const attacks = generateSchedule(PRODUCTION_CHALLENGE)
    const finalPhaseAttacks = attacks.filter(({ impactAtMs }) => impactAtMs >= 50000)
    const feints = attacks.filter(({ previewLane, committedLane }) => previewLane !== committedLane)
    const canonicalSchedule = JSON.stringify(
      attacks.map(({ id, telegraphAtMs, commitmentAtMs, impactAtMs, previewLane, committedLane }) => [
        id,
        telegraphAtMs,
        commitmentAtMs,
        impactAtMs,
        previewLane,
        committedLane,
      ]),
    )
    const digest = await globalThis.crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(canonicalSchedule),
    )
    const fingerprint = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('')
    const firstAttack = attacks[0]
    const lastAttack = attacks.at(-1)

    expect(attacks).toHaveLength(52)
    expect(finalPhaseAttacks).toHaveLength(10)
    expect(Math.round(finalPhaseAttacks.length * 0.25)).toBe(3)
    expect(feints).toEqual([
      expect.objectContaining({
        id: 42,
        impactAtMs: 50850,
        previewLane: 'LEFT',
        committedLane: 'CENTRE',
      }),
      expect.objectContaining({
        id: 46,
        impactAtMs: 54450,
        previewLane: 'CENTRE',
        committedLane: 'RIGHT',
      }),
      expect.objectContaining({
        id: 47,
        impactAtMs: 55350,
        previewLane: 'RIGHT',
        committedLane: 'CENTRE',
      }),
    ])
    expect(firstAttack?.impactAtMs).toBe(1800)
    expect(lastAttack?.impactAtMs).toBe(58950)
    expect(lastAttack && lastAttack.impactAtMs + 180).toBe(59130)
    expect(fingerprint).toBe('8d916201540944de6adf18658b37aafac9c1507986f21ed6c25c797e8754b586')
  })
})
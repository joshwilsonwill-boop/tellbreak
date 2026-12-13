import { describe, expect, it } from 'vitest'
import { deriveSeed, initializeSeed, nextUint32 } from '../core/prng'

describe('seeded PRNG', () => {
  it('initializes an explicit unsigned 32-bit seed', () => {
    expect(initializeSeed(20270101)).toBe(20270101)
    expect(initializeSeed(0)).toBe(0)
  })

  it('produces the versioned SplitMix32 output sequence', () => {
    let state = initializeSeed(20270101)
    const outputs: number[] = []

    for (let index = 0; index < 5; index += 1) {
      const step = nextUint32(state)
      outputs.push(step.value)
      state = step.nextState
    }

    expect(outputs).toEqual([
      1665661971,
      2001977004,
      3872775234,
      2053340340,
      574147326,
    ])
    expect(state).toBe(407547058)
  })

  it('derives stable, distinct seeds for independent streams', () => {
    const laneSeed = deriveSeed(20270101, 'committed-lanes')
    const feintSeed = deriveSeed(20270101, 'feint-selection')

    expect(deriveSeed(20270101, 'committed-lanes')).toBe(laneSeed)
    expect(feintSeed).not.toBe(laneSeed)
    expect(nextUint32(laneSeed)).not.toEqual(nextUint32(feintSeed))
  })

  it('rejects seeds outside the unsigned 32-bit integer range', () => {
    expect(() => initializeSeed(-1)).toThrow(RangeError)
    expect(() => initializeSeed(0x1_0000_0000)).toThrow(RangeError)
    expect(() => initializeSeed(1.5)).toThrow(RangeError)
  })
})
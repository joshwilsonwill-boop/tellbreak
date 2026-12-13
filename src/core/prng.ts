export type PrngStep = Readonly<{
  value: number
  nextState: number
}>

const UINT32_MAX = 0xffff_ffff
const WEYL_INCREMENT = 0x9e37_79b9

export function initializeSeed(seed: number): number {
  if (!Number.isInteger(seed) || seed < 0 || seed > UINT32_MAX) {
    throw new RangeError('Seed must be an unsigned 32-bit integer')
  }

  return seed >>> 0
}

export function deriveSeed(seed: number, streamName: string): number {
  let hash = initializeSeed(seed) ^ 0x811c_9dc5

  for (let index = 0; index < streamName.length; index += 1) {
    const character = streamName.charCodeAt(index)
    hash = Math.imul(hash ^ character, 0x0100_0193)
  }

  return hash >>> 0
}

// SplitMix32 advances by a Weyl increment and avalanches each state into an output word.
export function nextUint32(state: number): PrngStep {
  const nextState = (initializeSeed(state) + WEYL_INCREMENT) >>> 0
  let value = nextState

  value = Math.imul(value ^ (value >>> 16), 0x21f0_aaad)
  value = Math.imul(value ^ (value >>> 15), 0x735a_2d97)
  value = (value ^ (value >>> 15)) >>> 0

  return { value, nextState }
}
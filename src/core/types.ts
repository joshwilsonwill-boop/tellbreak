export const LANES = ['LEFT', 'CENTRE', 'RIGHT'] as const

export type Lane = (typeof LANES)[number]

export type ChallengeConfig = Readonly<{
  id: string
  seed: number
  engineVersion: number
  durationMs: number
}>

export type Attack = Readonly<{
  id: number
  telegraphAtMs: number
  commitmentAtMs: number
  impactAtMs: number
  previewLane: Lane
  committedLane: Lane
}>
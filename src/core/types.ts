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

export const COUNTER_GRADES = ['PERFECT', 'CLEAN', 'GUARD', 'MISS'] as const

export type CounterGrade = (typeof COUNTER_GRADES)[number]

export type CounterAttempt = Readonly<{
  attackId: number
  lane: Lane
  atMs: number
}>

export type CounterScore = Readonly<{
  grade: CounterGrade
  timingErrorMs: number
  basePoints: number
  points: number
  streakAfter: number
}>

export type AttackResolution = Readonly<{
  attackId: number
  grade: CounterGrade
  timingErrorMs: number | null
  basePoints: number
  points: number
  streakAfter: number
  resolvedAtMs: number
  attempt: CounterAttempt | null
}>

export type RunCheckpoint = Readonly<{
  elapsedMs: number
  score: number
  streak: number
}>

export type RunStatus = 'ACTIVE' | 'FINISHED'

export type InputSubmission =
  | Readonly<{
      status: 'ACCEPTED'
      attempt: CounterAttempt
      resolution: AttackResolution
    }>
  | Readonly<{
      status: 'IGNORED'
      reason: 'NO_ACTIONABLE_ATTACK'
    }>

export type GameSnapshot = Readonly<{
  elapsedMs: number
  status: RunStatus
  score: number
  streak: number
  bestStreak: number
  perfects: number
  cleans: number
  guards: number
  misses: number
  resolvedAttacks: readonly AttackResolution[]
  acceptedAttempts: readonly CounterAttempt[]
  currentActionableAttack: Attack | undefined
  checkpoint: RunCheckpoint | undefined
}>

export type RunSummary = Readonly<{
  elapsedMs: number
  score: number
  streak: number
  bestStreak: number
  perfects: number
  cleans: number
  guards: number
  misses: number
  totalScheduledAttacks: number
  accuracy: number
  acceptedAttempts: readonly CounterAttempt[]
  resolvedAttacks: readonly AttackResolution[]
  checkpoint: RunCheckpoint | undefined
}>

export type ReplayInputEvent = Readonly<{
  lane: Lane
  atMs: number
}>

export type ReplayMetadata = Readonly<{
  runId: string
}>

export type ReplayData = Readonly<{
  schemaVersion: 1
  challenge: ChallengeConfig
  scheduleFingerprint: string
  inputs: readonly ReplayInputEvent[]
  metadata?: ReplayMetadata
}>

export type ReplayRecorder = Readonly<{
  advanceTo: (elapsedMs: number) => void
  submitInput: (lane: Lane, elapsedMs: number) => InputSubmission
  getSnapshot: () => GameSnapshot
  finishRun: () => RunSummary
  getReplay: () => ReplayData
}>
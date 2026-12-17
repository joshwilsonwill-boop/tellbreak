import { useEffect, useMemo, useRef } from 'react'
import { generateSchedule } from '../core/schedule'
import type { Attack, ChallengeConfig, GameSnapshot, Lane } from '../core/types'
import type { ReplayPlayback } from './replayPlayback'

const LANES: readonly Lane[] = ['LEFT', 'CENTRE', 'RIGHT']

type GameCanvasProps = Readonly<{
  challenge: ChallengeConfig
  snapshot: GameSnapshot
  playback?: ReplayPlayback
}>

function laneIndex(lane: Lane): number {
  return LANES.indexOf(lane)
}

function drawGame(canvas: HTMLCanvasElement, attacks: readonly Attack[], snapshot: GameSnapshot): void {
  const bounds = canvas.getBoundingClientRect()
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2)
  const width = Math.max(1, Math.round(bounds.width * pixelRatio))
  const height = Math.max(1, Math.round(bounds.height * pixelRatio))
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }

  const context = canvas.getContext('2d')
  if (context === null) return
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
  const viewWidth = bounds.width
  const viewHeight = bounds.height
  context.clearRect(0, 0, viewWidth, viewHeight)

  const background = context.createLinearGradient(0, 0, 0, viewHeight)
  background.addColorStop(0, '#111827')
  background.addColorStop(1, '#080d16')
  context.fillStyle = background
  context.fillRect(0, 0, viewWidth, viewHeight)

  const laneWidth = viewWidth / LANES.length
  const top = 36
  const bottom = viewHeight - 28
  for (let index = 0; index < LANES.length; index += 1) {
    const left = index * laneWidth
    context.fillStyle = index % 2 === 0 ? 'rgba(255,255,255,0.018)' : 'rgba(255,255,255,0.035)'
    context.fillRect(left, top, laneWidth, bottom - top)
    context.strokeStyle = 'rgba(166, 190, 216, 0.14)'
    context.lineWidth = 1
    context.beginPath()
    context.moveTo(left, top)
    context.lineTo(left, bottom)
    context.stroke()
    context.fillStyle = '#8193a9'
    context.font = '600 11px ui-monospace, monospace'
    context.textAlign = 'center'
    context.fillText(LANES[index] ?? '', left + laneWidth / 2, viewHeight - 9)
  }
  context.beginPath()
  context.moveTo(viewWidth, top)
  context.lineTo(viewWidth, bottom)
  context.stroke()

  const elapsedMs = snapshot.elapsedMs
  const resolvedIds = new Set(snapshot.resolvedAttacks.map((resolution) => resolution.attackId))
  for (const attack of attacks) {
    if (
      attack.telegraphAtMs > elapsedMs ||
      attack.impactAtMs + 180 < elapsedMs ||
      resolvedIds.has(attack.id)
    ) continue
    const committed = elapsedMs >= attack.commitmentAtMs
    const visibleLane = committed ? attack.committedLane : attack.previewLane
    const progress = Math.min(1.05, Math.max(0, (elapsedMs - attack.telegraphAtMs) / (attack.impactAtMs - attack.telegraphAtMs)))
    const x = laneIndex(visibleLane) * laneWidth + laneWidth / 2
    const y = top + 18 + progress * (bottom - top - 48)
    const radius = 13 + progress * 5

    context.save()
    context.shadowBlur = committed ? 24 : 14
    context.shadowColor = committed ? '#fb7185' : '#42e8d5'
    context.fillStyle = committed ? '#fb7185' : '#42e8d5'
    context.globalAlpha = committed ? 1 : 0.76
    context.beginPath()
    context.arc(x, y, radius, 0, Math.PI * 2)
    context.fill()
    context.shadowBlur = 0
    context.strokeStyle = '#f8fafc'
    context.lineWidth = 2
    context.beginPath()
    context.arc(x, y, radius + 7, 0, Math.PI * 2)
    context.stroke()
    context.restore()
  }

  const latestResolutions = snapshot.resolvedAttacks.slice(-3)
  for (const resolution of latestResolutions) {
    const ageMs = elapsedMs - resolution.resolvedAtMs
    if (ageMs < 0 || ageMs > 700) continue
    const attack = attacks.find((candidate) => candidate.id === resolution.attackId)
    if (attack === undefined) continue
    const lane = resolution.attempt?.lane ?? attack.committedLane
    const alpha = 1 - ageMs / 700
    context.fillStyle = resolution.grade === 'MISS' ? `rgba(251, 113, 133, ${alpha})` : `rgba(66, 232, 213, ${alpha})`
    context.font = '800 18px ui-monospace, monospace'
    context.textAlign = 'center'
    context.fillText(resolution.grade, laneIndex(lane) * laneWidth + laneWidth / 2, top + 28)
  }

  if (snapshot.currentActionableAttack !== undefined) {
    context.strokeStyle = 'rgba(66, 232, 213, 0.7)'
    context.lineWidth = 2
    context.setLineDash([6, 8])
    context.beginPath()
    context.moveTo(0, bottom - 18)
    context.lineTo(viewWidth, bottom - 18)
    context.stroke()
    context.setLineDash([])
  }
}

export function GameCanvas({ challenge, snapshot, playback }: GameCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const schedule = useMemo(() => generateSchedule(challenge), [challenge])
  const latestSnapshot = useRef(snapshot)

  useEffect(() => {
    latestSnapshot.current = snapshot
  }, [snapshot])

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    let frameId = 0
    const render = (timeMs: number) => {
      let renderSnapshot = latestSnapshot.current
      if (playback !== undefined) {
        const elapsedMs = Math.floor(timeMs % challenge.durationMs)
        try {
          renderSnapshot = playback.snapshotAt(elapsedMs)
        } catch {
          renderSnapshot = latestSnapshot.current
        }
      }
      drawGame(canvas, schedule, renderSnapshot)
      frameId = window.requestAnimationFrame(render)
    }
    frameId = window.requestAnimationFrame(render)
    return () => window.cancelAnimationFrame(frameId)
  }, [challenge.durationMs, playback, schedule])

  return <canvas ref={canvasRef} className="game-canvas" aria-hidden="true" />
}
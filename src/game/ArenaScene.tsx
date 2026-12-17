import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { generateSchedule } from '../core/schedule'
import type { Attack, ChallengeConfig, GameSnapshot, Lane } from '../core/types'
import { GameCanvas } from './GameCanvas'
import { getArenaVisualState } from './arenaModel'
import type { ReplayPlayback } from './replayPlayback'
import { createReplayPlayback } from './replayPlayback'

const LANE_X: Readonly<Record<Lane, number>> = Object.freeze({ LEFT: -3, CENTRE: 0, RIGHT: 3 })
const LANE_COLORS: Readonly<Record<Lane, number>> = Object.freeze({ LEFT: 0xffa45f, CENTRE: 0x4ce8d4, RIGHT: 0x9990ff })
const AUTOMATED_RENDERER = typeof navigator !== 'undefined' && navigator.webdriver
const MIN_RENDER_INTERVAL_MS = AUTOMATED_RENDERER ? 50 : 0
const EMPTY_SNAPSHOT: GameSnapshot = Object.freeze({
  elapsedMs: 0,
  status: 'ACTIVE',
  score: 0,
  streak: 0,
  bestStreak: 0,
  perfects: 0,
  cleans: 0,
  guards: 0,
  misses: 0,
  resolvedAttacks: Object.freeze([]),
  acceptedAttempts: Object.freeze([]),
  currentActionableAttack: undefined,
  checkpoint: undefined,
})

type InputPulse = Readonly<{ lane: Lane; id: number }>
type ArenaSceneProps = Readonly<{
  challenge: ChallengeConfig
  snapshot?: GameSnapshot
  mode: 'idle' | 'play'
  inputPulse?: InputPulse | null
  playback?: ReplayPlayback
}>

type AttackVisual = ReturnType<typeof getArenaVisualState>['attacks'][number]
type EffectVisual = ReturnType<typeof getArenaVisualState>['effects'][number]

type AttackMeshes = Readonly<{
  group: THREE.Group
  shard: THREE.Mesh<THREE.IcosahedronGeometry, THREE.MeshStandardMaterial>
  halo: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>
  core: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>
}>

type EffectMeshes = Readonly<{
  group: THREE.Group
  material: THREE.MeshBasicMaterial
  particles: readonly THREE.Mesh<THREE.IcosahedronGeometry, THREE.MeshBasicMaterial>[]
  crack: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>
}>

function addBox(
  parent: THREE.Object3D,
  size: readonly [number, number, number],
  position: readonly [number, number, number],
  material: THREE.Material,
): THREE.Mesh<THREE.BoxGeometry, THREE.Material> {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material)
  mesh.position.set(...position)
  parent.add(mesh)
  return mesh
}

function createSentinel(scene: THREE.Scene): Readonly<{
  body: THREE.Group
  attackArm: THREE.Group
  head: THREE.Mesh<THREE.IcosahedronGeometry, THREE.MeshStandardMaterial>
  visor: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>
  fakeRing: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>
}> {
  const sentinel = new THREE.Group()
  sentinel.position.set(0, 0, -12.5)
  sentinel.scale.setScalar(1.55)
  scene.add(sentinel)

  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x101b2c, metalness: 0.82, roughness: 0.28 })
  const brightMetal = new THREE.MeshStandardMaterial({ color: 0x34445b, metalness: 0.88, roughness: 0.22 })
  const cyan = new THREE.MeshStandardMaterial({ color: 0x1d7f85, emissive: 0x20e5d2, emissiveIntensity: 1.1, metalness: 0.55, roughness: 0.25 })
  const visorMaterial = cyan.clone()
  const eye = new THREE.MeshBasicMaterial({ color: 0xcaffff })

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.15, 0.4, 8), darkMetal)
  plinth.position.y = 0.2
  sentinel.add(plinth)
  const lowerGlow = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.035, 8, 40), new THREE.MeshBasicMaterial({ color: 0x44f4dd }))
  lowerGlow.rotation.x = Math.PI / 2
  lowerGlow.position.y = 0.4
  sentinel.add(lowerGlow)

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.78, 1.55, 6), brightMetal)
  torso.position.y = 1.55
  sentinel.add(torso)
  const chestPlate = new THREE.Mesh(new THREE.OctahedronGeometry(0.48, 1), cyan)
  chestPlate.scale.set(1.05, 0.72, 0.35)
  chestPlate.position.set(0, 1.72, 0.52)
  sentinel.add(chestPlate)

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.31, 0.4, 8), darkMetal)
  neck.position.y = 2.48
  sentinel.add(neck)
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.58, 1), brightMetal)
  head.scale.set(0.92, 1.12, 0.78)
  head.position.set(0, 3.05, 0.05)
  sentinel.add(head)
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.13, 0.16), visorMaterial)
  visor.position.set(0, 3.12, 0.48)
  sentinel.add(visor)
  const fakeRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.8, 0.045, 10, 48),
    new THREE.MeshBasicMaterial({ color: 0xff4bbf, transparent: true, opacity: 0 }),
  )
  fakeRing.position.set(0, 3.05, 0.66)
  fakeRing.visible = false
  sentinel.add(fakeRing)
  for (const x of [-0.19, 0.19]) {
    const eyeMesh = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), eye)
    eyeMesh.position.set(x, 3.11, 0.59)
    sentinel.add(eyeMesh)
  }

  for (const side of [-1, 1]) {
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.39, 12, 10), darkMetal)
    shoulder.position.set(side * 0.86, 2.12, 0)
    sentinel.add(shoulder)
  }

  const attackArm = new THREE.Group()
  attackArm.position.set(0.88, 2.1, 0.04)
  sentinel.add(attackArm)
  const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.27, 0.82, 7), brightMetal)
  upperArm.rotation.z = -0.75
  upperArm.position.set(0.2, -0.36, 0)
  attackArm.add(upperArm)
  const gauntlet = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.38, 0.48), cyan)
  gauntlet.position.set(0.49, -0.72, 0.1)
  attackArm.add(gauntlet)
  const blade = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 1.35, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x7d2947, emissive: 0xff456e, emissiveIntensity: 1.2, metalness: 0.6, roughness: 0.2 }),
  )
  blade.position.set(0.58, -1.48, 0.12)
  attackArm.add(blade)
  const counterArm = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.78, 7), brightMetal)
  counterArm.position.set(-1.07, 1.76, 0.02)
  counterArm.rotation.z = 0.48
  sentinel.add(counterArm)

  return Object.freeze({ body: sentinel, attackArm, head, visor, fakeRing })
}

function createAttackMeshes(scene: THREE.Scene, count: number): readonly AttackMeshes[] {
  const shardGeometry = new THREE.IcosahedronGeometry(0.32, 1)
  const haloGeometry = new THREE.TorusGeometry(0.58, 0.035, 8, 40)
  const coreGeometry = new THREE.SphereGeometry(0.13, 12, 10)
  const meshes = Array.from({ length: count }, () => {
    const group = new THREE.Group()
    group.visible = false
    const shardMaterial = new THREE.MeshStandardMaterial({
      color: 0x52fff0,
      emissive: 0x18e8d2,
      emissiveIntensity: 1.2,
      metalness: 0.55,
      roughness: 0.18,
      flatShading: true,
    })
    const shard = new THREE.Mesh(shardGeometry, shardMaterial)
    const halo = new THREE.Mesh(haloGeometry, new THREE.MeshBasicMaterial({ color: 0x52fff0, transparent: true, opacity: 0.9 }))
    halo.rotation.x = Math.PI * 0.28
    const core = new THREE.Mesh(coreGeometry, new THREE.MeshBasicMaterial({ color: 0xffffff }))
    group.add(shard, halo, core)
    scene.add(group)
    return Object.freeze({ group, shard, halo, core })
  })
  return Object.freeze(meshes)
}

function createEffectMeshes(scene: THREE.Scene, count: number): readonly EffectMeshes[] {
  const particleGeometry = new THREE.IcosahedronGeometry(0.07, 0)
  const crackGeometry = new THREE.BufferGeometry()
  crackGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.62, 0, -0.7, -0.12, 0, -0.2,
    -0.12, 0, -0.2, -0.26, 0, 0.24,
    -0.26, 0, 0.24, 0.28, 0, 0.68,
    0.28, 0, 0.68, 0.15, 0, 0.05,
    0.15, 0, 0.05, 0.63, 0, -0.55,
  ], 3))
  const effects = Array.from({ length: count }, () => {
    const group = new THREE.Group()
    group.visible = false
    const material = new THREE.MeshBasicMaterial({ color: 0x55ffe5, transparent: true, opacity: 1 })
    const particles = Array.from({ length: 14 }, () => {
      const particle = new THREE.Mesh(particleGeometry, material)
      group.add(particle)
      return particle
    })
    const crack = new THREE.LineSegments(
      crackGeometry,
      new THREE.LineBasicMaterial({ color: 0xff456e, transparent: true, opacity: 0 }),
    )
    crack.visible = false
    group.add(crack)
    scene.add(group)
    return Object.freeze({ group, material, particles: Object.freeze(particles), crack })
  })
  return Object.freeze(effects)
}

function setAttackVisual(mesh: AttackMeshes, visual: AttackVisual, timeMs: number): void {
  const color = LANE_COLORS[visual.lane]
  mesh.group.visible = true
  mesh.group.position.set(LANE_X[visual.lane], 0.9, THREE.MathUtils.lerp(-9.5, 1.5, visual.progress))
  mesh.group.rotation.set(timeMs * 0.0007, timeMs * 0.0011, timeMs * 0.0004)
  mesh.shard.material.color.setHex(color)
  mesh.shard.material.emissive.setHex(color)
  mesh.shard.material.emissiveIntensity = visual.committed ? 3.1 : 1.8
  mesh.halo.material.color.setHex(color)
  mesh.halo.material.opacity = visual.committed ? 1 : 0.72
  mesh.core.material.color.setHex(color)
  const pulse = 1 + Math.sin(timeMs * 0.009) * 0.08
  mesh.group.scale.setScalar(pulse)
}

function setEffectVisual(mesh: EffectMeshes, visual: EffectVisual): void {
  const color = visual.grade === 'MISS'
    ? 0xff5879
    : visual.grade === 'GUARD'
      ? 0xffc15c
      : 0x5effe5
  const progress = visual.ageMs / 700
  mesh.group.visible = true
  mesh.group.position.set(LANE_X[visual.lane], 0.08, THREE.MathUtils.lerp(-9.5, 1.5, visual.originProgress))
  mesh.material.color.setHex(color)
  mesh.material.opacity = 1 - progress
  mesh.crack.visible = visual.grade === 'MISS'
  mesh.crack.material.opacity = 1 - progress
  mesh.particles.forEach((particle, index) => {
    const angle = (index / mesh.particles.length) * Math.PI * 2
    const radius = progress * (visual.grade === 'GUARD' ? 0.9 : 2.5)
    const fall = progress * progress * 2.8
    particle.visible = visual.grade !== 'MISS' && (visual.grade !== 'GUARD' || index === 0)
    particle.position.set(
      Math.cos(angle) * radius,
      progress * (1.25 + (index % 3) * 0.16) - fall,
      Math.sin(angle) * radius,
    )
    particle.scale.setScalar(1 - progress * 0.78)
  })
}

function createArena(canvas: HTMLCanvasElement, schedule: readonly Attack[]): Readonly<{
  render: (snapshot: GameSnapshot, mode: 'idle' | 'play', timeMs: number, deltaSeconds: number, inputLane: Lane | null) => void
  resize: () => void
  dispose: () => void
}> {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: false, antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x050914)
  scene.fog = new THREE.FogExp2(0x07121b, 0.025)
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 90)
  const cameraBase = new THREE.Vector3(0, 4.7, 10.8)
  camera.position.copy(cameraBase)
  camera.lookAt(0, 1.4, -7.5)
  const composer = AUTOMATED_RENDERER ? null : new EffectComposer(renderer)
  let renderPass: RenderPass | null = null
  let bloomPass: UnrealBloomPass | null = null
  let outputPass: OutputPass | null = null
  if (composer !== null) {
    composer.setPixelRatio(Math.min(renderer.getPixelRatio() * 0.72, 1.25))
    renderPass = new RenderPass(scene, camera)
    bloomPass = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.45, 0.35, 0.55)
    outputPass = new OutputPass()
    composer.addPass(renderPass)
    composer.addPass(bloomPass)
    composer.addPass(outputPass)
  }

  scene.add(new THREE.HemisphereLight(0xbdeeff, 0x080a16, 1.65))
  const keyLight = new THREE.DirectionalLight(0xa6f7ff, 2.1)
  keyLight.position.set(-6, 9, 5)
  scene.add(keyLight)
  const sentinelLight = new THREE.PointLight(0x21e8d5, 18, 20, 2)
  sentinelLight.position.set(0, 3.1, -12.5)
  scene.add(sentinelLight)
  const pressureLight = new THREE.PointLight(0xff304f, 0, 22, 2)
  pressureLight.position.set(0, 4, -3)
  scene.add(pressureLight)

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(34, 48),
    new THREE.MeshStandardMaterial({ color: 0x07101b, metalness: 0.42, roughness: 0.55 }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.set(0, -0.04, -8)
  scene.add(floor)

  const laneRings: THREE.Mesh<THREE.TorusGeometry, THREE.MeshStandardMaterial>[] = []
  for (const lane of ['LEFT', 'CENTRE', 'RIGHT'] as const) {
    const color = LANE_COLORS[lane]
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(2.85, 32),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.045, side: THREE.DoubleSide }),
    )
    strip.rotation.x = -Math.PI / 2
    strip.position.set(LANE_X[lane], 0.005, -7.2)
    scene.add(strip)

    for (const edge of [-1.47, 1.47]) {
      const rail = addBox(scene, [0.035, 0.025, 32], [LANE_X[lane] + edge, 0.025, -7.2],
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.68 }))
      rail.name = `lane-${lane.toLowerCase()}-rail`
    }

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.92, 0.035, 8, 48),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.6, metalness: 0.35, roughness: 0.28 }),
    )
    ring.rotation.x = Math.PI / 2
    ring.position.set(LANE_X[lane], 0.08, 1.5)
    scene.add(ring)
    laneRings.push(ring)
  }

  const gridPositions: number[] = []
  for (let z = -22; z <= 3; z += 1.5) {
    gridPositions.push(-5, 0.012, z, 5, 0.012, z)
  }
  const gridGeometry = new THREE.BufferGeometry()
  gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gridPositions, 3))
  scene.add(new THREE.LineSegments(gridGeometry, new THREE.LineBasicMaterial({ color: 0x75b9cf, transparent: true, opacity: 0.11 })))

  const dais = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.3, 0.36, 8), new THREE.MeshStandardMaterial({ color: 0x121e2c, metalness: 0.72, roughness: 0.3 }))
  dais.position.set(0, 0.2, -13)
  scene.add(dais)
  const sentinel = createSentinel(scene)
  const visorTargetColor = new THREE.Color()
  const attackPool = createAttackMeshes(scene, 2)
  const effectPool = createEffectMeshes(scene, 3)

  function resize(): void {
    const bounds = canvas.getBoundingClientRect()
    const width = Math.max(1, bounds.width)
    const height = Math.max(1, bounds.height)
    renderer.setSize(width, height, false)
    composer?.setSize(width, height)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }
  resize()

  function render(
    currentSnapshot: GameSnapshot,
    mode: 'idle' | 'play',
    timeMs: number,
    deltaSeconds: number,
    inputLane: Lane | null,
  ): void {
    const visuals = getArenaVisualState(schedule, currentSnapshot)
    attackPool.forEach((mesh) => { mesh.group.visible = false })
    effectPool.forEach((mesh) => { mesh.group.visible = false })

    visuals.attacks.forEach((visual, index) => {
      const mesh = attackPool[index]
      if (mesh !== undefined) setAttackVisual(mesh, visual, timeMs)
    })
    visuals.effects.forEach((visual, index) => {
      const mesh = effectPool[index]
      if (mesh !== undefined) setEffectVisual(mesh, visual)
    })

    const actionableLane = currentSnapshot.currentActionableAttack?.committedLane
    const targetLane = visuals.tell.lane ?? actionableLane
    const targetX = targetLane === undefined ? Math.sin(timeMs * 0.0006) * 1.2 : LANE_X[targetLane]
    const windup = visuals.tell.phase === 'WINDUP' ? visuals.tell.windupProgress : 0
    const snap = visuals.tell.phase === 'COMMITTED' ? Math.exp(-visuals.tell.msSinceCommit / 230) : 0
    const tellStrength = visuals.tell.phase === 'WINDUP' ? windup * 0.8 : snap
    const feintAge = visuals.tell.feint ? visuals.tell.msSinceCommit : Number.POSITIVE_INFINITY
    const feintJerk = feintAge < 360 ? Math.sin((feintAge / 360) * Math.PI) : 0
    sentinel.visor.material.color
      .setHex(0x1d7f85)
      .lerp(visorTargetColor.setHex(targetLane === undefined ? 0x1d7f85 : LANE_COLORS[targetLane]), tellStrength)
    sentinel.visor.material.emissive.setHex(targetLane === undefined ? 0x20e5d2 : LANE_COLORS[targetLane])
    sentinel.body.rotation.z = THREE.MathUtils.damp(
      sentinel.body.rotation.z,
      -targetX * (0.025 + windup * 0.018) + feintJerk * 0.12,
      3.2,
      deltaSeconds,
    )
    sentinel.attackArm.position.x = THREE.MathUtils.damp(
      sentinel.attackArm.position.x,
      0.88 + targetX * 0.22 - windup * 0.28 + snap * 0.18,
      3.6,
      deltaSeconds,
    )
    sentinel.attackArm.rotation.z = THREE.MathUtils.damp(
      sentinel.attackArm.rotation.z,
      targetLane === undefined ? Math.sin(timeMs * 0.001) * 0.06 : -0.12 - windup * 0.32 - snap * 0.72,
      4,
      deltaSeconds,
    )
    sentinel.head.position.x = THREE.MathUtils.damp(sentinel.head.position.x, feintJerk * 0.2, 8, deltaSeconds)
    sentinel.fakeRing.visible = feintAge < 360
    sentinel.fakeRing.material.opacity = Math.max(0, 1 - feintAge / 360)

    laneRings.forEach((ring, index) => {
      const lane = (['LEFT', 'CENTRE', 'RIGHT'] as const)[index]
      if (lane === undefined) return
      const lit = lane === inputLane || (targetLane === lane && mode === 'play')
      const pressurePulse = visuals.pressureActive ? 1.4 + Math.sin(timeMs * 0.012) * 0.8 : 0
      ring.material.emissiveIntensity = lit ? 3.4 : 1.2 + pressurePulse
      ring.scale.setScalar(lane === inputLane ? 1.16 : 1)
    })

    pressureLight.intensity = visuals.pressureProgress * (5 + Math.max(0, Math.sin(timeMs * 0.006)) * 8)
    const missAge = visuals.effects.find((effect) => effect.grade === 'MISS')?.ageMs
    const shake = missAge === undefined ? 0 : Math.sin(timeMs * 0.05) * (1 - missAge / 700) * 0.12
    const streakStrength = visuals.streakPulse === null
      ? 0
      : (1 - visuals.streakPulse.ageMs / 700) * visuals.streakPulse.multiplier / 3
    camera.fov = 42 - streakStrength * 5
    camera.updateProjectionMatrix()
    camera.position.set(
      cameraBase.x + shake,
      cameraBase.y - visuals.pressureProgress * 0.25 + Math.abs(shake) * 0.25,
      cameraBase.z - visuals.pressureProgress * 1.8,
    )
    camera.lookAt(0, 1.4, -7.5)
    if (composer === null) renderer.render(scene, camera)
    else composer.render(deltaSeconds)
  }

  function dispose(): void {
    const geometries = new Set<THREE.BufferGeometry>()
    const materials = new Set<THREE.Material>()
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
        geometries.add(object.geometry)
        const material = object.material
        if (Array.isArray(material)) material.forEach((item) => materials.add(item))
        else materials.add(material)
      }
    })
    geometries.forEach((geometry) => geometry.dispose())
    materials.forEach((material) => material.dispose())
    renderPass?.dispose()
    bloomPass?.dispose()
    outputPass?.dispose()
    composer?.dispose()
    renderer.dispose()
  }

  return Object.freeze({ render, resize, dispose })
}

export function ArenaScene({ challenge, snapshot, mode, inputPulse = null, playback }: ArenaSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const latest = useRef({ snapshot: snapshot ?? EMPTY_SNAPSHOT, mode, inputPulse, playback })
  const [webglFailed, setWebglFailed] = useState(false)
  const schedule = useMemo(() => generateSchedule(challenge), [challenge])
  const demoPlayback = useMemo(() => createReplayPlayback(null, challenge), [challenge])

  useEffect(() => {
    latest.current = { snapshot: snapshot ?? EMPTY_SNAPSHOT, mode, inputPulse, playback }
  }, [snapshot, mode, inputPulse, playback])

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null || webglFailed) return
    let arena: ReturnType<typeof createArena> | null = null
    let observer: ResizeObserver | null = null
    let frameId = 0
    let disposed = false
    let lastPulseId = latest.current.inputPulse?.id
    let pulseLane = latest.current.inputPulse?.lane ?? null
    let pulseUntilMs = 0
    let lastRenderAtMs = Number.NEGATIVE_INFINITY
    let previousFrameAtMs: number | null = null
    const renderFrame = (timeMs: number) => {
      if (arena === null || disposed) return
      const current = latest.current
      if (current.inputPulse !== null && current.inputPulse !== undefined && current.inputPulse.id !== lastPulseId) {
        lastPulseId = current.inputPulse.id
        pulseLane = current.inputPulse.lane
        pulseUntilMs = timeMs + 230
      }
      if (timeMs - lastRenderAtMs >= MIN_RENDER_INTERVAL_MS) {
        lastRenderAtMs = timeMs
        const deltaSeconds = previousFrameAtMs === null
          ? 0
          : Math.min(0.1, Math.max(0, (timeMs - previousFrameAtMs) / 1000))
        previousFrameAtMs = timeMs
        let renderSnapshot = current.snapshot
        let renderInputLane = timeMs <= pulseUntilMs ? pulseLane : null
        if (current.mode === 'idle') {
          const elapsedMs = Math.floor(timeMs % challenge.durationMs)
          try {
            renderSnapshot = (current.playback ?? demoPlayback).snapshotAt(elapsedMs)
          } catch {
            renderSnapshot = EMPTY_SNAPSHOT
          }
          const latestAttempt = renderSnapshot.acceptedAttempts.at(-1)
          renderInputLane = latestAttempt !== undefined &&
            renderSnapshot.elapsedMs - latestAttempt.atMs <= 230
            ? latestAttempt.lane
            : null
        }
        arena.render(renderSnapshot, current.mode, timeMs, deltaSeconds, renderInputLane)
      }
      frameId = window.requestAnimationFrame(renderFrame)
    }

    const startRenderer = () => {
      if (disposed) return
      try {
        arena = createArena(canvas, schedule)
      } catch {
        setWebglFailed(true)
        return
      }
      observer = new ResizeObserver(() => arena?.resize())
      observer.observe(canvas)
      frameId = window.requestAnimationFrame(renderFrame)
    }

    canvas.addEventListener('webglcontextlost', handleContextLost)
    frameId = window.requestAnimationFrame(startRenderer)

    function handleContextLost(event: Event): void {
      event.preventDefault()
      setWebglFailed(true)
    }

    return () => {
      disposed = true
      window.cancelAnimationFrame(frameId)
      observer?.disconnect()
      canvas.removeEventListener('webglcontextlost', handleContextLost)
      arena?.dispose()
    }
  }, [challenge.durationMs, demoPlayback, schedule, webglFailed])

  if (webglFailed) {
    return (
      <GameCanvas
        challenge={challenge}
        snapshot={snapshot ?? EMPTY_SNAPSHOT}
        {...(mode === 'idle' ? { playback: playback ?? demoPlayback } : {})}
      />
    )
  }

  return <canvas ref={canvasRef} className="arena-canvas" aria-hidden="true" />
}
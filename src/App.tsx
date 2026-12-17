import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import './game/game.css'
import { PRODUCTION_CHALLENGE } from './core/challenge'
import { reconstructReplay } from './core/replay'
import { createSeatState } from './core/champion'
import type { SeatState } from './core/champion'
import { generateSchedule } from './core/schedule'
import type { GameSnapshot, Lane, ReplayData, RunSummary } from './core/types'
import { createGameplayController } from './game/controller'
import type { GameplayController, GameplayControllerSnapshot } from './game/controller'
import { ArenaScene } from './game/ArenaScene'
import { createGameAudio } from './game/audio'
import type { GameAudio } from './game/audio'
import { deriveAudioCues } from './game/audioCues'
import { normalizeEventTimestamp } from './game/input'
import { createReplayPlayback } from './game/replayPlayback'
import { createBrowserStoragePort } from './persistence/browserStorage'
import { createSeatRepository } from './persistence/seatStorage'

type Screen = 'ATTRACT' | 'COUNTDOWN' | 'ACTIVE' | 'INITIALS' | 'RESULTS' | 'ABANDONED'
type Repository = ReturnType<typeof createSeatRepository>
type SeatView = Readonly<{ state: SeatState | null; error: string | null }>

let runSequence = 0

function readSeat(repository: Repository): SeatView {
  const loaded = repository.load()
  if (loaded.status === 'LOADED') return Object.freeze({ state: loaded.state, error: null })
  if (loaded.status === 'MISSING') return Object.freeze({ state: createSeatState(PRODUCTION_CHALLENGE), error: null })
  return Object.freeze({ state: null, error: loaded.code })
}

function verifiedChampionSummary(state: SeatState | null): RunSummary | null {
  const champion = state?.champion
  if (champion === null || champion === undefined || 'replayStatus' in champion) return null
  return reconstructReplay(champion.replay, PRODUCTION_CHALLENGE)
}

function verifiedChampionReplay(state: SeatState | null): ReplayData | null {
  const champion = state?.champion
  if (champion === null || champion === undefined || 'replayStatus' in champion) return null
  try {
    reconstructReplay(champion.replay, PRODUCTION_CHALLENGE)
    return champion.replay
  } catch {
    return null
  }
}

function championInitials(state: SeatState | null): string | null {
  return state?.champion?.initials ?? null
}

function displayScore(score: number): string {
  return score.toLocaleString('en-US')
}

function displayTime(elapsedMs: number): string {
  const remaining = Math.ceil(Math.max(0, PRODUCTION_CHALLENGE.durationMs - elapsedMs) / 1000)
  return `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`
}

function laneForKey(key: string): Lane | undefined {
  switch (key.toLowerCase()) {
    case 'a':
    case 'arrowleft': return 'LEFT'
    case 's':
    case 'arrowdown': return 'CENTRE'
    case 'd':
    case 'arrowright': return 'RIGHT'
    default: return undefined
  }
}

function createRunId(): string {
  try {
    return `run-${globalThis.crypto.randomUUID()}`
  } catch {
    runSequence += 1
    return `run-${Date.now()}-${runSequence}`
  }
}

function App() {
  const repository = useMemo(
    () => createSeatRepository(createBrowserStoragePort(), PRODUCTION_CHALLENGE),
    [],
  )
  const [seat, setSeat] = useState(() => readSeat(repository))
  const [screen, setScreen] = useState<Screen>('ATTRACT')
  const [countdown, setCountdown] = useState(3)
  const [initials, setInitials] = useState('')
  const [abandonReason, setAbandonReason] = useState('')
  const [controllerSnapshot, setControllerSnapshot] = useState<GameplayControllerSnapshot | null>(null)
  const [inputPulse, setInputPulse] = useState<{ lane: Lane; id: number } | null>(null)
  const controllerRef = useRef<GameplayController | null>(null)
  const countdownStartedAt = useRef<number | null>(null)
  const inputPulseSequence = useRef(0)
  const audioRef = useRef<GameAudio | null>(null)
  const previousAudioSnapshot = useRef<GameSnapshot | null>(null)
  const audioFinishPlayed = useRef(false)
  const countdownCueValue = useRef<number | null>(null)
  const audioSchedule = useMemo(() => generateSchedule(PRODUCTION_CHALLENGE), [])

  const unlockAudio = useCallback((): GameAudio => {
    if (audioRef.current === null) audioRef.current = createGameAudio()
    return audioRef.current
  }, [])

  const syncAudioSnapshot = useCallback((next: GameSnapshot) => {
    const previous = previousAudioSnapshot.current
    if (previous !== null) {
      for (const cue of deriveAudioCues(audioSchedule, previous, next)) {
        audioRef.current?.playCue(cue)
      }
    }
    previousAudioSnapshot.current = next
    if (next.status === 'FINISHED' && !audioFinishPlayed.current) {
      audioFinishPlayed.current = true
      audioRef.current?.playFinish()
    }
  }, [audioSchedule])

  useEffect(() => () => audioRef.current?.dispose(), [])

  const beginCountdown = useCallback(() => {
    const audio = unlockAudio()
    void audio.unlock().then(() => audio.playCountdown(3))
    countdownCueValue.current = 3
    controllerRef.current = null
    setControllerSnapshot(null)
    setInitials('')
    countdownStartedAt.current = performance.now()
    setCountdown(3)
    setScreen('COUNTDOWN')
  }, [unlockAudio])

  const beginRun = useCallback(() => {
    const controller = createGameplayController({
      challenge: PRODUCTION_CHALLENGE,
      repository,
      runId: createRunId(),
    })
    controller.startRun(performance.now())
    controllerRef.current = controller
    const initialSnapshot = controller.getSnapshot()
    previousAudioSnapshot.current = initialSnapshot.game
    audioFinishPlayed.current = false
    setControllerSnapshot(initialSnapshot)
    setScreen('ACTIVE')
  }, [repository])

  useEffect(() => {
    if (screen !== 'COUNTDOWN') return
    const startedAt = countdownStartedAt.current
    if (startedAt === null) return
    const intervalId = window.setInterval(() => {
      const elapsedMs = performance.now() - startedAt
      if (elapsedMs >= 3000) {
        window.clearInterval(intervalId)
        countdownStartedAt.current = null
        audioRef.current?.playCountdown('GO')
        beginRun()
        return
      }
      const nextCountdown = Math.max(1, 3 - Math.floor(elapsedMs / 1000))
      if (nextCountdown !== countdownCueValue.current) {
        countdownCueValue.current = nextCountdown
        if (nextCountdown === 1 || nextCountdown === 2 || nextCountdown === 3) {
          audioRef.current?.playCountdown(nextCountdown)
        }
      }
      setCountdown(nextCountdown)
    }, 24)
    return () => window.clearInterval(intervalId)
  }, [beginRun, screen])

  const abandonActiveRun = useCallback((reason: string) => {
    const controller = controllerRef.current
    controller?.abandon()
    if (controller !== null) setControllerSnapshot(controller.getSnapshot())
    setAbandonReason(reason)
    setScreen('ABANDONED')
  }, [])

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== 'hidden') return
      if (screen === 'ACTIVE') abandonActiveRun('This run was abandoned when the page became hidden.')
      if (screen === 'COUNTDOWN') {
        countdownStartedAt.current = null
        setScreen('ATTRACT')
      }
    }
    const handlePageHide = () => {
      if (screen === 'ACTIVE') abandonActiveRun('This run was abandoned when the page was closed or suspended.')
    }
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('pagehide', handlePageHide)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('pagehide', handlePageHide)
    }
  }, [abandonActiveRun, screen])

  useEffect(() => {
    if (screen !== 'ACTIVE') return
    const controller = controllerRef.current
    if (controller === null) return
    let previousMonotonicMs = performance.now()
    const intervalId = window.setInterval(() => {
      const monotonicMs = performance.now()
      const observedPauseMs = monotonicMs - previousMonotonicMs
      if (observedPauseMs > 2000) {
        abandonActiveRun('A long gameplay pause was detected; the run was abandoned to protect score timing.')
        return
      }
      previousMonotonicMs = monotonicMs
      controller.advanceTo(monotonicMs)
      const next = controller.getSnapshot()
      if (next.game !== null) syncAudioSnapshot(next.game)
      setControllerSnapshot(next)
      if (next.phase === 'INITIALS') setScreen('INITIALS')
    }, 50)
    return () => window.clearInterval(intervalId)
  }, [abandonActiveRun, screen, syncAudioSnapshot])

  const submitLane = useCallback((lane: Lane, eventTimestampMs: number) => {
    const controller = controllerRef.current
    if (controller === null) return
    inputPulseSequence.current += 1
    setInputPulse({ lane, id: inputPulseSequence.current })
    controller.submitInput(lane, normalizeEventTimestamp(eventTimestampMs, performance.timeOrigin))
    const next = controller.getSnapshot()
    if (next.game !== null) syncAudioSnapshot(next.game)
    setControllerSnapshot(next)
  }, [syncAudioSnapshot])

  useEffect(() => {
    if (screen !== 'ACTIVE') return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return
      const lane = laneForKey(event.key)
      if (lane === undefined) return
      event.preventDefault()
      submitLane(lane, event.timeStamp)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [screen, submitLane])

  const commitInitials = useCallback((value: string) => {
    const controller = controllerRef.current
    if (controller === null) return
    controller.submitInitials(value)
    const next = controller.getSnapshot()
    setControllerSnapshot(next)
    if (next.phase === 'RESULTS') setScreen('RESULTS')
  }, [])

  useEffect(() => {
    if (screen !== 'INITIALS') return
    const timeoutId = window.setTimeout(() => commitInitials('GUE'), 30000)
    return () => window.clearTimeout(timeoutId)
  }, [commitInitials, screen])

  const activeSeatState = controllerSnapshot?.seatState ?? seat.state
  const activeChampionSummary = useMemo(
    () => verifiedChampionSummary(activeSeatState),
    [activeSeatState],
  )
  const attractReplay = useMemo(() => verifiedChampionReplay(seat.state), [seat.state])
  const attractPlayback = useMemo(
    () => createReplayPlayback(attractReplay, PRODUCTION_CHALLENGE),
    [attractReplay],
  )
  const activeChampionName = championInitials(activeSeatState)
  const game = controllerSnapshot?.game ?? null
  const resultSummary = controllerSnapshot?.summary ?? null
  const result = controllerSnapshot?.result ?? null
  const resultIncumbent = result?.transition === null || result?.transition === undefined
    ? activeChampionSummary
    : result.transition.incumbentSummary
  const margin = resultSummary !== null && resultIncumbent !== null
    ? resultSummary.score - resultIncumbent.score
    : null
  const runId = controllerSnapshot?.replay?.metadata?.runId
  const rankIndex = result?.transition?.state.leaderboard.findIndex((entry) => entry.runId === runId) ?? -1
  const rankLabel = result?.saved === false
    ? 'NOT SAVED'
    : rankIndex < 0
      ? 'OUTSIDE TOP 10'
      : `#${rankIndex + 1}`

  function returnToAttract(): void {
    controllerRef.current = null
    setControllerSnapshot(null)
    setSeat(readSeat(repository))
    setScreen('ATTRACT')
  }

  function handleInitialsSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    commitInitials(initials)
  }

  function handlePadPointerDown(lane: Lane, event: ReactPointerEvent<HTMLButtonElement>): void {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return
    event.preventDefault()
    submitLane(lane, event.timeStamp)
  }

  function handlePadKeyDown(lane: Lane, event: ReactKeyboardEvent<HTMLButtonElement>): void {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    submitLane(lane, event.timeStamp)
  }

  const champion = seat.state?.champion ?? null
  const championQuarantined = champion !== null && 'replayStatus' in champion
  const seatTitle = seat.error !== null
    ? 'SEAT DATA UNAVAILABLE'
    : champion === null
      ? 'SEAT OPEN'
      : championQuarantined
        ? 'SEAT OCCUPIED · REPLAY UNAVAILABLE'
        : 'SEAT OCCUPIED'

  return (
    <main className="game-shell">
      <header className="topbar">
        <a className="wordmark" href="#home" onClick={(event) => { event.preventDefault(); returnToAttract() }}>
          <span className="wordmark-mark" aria-hidden="true">T</span>
          TELLBREAK <span className="wordmark-sub">/ SEAT DUEL</span>
        </a>
        <span className="topbar-status"><span className="status-dot" /> LOCAL BOOTH MODE</span>
      </header>

      {screen === 'ATTRACT' && (
        <section className="attract-screen" id="home" aria-labelledby="attract-title">
          <div className="attract-arena" aria-hidden="true">
            <ArenaScene challenge={PRODUCTION_CHALLENGE} mode="idle" playback={attractPlayback} />
          </div>
          <div className="hero-copy">
            <p className="eyebrow">READ THE TELL. BEAT THE CHAMPION.</p>
            <h1 id="attract-title">Your seat<br /><span>is waiting.</span></h1>
            <p className="intro-copy">Three lanes. Sixty seconds. Watch the tell, then counter the committed lane.</p>
            <p className="attract-replay-label">
              {attractReplay === null ? 'DEMO RUN' : `CHAMPION REPLAY · ${activeChampionName ?? '???'}`}
            </p>
            <div className="control-legend" aria-label="Controls">
              <span><kbd>A</kbd> / <kbd>←</kbd> LEFT</span>
              <span><kbd>S</kbd> / <kbd>↓</kbd> CENTRE</span>
              <span><kbd>D</kbd> / <kbd>→</kbd> RIGHT</span>
            </div>
            <button type="button" className="primary-button start-button" onClick={beginCountdown}>
              TAKE THE CHALLENGE <span aria-hidden="true">↗</span>
            </button>
            <p className="fine-print">Every challenger gets the same deterministic attack sequence.</p>
          </div>

          <aside className="seat-card" aria-label="Current champion seat">
            <div className="card-topline"><span>LIVE SEAT</span><span className="seat-indicator">●</span></div>
            <p className="seat-status">{seatTitle}</p>
            {seat.error !== null ? (
              <div className="open-seat">
                <div className="open-seat-symbol" aria-hidden="true">?</div>
                <strong>SEAT STATE UNKNOWN</strong>
                <span>Play is available, but no champion result can be saved.</span>
              </div>
            ) : champion === null ? (
              <div className="open-seat">
                <div className="open-seat-symbol" aria-hidden="true">+</div>
                <strong>MAKE THE FIRST MARK</strong>
                <span>Claim the open seat with a completed run.</span>
              </div>
            ) : (
              <>
                <div className="champion-name">{champion.initials}</div>
                <div className="champion-score">
                  <span>CHAMPION SCORE</span>
                  <strong>{activeChampionSummary === null ? '—' : displayScore(activeChampionSummary.score)}</strong>
                </div>
                <div className="seat-stats">
                  <div><strong>{champion.defences}</strong><span>DEFENCES</span></div>
                  <div><strong>{champion.challengersFaced}</strong><span>CHALLENGERS</span></div>
                  <div><strong>{new Date(champion.reignStartedAtMs).toLocaleString()}</strong><span>REIGN STARTED</span></div>
                </div>
              </>
            )}
            {seat.error !== null && <p className="storage-warning">Local seat data could not be read ({seat.error}). You can play, but the result will not be saved.</p>}
            {championQuarantined && <p className="storage-warning">The incumbent replay is unavailable. A completed run cannot take this seat.</p>}
          </aside>

          <section className="leaderboard" aria-labelledby="leaderboard-title">
            <div className="section-heading">
              <div><p className="eyebrow">LOCAL TOP TEN</p><h2 id="leaderboard-title">The board</h2></div>
              <span className="board-caption">THIS KIOSK ONLY</span>
            </div>
            {seat.error !== null ? (
              <p className="empty-board">The local leaderboard is unavailable because seat data could not be read.</p>
            ) : seat.state?.leaderboard.length ? (
              <ol className="leaderboard-list">
                {seat.state.leaderboard.slice(0, 10).map((entry, index) => (
                  <li key={entry.runId}>
                    <span className="rank">{String(index + 1).padStart(2, '0')}</span>
                    <span className="leader-initials">{entry.initials}</span>
                    <span className="leader-score">{displayScore(entry.score)}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="empty-board">No completed runs yet. The first challenger writes the record.</p>
            )}
          </section>
          <footer className="screen-footer"><span>V1 CHALLENGE · 60 SEC</span><span>NO NETWORK REQUIRED</span></footer>
        </section>
      )}

      {screen === 'COUNTDOWN' && (
        <section className="interstitial countdown-screen" aria-live="assertive">
          <p className="eyebrow">GET READY · EYES UP</p>
          <div className="countdown-number">{countdown}</div>
          <p className="countdown-caption">READ THE TELL</p>
        </section>
      )}

      {screen === 'ACTIVE' && game !== null && controllerSnapshot !== null && (
        <section className="play-screen" aria-label="Active challenge">
          <div className="play-header">
            <div><p className="eyebrow">CHALLENGE IN PROGRESS</p><div className="play-target">VS <strong>{activeChampionName ?? 'OPEN SEAT'}</strong></div></div>
            <div className="timer-block"><span>TIME</span><strong>{displayTime(game.elapsedMs)}</strong></div>
            <div className="score-block"><span>YOUR SCORE</span><strong>{displayScore(game.score)}</strong></div>
          </div>
          <div className="play-meta">
            <span className={game.elapsedMs >= 50000 ? 'pressure-pill active' : 'pressure-pill'}>
              {game.elapsedMs >= 50000 ? 'PRESSURE PHASE' : 'READ THE TELEGRAPH'}
            </span>
            <span>STREAK <strong>{game.streak}</strong></span>
            <span>BEST <strong>{game.bestStreak}</strong></span>
            <span className="champion-target">CHAMPION TARGET <strong>{activeChampionSummary === null ? '—' : displayScore(activeChampionSummary.score)}</strong></span>
          </div>
          <ArenaScene
            challenge={controllerSnapshot.challenge}
            snapshot={game}
            mode="play"
            inputPulse={inputPulse}
          />
          <p className="pad-instruction">COUNTER THE COMMITTED LANE</p>
          <div className="lane-pad-row">
            {(['LEFT', 'CENTRE', 'RIGHT'] as const).map((lane) => (
              <button
                key={lane}
                type="button"
                className={`lane-pad lane-${lane.toLowerCase()}`}
                onPointerDown={(event) => handlePadPointerDown(lane, event)}
                onKeyDown={(event) => handlePadKeyDown(lane, event)}
              >
                <span className="lane-pad-arrow" aria-hidden="true">{lane === 'LEFT' ? '←' : lane === 'CENTRE' ? '↓' : '→'}</span>
                <span>{lane}</span>
              </button>
            ))}
          </div>
          <p className="live-score-note" aria-live="polite">
            {game.resolvedAttacks.at(-1)?.grade ?? 'WAIT FOR THE SIGNAL'}
          </p>
        </section>
      )}

      {screen === 'INITIALS' && resultSummary !== null && (
        <section className="interstitial initials-screen" aria-labelledby="initials-title">
          <p className="eyebrow">RUN COMPLETE · SCORE {displayScore(resultSummary.score)}</p>
          <h1 id="initials-title">Leave your<br /><span>mark.</span></h1>
          <form className="initials-form" onSubmit={handleInitialsSubmit}>
            <label htmlFor="initials">ENTER THREE INITIALS</label>
            <input
              autoFocus
              id="initials"
              name="initials"
              value={initials}
              onChange={(event) => setInitials(event.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase())}
              maxLength={3}
              pattern="[A-Za-z0-9]{3}"
              autoComplete="off"
              aria-describedby="initials-help"
            />
            <span id="initials-help">Three letters or numbers. Leaving this screen uses GUE after 30 seconds.</span>
            <button className="primary-button" type="submit" disabled={initials.length !== 3}>SAVE RESULT <span aria-hidden="true">↗</span></button>
          </form>
        </section>
      )}

      {screen === 'RESULTS' && resultSummary !== null && (
        <section className="results-screen" aria-labelledby="result-title">
          <p className="eyebrow">CHALLENGE RECORDED</p>
          <h1 id="result-title">{result?.outcome.replaceAll('_', ' ') ?? 'RUN COMPLETE'}</h1>
          {result?.saved === false && <p className="unsaved-banner">Not saved · {result.errorCode ?? 'storage unavailable'}. No seat change was recorded.</p>}
          <div className="result-score-line"><span>FINAL SCORE</span><strong>{displayScore(resultSummary.score)}</strong></div>
          <div className="result-grid">
            <div><span>MARGIN VS CHAMPION</span><strong>{margin === null ? '—' : `${margin > 0 ? '+' : ''}${displayScore(margin)}`}</strong></div>
            <div><span>ACCURACY</span><strong>{resultSummary.accuracy.toFixed(1)}%</strong></div>
            <div><span>BEST STREAK</span><strong>{resultSummary.bestStreak}</strong></div>
            <div><span>LEADERBOARD</span><strong>{rankLabel}</strong></div>
          </div>
          <div className="result-counts">
            <span><strong>{resultSummary.perfects}</strong> PERFECT</span>
            <span><strong>{resultSummary.cleans}</strong> CLEAN</span>
            <span><strong>{resultSummary.guards}</strong> GUARD</span>
            <span><strong>{resultSummary.misses}</strong> MISS</span>
          </div>
          <div className="results-actions">
            <button type="button" className="primary-button" onClick={beginCountdown}>REMATCH <span aria-hidden="true">↗</span></button>
            <button type="button" className="secondary-button" onClick={returnToAttract}>RETURN TO ATTRACT</button>
          </div>
        </section>
      )}

      {screen === 'ABANDONED' && (
        <section className="interstitial abandoned-screen" aria-labelledby="abandoned-title">
          <p className="eyebrow">SESSION INTERRUPTED</p>
          <h1 id="abandoned-title">Run<br /><span>abandoned.</span></h1>
          <p>{abandonReason} No score or seat transition was saved.</p>
          <button type="button" className="primary-button" onClick={returnToAttract}>RETURN TO ATTRACT</button>
        </section>
      )}

      <footer className="global-footer"><span>TELLBREAK: SEAT DUEL</span><span>LOCAL RESULTS · NOT TAMPER-PROOF</span></footer>
    </main>
  )
}

export default App

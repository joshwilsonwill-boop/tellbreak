import type { AudioCue } from './audioCues'

export type GameAudio = Readonly<{
  unlock: () => Promise<void>
  playCue: (cue: AudioCue) => void
  playCountdown: (value: 3 | 2 | 1 | 'GO') => void
  playFinish: () => void
  dispose: () => void
}>

const LANE_PAN: Readonly<Record<'LEFT' | 'CENTRE' | 'RIGHT', number>> = Object.freeze({
  LEFT: -0.7,
  CENTRE: 0,
  RIGHT: 0.7,
})

function playTone(
  context: AudioContext,
  frequency: number,
  durationSeconds: number,
  waveform: OscillatorType,
  pan = 0,
  delaySeconds = 0,
  volume = 0.045,
): void {
  try {
    const startAt = context.currentTime + delaySeconds
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    const panner = context.createStereoPanner()
    oscillator.type = waveform
    oscillator.frequency.setValueAtTime(frequency, startAt)
    gain.gain.setValueAtTime(0.0001, startAt)
    gain.gain.exponentialRampToValueAtTime(volume, startAt + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSeconds)
    panner.pan.setValueAtTime(pan, startAt)
    oscillator.connect(gain)
    gain.connect(panner)
    panner.connect(context.destination)
    oscillator.onended = () => {
      try {
        oscillator.disconnect()
        gain.disconnect()
        panner.disconnect()
      } catch {
        // Audio cleanup is best-effort on browsers that close the context mid-cue.
      }
    }
    oscillator.start(startAt)
    oscillator.stop(startAt + durationSeconds + 0.02)
  } catch {
    // Audio is an enhancement and must never interrupt a run.
  }
}

export function createGameAudio(): GameAudio {
  let context: AudioContext | null = null

  function getContext(): AudioContext | null {
    if (context !== null) return context
    try {
      context = new AudioContext()
      return context
    } catch {
      return null
    }
  }

  function play(frequency: number, duration: number, waveform: OscillatorType, pan = 0, delay = 0, volume = 0.045): void {
    try {
      const current = context
      if (current === null || current.state !== 'running') return
      playTone(current, frequency, duration, waveform, pan, delay, volume)
    } catch {
      // Unsupported or interrupted Web Audio must not affect gameplay.
    }
  }

  return Object.freeze({
    async unlock(): Promise<void> {
      try {
        const current = getContext()
        if (current !== null && current.state !== 'running') await current.resume()
      } catch {
        // Audio is optional when browser policy or hardware blocks it.
      }
    },

    playCue(cue: AudioCue): void {
      try {
        switch (cue.type) {
          case 'TELEGRAPH':
            play(235, 0.11, 'sine', LANE_PAN[cue.lane], 0, 0.025)
            break
          case 'COMMIT':
            play(cue.feint ? 520 : 430, cue.feint ? 0.2 : 0.13, cue.feint ? 'sawtooth' : 'triangle', LANE_PAN[cue.lane], 0, 0.045)
            break
          case 'COUNTER': {
            const frequency = cue.grade === 'PERFECT'
              ? 880
              : cue.grade === 'CLEAN'
                ? 660
                : cue.grade === 'GUARD'
                  ? 340
                  : 145
            const waveform = cue.grade === 'MISS' ? 'sawtooth' : 'sine'
            play(frequency, cue.grade === 'MISS' ? 0.27 : 0.16, waveform, LANE_PAN[cue.lane], 0, cue.grade === 'MISS' ? 0.065 : 0.055)
            break
          }
          case 'STREAK_MILESTONE':
            play(660 + cue.multiplier * 140, 0.25, 'triangle', 0, 0.025, 0.06)
            break
          case 'PRESSURE_START':
            play(125, 0.5, 'sawtooth', 0, 0, 0.035)
            break
        }
      } catch {
        // Cue data is presentation-only; ignore failures rather than disrupting input.
      }
    },

    playCountdown(value: 3 | 2 | 1 | 'GO'): void {
      try {
        const frequency = value === 'GO' ? 880 : 420 + (3 - value) * 65
        play(frequency, value === 'GO' ? 0.24 : 0.09, value === 'GO' ? 'triangle' : 'sine', 0, 0, 0.05)
      } catch {
        // No-op when audio is unavailable.
      }
    },

    playFinish(): void {
      try {
        play(523.25, 0.32, 'triangle', 0, 0, 0.045)
        play(659.25, 0.32, 'triangle', 0, 0.12, 0.045)
        play(783.99, 0.48, 'triangle', 0, 0.24, 0.05)
      } catch {
        // No-op when audio is unavailable.
      }
    },

    dispose(): void {
      try {
        const current = context
        context = null
        if (current !== null && current.state !== 'closed') void current.close()
      } catch {
        // The application can safely dispose even when the browser already closed audio.
      }
    },
  })
}
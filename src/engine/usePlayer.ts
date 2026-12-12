import { useCallback, useEffect, useRef, useState } from 'react'
import { clampTime } from './timeline'

/** Seconds per step at 1x speed. */
export const STEP_SECONDS = 2.6
export const SPEEDS = [0.25, 0.5, 1, 2] as const
/** Rewind plays backwards at this multiple of the chosen speed. */
const REWIND_FACTOR = 3

export type Mode = 'paused' | 'playing' | 'rewinding'

/**
 * Transport for a timeline of n steps, like a CD player: play, pause, rewind,
 * step back and forward, reset, jump to end, change speed, and scrub.
 */
export function usePlayer(n: number) {
  const [t, setT] = useState(0)
  const [mode, setMode] = useState<Mode>('paused')
  const [speed, setSpeed] = useState<number>(1)
  const tRef = useRef(t)
  tRef.current = t

  useEffect(() => {
    if (mode === 'paused') return
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = (now - last) / 1000
      last = now
      const dir = mode === 'rewinding' ? -REWIND_FACTOR : 1
      const next = clampTime(tRef.current + (dir * speed * dt) / STEP_SECONDS, n)
      tRef.current = next
      setT(next)
      if ((mode === 'playing' && next >= n) || (mode === 'rewinding' && next <= 0)) {
        setMode('paused')
        return
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [mode, speed, n])

  const seek = useCallback((v: number) => setT(clampTime(v, n)), [n])

  const controls = {
    play: () => {
      if (tRef.current >= n) setT(0)
      setMode('playing')
    },
    pause: () => setMode('paused'),
    toggle: () => (mode === 'playing' ? setMode('paused') : controls.play()),
    rewind: () => setMode(mode === 'rewinding' ? 'paused' : 'rewinding'),
    reset: () => {
      setMode('paused')
      setT(0)
    },
    end: () => {
      setMode('paused')
      setT(n)
    },
    /** Finish the current step, or move to the end of the next one if already finished. */
    next: () => {
      setMode('paused')
      setT((cur) => clampTime(Math.floor(cur + 1e-6) + 1, n))
    },
    /** Go back to the end of the previous step. */
    prev: () => {
      setMode('paused')
      setT((cur) => clampTime(Math.ceil(cur - 1e-6) - 1, n))
    },
    /** Jump to the start of step i, so its message plays from the beginning. */
    goToStep: (i: number) => {
      setT(clampTime(i, n))
      setMode('playing')
    },
    seek: (v: number) => {
      setMode('paused')
      seek(v)
    },
    setSpeed,
  }

  return { t, mode, speed, controls }
}

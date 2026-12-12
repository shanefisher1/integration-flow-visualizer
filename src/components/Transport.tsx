import type { Step } from '../model/types'
import { SPEEDS, type Mode, type usePlayer } from '../engine/usePlayer'
import { currentStepIndex } from '../engine/timeline'

type Controls = ReturnType<typeof usePlayer>['controls']

const glyph = {
  reset: 'M6 5v14M19 5l-9 7 9 7z',
  rewind: 'M11 5l-8 7 8 7zM21 5l-8 7 8 7z',
  prev: 'M18 5l-9 7 9 7zM6 5v14',
  play: 'M7 4l13 8-13 8z',
  pause: 'M7 4h4v16H7zM14 4h4v16h-4z',
  next: 'M6 5l9 7-9 7zM18 5v14',
  end: 'M5 5l9 7-9 7zM18 5v14',
}

function Btn({ label, d, onClick, pressed, primary }: {
  label: string; d: string; onClick: () => void; pressed?: boolean; primary?: boolean
}) {
  return (
    <button type="button" className={`tbtn${primary ? ' primary' : ''}`} onClick={onClick}
      aria-label={label} title={label} aria-pressed={pressed}>
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d={d} fill="currentColor" /></svg>
    </button>
  )
}

export function Transport({ t, n, mode, speed, controls, steps }: {
  t: number; n: number; mode: Mode; speed: number; controls: Controls; steps: Step[]
}) {
  const idx = currentStepIndex(t, n)
  const atEnd = t >= n
  return (
    <div className="transport">
      <div className="tbuttons" role="group" aria-label="Playback">
        <Btn label="Reset to start (Home)" d={glyph.reset} onClick={controls.reset} />
        <Btn label="Rewind (R)" d={glyph.rewind} onClick={controls.rewind} pressed={mode === 'rewinding'} />
        <Btn label="Previous step (Left arrow)" d={glyph.prev} onClick={controls.prev} />
        <Btn label={mode === 'playing' ? 'Pause (Space)' : 'Play (Space)'} primary
          d={mode === 'playing' ? glyph.pause : glyph.play} onClick={controls.toggle} />
        <Btn label="Next step (Right arrow)" d={glyph.next} onClick={controls.next} />
        <Btn label="Jump to end (End)" d={glyph.end} onClick={controls.end} />
      </div>

      <div className="scrub">
        <input id="scrubber" type="range" min={0} max={n} step={0.001} value={t}
          aria-label="Timeline" aria-valuetext={`Step ${idx + 1} of ${n}`}
          onChange={(e) => controls.seek(Number(e.target.value))} />
        <div className="ticks" aria-hidden="true">
          {steps.map((s, i) => (
            <button key={s.id} type="button" tabIndex={-1} className={`tick${i <= idx ? ' done' : ''}`}
              style={{ left: `${(i / n) * 100}%` }} title={`${i + 1}. ${s.label}`}
              onClick={() => controls.goToStep(i)} />
          ))}
        </div>
      </div>

      <div className="tmeta">
        <span className="counter">{atEnd ? `All ${n} steps` : `Step ${idx + 1} of ${n}`}</span>
        <label className="speed">
          <span>Speed</span>
          <select id="speed" value={speed} onChange={(e) => controls.setSpeed(Number(e.target.value))}>
            {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
          </select>
        </label>
      </div>
    </div>
  )
}

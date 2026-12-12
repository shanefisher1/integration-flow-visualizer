import { useEffect, useMemo, useRef, useState } from 'react'
import { leadConversion } from './model/leadConversion'
import { buildSnapshots, currentStepIndex, entityIndex, landedCount } from './engine/timeline'
import { STEP_SECONDS, usePlayer } from './engine/usePlayer'
import { FlowPane } from './components/FlowPane'
import { Transport } from './components/Transport'
import { SchemaPane } from './components/SchemaPane'
import { EquivalencePane } from './components/EquivalencePane'
import { ExportDialog } from './components/ExportDialog'
import { ThemeToggle } from './components/ThemeToggle'

const scenario = leadConversion

const viaText = {
  human: 'A person using a screen',
  api: 'API call',
  event: 'Event notification',
  batch: 'Scheduled batch',
  internal: 'Inside the system',
} as const

export default function App() {
  const snapshots = useMemo(() => buildSnapshots(scenario.steps), [])
  const n = scenario.steps.length
  const { t, mode, speed, controls } = usePlayer(n)
  const idx = currentStepIndex(t, n)
  const step = scenario.steps[idx]
  const landed = landedCount(t, n)
  const snap = snapshots[landed]
  const names = new Map(scenario.participants.map((p) => [p.id, p.name]))

  const [exporting, setExporting] = useState(false)
  const flowRef = useRef<HTMLElement>(null)
  const mainRef = useRef<HTMLElement>(null)

  const [follow, setFollow] = useState(true)
  const [picked, setPicked] = useState('mkt')
  const followed = useMemo(() => {
    const ents = entityIndex(scenario)
    for (const op of step.ops) {
      const id = op.op === 'create' ? op.entity : snapshots[idx + 1].get(op.rec)?.entity
      const sys = id ? ents.get(id)?.systemId : undefined
      if (sys) return sys
    }
    const kind = (id: string) => scenario.participants.find((p) => p.id === id)?.kind
    return kind(step.to) !== 'person' ? step.to : step.from
  }, [step, idx, snapshots])
  const systemId = follow ? followed : picked

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey) return
      const map: Record<string, () => void> = {
        ' ': controls.toggle, ArrowRight: controls.next, ArrowLeft: controls.prev,
        Home: controls.reset, End: controls.end, r: controls.rewind, R: controls.rewind,
      }
      const fn = map[e.key]
      if (fn && !(e.key === ' ' && tag === 'BUTTON')) {
        e.preventDefault()
        fn()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [controls])

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>{scenario.name}</h1>
          <p>{scenario.summary}</p>
        </div>
        <div className="top-actions">
          <ThemeToggle />
          <button type="button" className="btn primary" onClick={() => { controls.pause(); setExporting(true) }}>
            Export GIF or video
          </button>
        </div>
      </header>
      <p className="sample">Sample scenario with made-up data</p>

      <main className="grid" ref={mainRef}>
        <section className="pane flowpane" aria-labelledby="flow-h" ref={flowRef}>
          <header className="pane-head">
            <div>
              <h2 id="flow-h">Data journey</h2>
              <p className="pane-sub">Each hand-off between people and systems, one step at a time.</p>
            </div>
          </header>
          <FlowPane scenario={scenario} snapshots={snapshots} t={t} />
          <div className="caption" aria-live="polite">
            <div className="caption-meta">
              <span className="step-no">{idx + 1}</span>
              <span>{names.get(step.from)}{step.from !== step.to && <> to {names.get(step.to)}</>}</span>
              <span className="via">{viaText[step.via]}</span>
            </div>
            <p className="caption-title">{step.label}</p>
            <p className="caption-body">{step.narration}</p>
          </div>
          <div className="no-export"><Transport t={t} n={n} mode={mode} speed={speed} controls={controls} steps={scenario.steps} /></div>
          <details className="steplist no-export">
            <summary>All {n} steps</summary>
            <ol>
              {scenario.steps.map((s, i) => (
                <li key={s.id} className={i === idx ? 'current' : i < landed ? 'done' : ''}>
                  <button type="button" onClick={() => controls.goToStep(i)}>
                    <span className="sl-who">{names.get(s.from)}{s.from !== s.to && <> → {names.get(s.to)}</>}</span>
                    <span>{s.label}</span>
                  </button>
                </li>
              ))}
            </ol>
          </details>
        </section>

        <SchemaPane scenario={scenario} snap={snap} lastLanded={landed - 1}
          systemId={systemId} onSystem={setPicked} follow={follow}
          onFollow={(v) => { if (!v) setPicked(systemId); setFollow(v) }} />

        <EquivalencePane scenario={scenario} snap={snap} lastLanded={landed - 1} />
      </main>

      <ExportDialog open={exporting} onClose={() => setExporting(false)} n={n} secondsPerStep={STEP_SECONDS / speed}
        seek={controls.seek} name={scenario.name}
        getNode={(area) => (area === 'flow' ? flowRef.current : mainRef.current)} />
    </div>
  )
}

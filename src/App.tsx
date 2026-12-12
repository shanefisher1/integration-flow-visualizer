import { useEffect, useMemo, useRef, useState } from 'react'
import { buildSnapshots, currentStepIndex, entityIndex, landedCount } from './engine/timeline'
import { STEP_SECONDS, usePlayer } from './engine/usePlayer'
import { useScenario } from './model/useScenario'
import { FlowPane } from './components/FlowPane'
import { Transport } from './components/Transport'
import { SchemaPane } from './components/SchemaPane'
import { EquivalencePane } from './components/EquivalencePane'
import { ExportDialog } from './components/ExportDialog'
import { ThemeToggle } from './components/ThemeToggle'
import { EditorPanel } from './components/editor/EditorPanel'
import { ImportDialog, type ImportTab } from './components/ImportDialog'

const viaText = {
  human: 'A person using a screen',
  api: 'API call',
  event: 'Event notification',
  batch: 'Scheduled batch',
  internal: 'Inside the system',
} as const

export default function App() {
  const sc = useScenario()
  const scenario = sc.scenario
  const snapshots = useMemo(() => buildSnapshots(scenario.steps), [scenario.steps])
  const n = scenario.steps.length
  const { t, mode, speed, controls } = usePlayer(n)
  const idx = currentStepIndex(t, n)
  const step = scenario.steps[idx]
  const landed = landedCount(t, n)
  const snap = snapshots[Math.min(landed, n)]
  const names = new Map(scenario.participants.map((p) => [p.id, p.name]))
  const ents = entityIndex(scenario)

  const [exporting, setExporting] = useState(false)
  const [editing, setEditing] = useState(false)
  const [importing, setImporting] = useState(false)
  const [importTab, setImportTab] = useState<ImportTab>('sequence')
  const [importInto, setImportInto] = useState<string | undefined>()
  const openImport = (tab?: ImportTab, into?: string) => {
    controls.pause()
    if (tab) setImportTab(tab)
    setImportInto(into)
    setImporting(true)
  }
  const [toast, setToast] = useState('')
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(''), 9000)
    return () => clearTimeout(id)
  }, [toast])
  const flowRef = useRef<HTMLElement>(null)
  const mainRef = useRef<HTMLElement>(null)

  const [follow, setFollow] = useState(true)
  const [picked, setPicked] = useState('mkt')
  const followed = useMemo(() => {
    if (!step) return picked
    for (const op of step.ops) {
      const id = op.op === 'create' ? op.entity : snapshots[idx + 1]?.get(op.rec)?.entity
      const sys = id ? ents.get(id)?.systemId : undefined
      if (sys) return sys
    }
    const kind = (id: string) => scenario.participants.find((p) => p.id === id)?.kind
    return kind(step.to) !== 'person' ? step.to : step.from
  }, [step, idx, snapshots, ents, scenario.participants, picked])
  const systemId = follow ? followed : picked

  // Field mappings performed by the step that landed last, shown in the caption and on the schema cards.
  const lastStep = landed > 0 ? scenario.steps[landed - 1] : undefined
  const mappingHints = useMemo(() => {
    const m = new Map<string, string>()
    if (!lastStep) return m
    for (const x of scenario.mappings) {
      if (x.stepId !== lastStep.id) continue
      const se = ents.get(x.source.entity)
      if (!se) continue
      const sys = names.get(se.systemId) ?? ''
      m.set(`${x.target.entity}|${x.target.field}`, `from ${sys} ${se.name} · ${x.source.field}${x.rule ? ` (${x.rule})` : ''}`)
    }
    return m
  }, [lastStep, scenario.mappings, ents, names])
  const stepMappings = step ? scenario.mappings.filter((m) => m.stepId === step.id) : []

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName
      const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA'
      if (editing && !typing && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) sc.redo()
        else sc.undo()
        return
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey || exporting || importing) return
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
  }, [controls, editing, exporting, importing, sc])

  return (
    <div className={`app${editing ? ' with-editor' : ''}`}>
      <div className="stage">
        <header className="top">
          <div>
            <h1>{scenario.name || 'Untitled scenario'}</h1>
            <p>{scenario.summary}</p>
          </div>
          <div className="top-actions no-export">
            <ThemeToggle />
            <button type="button" className="btn" onClick={() => openImport()}>
              Import
            </button>
            <button type="button" className={`btn${editing ? ' on' : ''}`} aria-pressed={editing}
              onClick={() => { controls.pause(); setEditing(!editing) }}>
              {editing ? 'Close editor' : 'Edit'}
            </button>
            <button type="button" className="btn primary" onClick={() => { controls.pause(); setExporting(true) }}>
              Export
            </button>
          </div>
        </header>
        <p className="sample">Sample scenario with made-up data. Edits are saved in this browser.</p>
        {toast && (
          <div className="toast no-export" role="status">
            <span>{toast}</span>
            <button type="button" className="btn small" onClick={() => { sc.undo(); setToast('Import undone.') }}>Undo</button>
            <button type="button" className="ibtn" aria-label="Dismiss" onClick={() => setToast('')}>×</button>
          </div>
        )}

        <main className="grid" ref={mainRef}>
          <section className="pane flowpane" aria-labelledby="flow-h" ref={flowRef}>
            <header className="pane-head">
              <div>
                <h2 id="flow-h">Data journey</h2>
                <p className="pane-sub">
                  {editing ? 'Drag people and systems to rearrange the map.' : 'Each hand-off between people and systems, one step at a time.'}
                </p>
              </div>
            </header>
            <FlowPane scenario={scenario} snapshots={snapshots} t={t}
              onMove={editing ? (id, at) => sc.edit((x) => ({
                ...x, participants: x.participants.map((p) => (p.id === id ? { ...p, at } : p)),
              }), `move-${id}`) : undefined} />
            {step ? (
              <div className="caption" aria-live="polite">
                <div className="caption-meta">
                  <span className="step-no">{idx + 1}</span>
                  <span>{names.get(step.from)}{step.from !== step.to && <> to {names.get(step.to)}</>}</span>
                  <span className="via">{viaText[step.via]}</span>
                </div>
                <p className="caption-title">{step.label}</p>
                <p className="caption-body">{step.narration}</p>
                {stepMappings.length > 0 && (
                  <details className="caption-maps no-export">
                    <summary>{stepMappings.length} field mapping{stepMappings.length > 1 ? 's' : ''} in this step</summary>
                    <ul>
                      {stepMappings.map((m) => {
                        const se = ents.get(m.source.entity), te = ents.get(m.target.entity)
                        return (
                          <li key={m.id}>
                            <span>{se ? `${names.get(se.systemId)} ${se.name}` : '?'} · {m.source.field}</span>
                            <span aria-hidden="true"> → </span>
                            <span>{te ? `${names.get(te.systemId)} ${te.name}` : '?'} · {m.target.field}</span>
                            {m.rule && <em> {m.rule}</em>}
                          </li>
                        )
                      })}
                    </ul>
                  </details>
                )}
              </div>
            ) : <div className="caption"><p className="caption-body">This scenario has no steps yet.</p></div>}
            {n > 0 && (
              <div className="no-export">
                <Transport t={t} n={n} mode={mode} speed={speed} controls={controls} steps={scenario.steps} />
              </div>
            )}
            {n > 0 && (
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
            )}
          </section>

          <SchemaPane scenario={scenario} snap={snap} lastLanded={landed - 1} mappingHints={mappingHints}
            systemId={systemId} onSystem={setPicked} follow={follow}
            onFollow={(v) => { if (!v) setPicked(systemId); setFollow(v) }} />

          <EquivalencePane scenario={scenario} snap={snap} lastLanded={landed - 1} />
        </main>
      </div>

      {editing && (
        <EditorPanel scenario={scenario} edit={sc.edit} replace={sc.replace} resetToSample={sc.resetToSample}
          undo={sc.undo} redo={sc.redo} canUndo={sc.canUndo} canRedo={sc.canRedo}
          onClose={() => setEditing(false)}
          currentStep={idx}
          // Show the chosen step's result: just after its changes land.
          onSelectStep={(i) => controls.seek(Math.min(n, Math.max(0, i) + 0.99))}
          onOpenImport={(tab, into) => openImport(tab, into)}
          schemaSystem={systemId}
          onSchemaSystem={(id) => { setFollow(false); setPicked(id) }} />
      )}

      <ImportDialog open={importing} onClose={() => setImporting(false)} scenario={scenario}
        tab={importTab} onTab={setImportTab} preferSystem={importInto}
        onImport={(next, message, focus) => {
          sc.replace(next)
          setImporting(false)
          setToast(message)
          if (focus) { setFollow(false); setPicked(focus); return }
          controls.reset()
          setFollow(true)
        }} />

      <ExportDialog open={exporting} onClose={() => setExporting(false)} n={n} secondsPerStep={STEP_SECONDS / speed}
        seek={controls.seek} name={scenario.name} scenario={scenario}
        getNode={(area) => (area === 'flow' ? flowRef.current : mainRef.current)} />
    </div>
  )
}

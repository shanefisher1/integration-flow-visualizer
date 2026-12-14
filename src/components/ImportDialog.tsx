import { useMemo, useRef, useState } from 'react'
import type { Participant, Scenario } from '../model/types'
import { ErdImport } from './ErdImport'
import { applyImport, matchParticipant, parseSequence, type ImportMode, type ParsedDiagram } from '../import/sequence'

const EXAMPLE = `sequenceDiagram
  title Order to cash
  actor Customer
  participant Shop as Web shop
  participant Hub as Integration hub
  participant ERP
  participant WMS as Warehouse system
  Customer->>Shop: Places an order
  Note over Shop: Takes payment and confirms by email
  Shop-)Hub: Order placed
  Hub->>ERP: Create sales order
  ERP->>Hub: Sales order number
  Hub->>WMS: Release shipment
  WMS->>WMS: Picks and packs
  WMS-)Hub: Shipped
  Hub->>ERP: Create invoice
  Hub->>Shop: Update order status
  Shop->>Customer: Shipping email
`

const KIND_LABEL: Record<Participant['kind'], string> = { person: 'Person', app: 'System', middleware: 'Integration hub' }

export type ImportTab = 'sequence' | 'erd'

/** The Import window: a sequence diagram for the flow, or an ERD for the schemas. */
export function ImportDialog({ open, tab, onTab, onClose, scenario, onImport, preferSystem }: {
  open: boolean
  preferSystem?: string
  tab: ImportTab
  onTab: (t: ImportTab) => void
  onClose: () => void
  scenario: Scenario
  onImport: (s: Scenario, message: string, focusSystem?: string) => void
}) {
  if (!open) return null
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal wide" role="dialog" aria-modal="true" aria-labelledby="import-h" onClick={(e) => e.stopPropagation()}>
        <h2 id="import-h">Import</h2>
        <div className="tabs" role="tablist" aria-label="What to import">
          <button type="button" role="tab" className="tab" id="itab-sequence" aria-selected={tab === 'sequence'} onClick={() => onTab('sequence')}>Sequence diagram (the flow)</button>
          <button type="button" role="tab" className="tab" id="itab-erd" aria-selected={tab === 'erd'} onClick={() => onTab('erd')}>ERD or data dictionary (the schemas)</button>
        </div>
        {tab === 'sequence'
          ? <SequenceImport scenario={scenario} onClose={onClose} onImport={onImport} />
          : <ErdImport scenario={scenario} onClose={onClose} onImport={onImport} preferSystem={preferSystem} />}
      </div>
    </div>
  )
}

/**
 * Paste or open a Mermaid or PlantUML sequence diagram, check what was understood, fix any
 * person/system guesses, then replace the flow or start a new scenario. Undo reverts it.
 */
function SequenceImport({ onClose, scenario, onImport }: {
  onClose: () => void
  scenario: Scenario
  onImport: (s: Scenario, message: string) => void
}) {
  const [text, setText] = useState('')
  const [modePick, setMode] = useState<ImportMode | null>(null)
  /** Per diagram participant: "new:<kind>" or "use:<existing participant id>". */
  const [picks, setPicks] = useState<Record<string, string>>({})
  const file = useRef<HTMLInputElement>(null)

  const parsed = useMemo((): { d?: ParsedDiagram; error?: string } => {
    if (!text.trim()) return {}
    try { return { d: parseSequence(text) } } catch (e) { return { error: (e as Error).message } }
  }, [text])
  const auto = new Map((parsed.d?.participants ?? []).map((p) => [p.id, matchParticipant(scenario, p)]))
  const autoCount = [...auto.values()].filter(Boolean).length
  // With nothing in common, a new scenario is the better default; the person can still reuse systems.
  const mode: ImportMode = modePick ?? (parsed.d && autoCount === 0 ? 'new' : 'update')
  const pickOf = (p: { id: string; kind: Participant['kind'] }) => {
    const v = picks[p.id]
    if (v && (mode === 'update' || v.startsWith('new:'))) return v
    const hit = mode === 'update' ? auto.get(p.id) : undefined
    return hit ? `use:${hit.id}` : `new:${p.kind}`
  }
  const d = parsed.d && {
    ...parsed.d,
    participants: parsed.d.participants.map((p) => {
      const v = pickOf(p)
      return v.startsWith('new:') ? { ...p, kind: v.slice(4) as Participant['kind'] } : p
    }),
  }
  const assign = Object.fromEntries((d?.participants ?? []).map((p) => {
    const v = pickOf(p)
    return [p.id, v.startsWith('use:') ? v.slice(4) : '']
  }))
  const reset = (t: string) => { setText(t); setPicks({}); setMode(null) }

  const run = () => {
    if (!d || !d.messages.length) return
    const { scenario: next, summary } = applyImport(scenario, d, mode, assign)
    const parts = [`Imported ${summary.steps} steps`]
    if (summary.added.length) parts.push(`added ${summary.added.length} new ${summary.added.length === 1 ? 'participant' : 'people and systems'}`)
    if (summary.recordsCreated) parts.push(`rebuilt ${summary.recordsCreated} record changes`)
    if (mode === 'update' && scenario.mappings.length) parts.push(`${summary.relinked} of ${scenario.mappings.length} mappings still tied to steps`)
    let msg = parts.join(', ') + '.'
    if (summary.unused.length) msg += ` Not in the diagram: ${summary.unused.join(', ')}.`
    onImport(next, `${msg} Undo reverts it.`)
    reset('')
  }

  return (
      <>
        <p className="modal-sub">Paste Mermaid or PlantUML, or open a .md, .mmd or .puml file. Each message becomes a step and each participant a person or system.</p>

        <div className="import-grid">
          <div className="import-src">
            <textarea id="import-text" className="code" value={text} spellCheck={false} aria-label="Sequence diagram source"
              placeholder={'sequenceDiagram\n  actor Buyer\n  Buyer->>CRM: Submits form\n  ...'}
              onChange={(e) => reset(e.target.value)} />
            <div className="btn-row">
              <button type="button" className="btn small" onClick={() => file.current?.click()}>Open file</button>
              <button type="button" className="btn small ghost" onClick={() => reset(EXAMPLE)}>Try an example</button>
              <input ref={file} id="import-file" type="file" hidden accept=".md,.mmd,.mermaid,.puml,.plantuml,.pu,.wsd,.txt"
                onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) reset(await f.text()) }} />
            </div>
          </div>

          <div className="import-preview" aria-live="polite">
            {!text.trim() && <p className="hint">The preview appears here once you paste a diagram.</p>}
            {parsed.error && <p className="note warn">{parsed.error}</p>}
            {d && (
              <>
                <p className="import-stat">
                  <b>{d.format === 'mermaid' ? 'Mermaid' : 'PlantUML'}</b>{d.title ? `: ${d.title}` : ''}<br />
                  {d.participants.length} participants, {d.messages.length} messages
                </p>
                <ul className="import-parts">
                  {d.participants.map((p) => {
                    const v = pickOf(p)
                    const used = v.startsWith('use:') ? scenario.participants.find((x) => `use:${x.id}` === v) : undefined
                    return (
                      <li key={p.id}>
                        <span className="ip-name">{p.name}
                          {used && <span className="ip-tag ok" title="Keeps its schema, icon and position">{auto.get(p.id)?.id === used.id ? 'Matches' : 'Uses'} {used.name}</span>}
                        </span>
                        <select id={`ik-${p.id}`} aria-label={`${p.name} is`} value={v}
                          onChange={(e) => setPicks({ ...picks, [p.id]: e.target.value })}>
                          <optgroup label="Add as">
                            {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={`new:${k}`}>New {l.toLowerCase()}</option>)}
                          </optgroup>
                          {mode === 'update' && scenario.participants.length > 0 && (
                            <optgroup label={`Same as, in ${scenario.name || 'this scenario'}`}>
                              {scenario.participants.map((x) => <option key={x.id} value={`use:${x.id}`}>{x.name}</option>)}
                            </optgroup>
                          )}
                        </select>
                      </li>
                    )
                  })}
                </ul>
                {d.warnings.length > 0 && (
                  <details className="import-warn">
                    <summary>{d.warnings.length} line{d.warnings.length > 1 ? 's' : ''} skipped</summary>
                    <ul>{d.warnings.slice(0, 20).map((w, i) => <li key={i}>{w}</li>)}</ul>
                  </details>
                )}
              </>
            )}
          </div>
        </div>

        <fieldset>
          <legend>How to import</legend>
          {d && autoCount === 0 && modePick === null && (
            <p className="hint">Nothing in this diagram matches a system in “{scenario.name}”, so it will start a new scenario.
              To reuse systems here instead, choose Replace the flow and pick them in the list above.</p>
          )}
          <label className="opt"><input type="radio" name="imode" id="imode-update" checked={mode === 'update'} onChange={() => setMode('update')} />
            <span><b>Replace the flow in this scenario</b><small>Systems with matching names keep their schemas, icons and map positions. Mappings stay, tied to the same steps where the messages match.</small></span></label>
          <label className="opt"><input type="radio" name="imode" id="imode-new" checked={mode === 'new'} onChange={() => setMode('new')} />
            <span><b>Start a new scenario</b><small>Only the diagram's people, systems and steps. Add schemas and mappings afterwards in the editor.</small></span></label>
        </fieldset>

        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn primary" disabled={!d || !d.messages.length} onClick={run}>
            Import{d?.messages.length ? ` ${d.messages.length} steps` : ''}
          </button>
        </div>
      </>
  )
}

import { useMemo } from 'react'
import type { Entity, Op, Scenario, Step, Value } from '../../model/types'
import { addStep, deleteStep, duplicateStep, moveInList, uid, updateStep } from '../../model/edit'
import { entityIndex, validate } from '../../engine/timeline'
import { G, IconButton, Select, Text } from './controls'

type Edit = (fn: (s: Scenario) => Scenario, mergeKey?: string) => void

const VIA: { value: Step['via']; label: string }[] = [
  { value: 'human', label: 'A person using a screen' },
  { value: 'api', label: 'API call' },
  { value: 'event', label: 'Event notification' },
  { value: 'batch', label: 'Scheduled batch' },
  { value: 'internal', label: 'Inside the system' },
]

interface Rec { rec: string; entity: Entity; label: string }

/** Records that exist before step i (and those created earlier within it), for picking in updates and references. */
function recordsBefore(s: Scenario, i: number, upToOp = 0): Rec[] {
  const ents = entityIndex(s)
  const out: Rec[] = []
  s.steps.forEach((st, si) => {
    if (si > i) return
    st.ops.forEach((op, oi) => {
      if (op.op !== 'create' || (si === i && oi >= upToOp)) return
      const e = ents.get(op.entity)
      if (!e) return
      const pk = e.fields.find((f) => f.key === 'pk')?.name
      const pkv = pk && typeof op.values[pk] === 'string' ? (op.values[pk] as string) : ''
      const sys = s.participants.find((p) => p.id === e.systemId)?.name ?? ''
      out.push({ rec: op.rec, entity: e, label: `${sys} ${e.name}${pkv ? ` ${pkv}` : ''}` })
    })
  })
  return out
}

export function StepsEditor({ scenario: s, edit, current, onSelect, onShowMappings, onOpenImport }: {
  scenario: Scenario; edit: Edit; current: number; onSelect: (i: number) => void; onShowMappings: (stepId: string) => void
  onOpenImport: () => void
}) {
  const issues = useMemo(() => validate(s), [s])
  const people = s.participants.map((p) => ({ value: p.id, label: p.name, group: p.kind === 'person' ? 'People' : 'Systems' }))

  return (
    <div className="ed-steps">
      {issues.length > 0 && (
        <div className="issues" role="status">
          <strong>{issues.length} thing{issues.length > 1 ? 's' : ''} to fix</strong>
          <ul>{issues.slice(0, 6).map((x, i) => <li key={i}>{x.message}</li>)}</ul>
        </div>
      )}
      <ol className="step-cards">
        {s.steps.map((st, i) => {
          const open = i === current
          const mapCount = s.mappings.filter((m) => m.stepId === st.id).length
          const from = s.participants.find((p) => p.id === st.from)?.name ?? '?'
          const to = s.participants.find((p) => p.id === st.to)?.name ?? '?'
          return (
            <li key={st.id} className={`step-card${open ? ' open' : ''}`}>
              <button type="button" className="step-head" aria-expanded={open} onClick={() => onSelect(i)}>
                <span className="step-no">{i + 1}</span>
                <span className="step-head-t"><b>{st.label || 'Untitled step'}</b><small>{from}{st.from !== st.to && ` → ${to}`}</small></span>
              </button>
              {open && (
                <div className="step-body">
                  <div className="row2">
                    <Select id={`st-from-${st.id}`} label="From" value={st.from} options={people}
                      onChange={(v) => edit((x) => updateStep(x, st.id, { from: v }))} />
                    <Select id={`st-to-${st.id}`} label="To" value={st.to} options={people}
                      onChange={(v) => edit((x) => updateStep(x, st.id, { to: v }))} />
                  </div>
                  <Select id={`st-via-${st.id}`} label="How it moves" value={st.via} options={VIA}
                    onChange={(v) => edit((x) => updateStep(x, st.id, { via: v }))} />
                  <Text id={`st-label-${st.id}`} label="Short label (shown on the map)" value={st.label}
                    onChange={(v) => edit((x) => updateStep(x, st.id, { label: v }), `label-${st.id}`)} />
                  <Text id={`st-narr-${st.id}`} label="Narration (plain English)" value={st.narration} multiline
                    onChange={(v) => edit((x) => updateStep(x, st.id, { narration: v }), `narr-${st.id}`)} />

                  <h4>Record changes</h4>
                  {st.ops.length === 0 && <p className="hint">This step changes no records. Pick what it carries below so the token shows the right color.</p>}
                  {st.ops.map((op, oi) => (
                    <OpEditor key={oi} s={s} step={st} stepIndex={i} op={op} opIndex={oi} edit={edit} />
                  ))}
                  <div className="btn-row">
                    <button type="button" className="btn small" onClick={() => edit((x) => {
                      const sysEnt = x.entities.find((e) => e.systemId === st.to) ?? x.entities[0]
                      if (!sysEnt) return x
                      const op: Op = { op: 'create', rec: uid('r'), entity: sysEnt.id, values: {} }
                      return updateStep(x, st.id, { ops: [...st.ops, op] })
                    })}>Add: create a record</button>
                    <button type="button" className="btn small" disabled={recordsBefore(s, i, st.ops.length).length === 0}
                      onClick={() => edit((x) => {
                        const recs = recordsBefore(x, i, st.ops.length)
                        const prefer = recs.filter((r) => r.entity.systemId === st.to)
                        const r = (prefer.length ? prefer : recs).at(-1)
                        if (!r) return x
                        return updateStep(x, st.id, { ops: [...st.ops, { op: 'update', rec: r.rec, values: {} }] })
                      })}>Add: update a record</button>
                  </div>

                  <fieldset className="carries">
                    <legend>Token colors when no records change</legend>
                    {s.concepts.map((c) => {
                      const on = st.carries?.includes(c.id) ?? false
                      return (
                        <label key={c.id} className="chk" style={{ ['--c' as string]: c.color }}>
                          <input type="checkbox" id={`carry-${st.id}-${c.id}`} checked={on} onChange={() => edit((x) =>
                            updateStep(x, st.id, { carries: on ? st.carries!.filter((k) => k !== c.id) : [...(st.carries ?? []), c.id] }))} />
                          {c.name}
                        </label>
                      )
                    })}
                  </fieldset>

                  <p className="hint">
                    <button type="button" className="link" onClick={() => onShowMappings(st.id)}>
                      {mapCount ? `${mapCount} field mapping${mapCount > 1 ? 's' : ''} in this step` : 'Add field mappings for this step'}
                    </button>
                  </p>

                  <div className="btn-row">
                    <IconButton label="Move step up" onClick={() => { edit((x) => ({ ...x, steps: moveInList(x.steps, i, -1) })); onSelect(i - 1) }} disabled={i === 0}>{G.up}</IconButton>
                    <IconButton label="Move step down" onClick={() => { edit((x) => ({ ...x, steps: moveInList(x.steps, i, 1) })); onSelect(i + 1) }} disabled={i === s.steps.length - 1}>{G.down}</IconButton>
                    <IconButton label="Duplicate step" onClick={() => { edit((x) => duplicateStep(x, st.id)); onSelect(i + 1) }}>{G.copy}</IconButton>
                    <button type="button" className="btn small" onClick={() => { edit((x) => addStep(x, i)); onSelect(i + 1) }}>Insert step after</button>
                    <span className="grow" />
                    <IconButton label="Delete step" danger onClick={() => { edit((x) => deleteStep(x, st.id)); onSelect(Math.max(0, i - 1)) }}>{G.del}</IconButton>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ol>
      <div className="btn-row">
        <button type="button" className="btn" onClick={() => { edit((x) => addStep(x, x.steps.length - 1)); onSelect(s.steps.length) }}>
          Add step at the end
        </button>
        <button type="button" className="btn" onClick={onOpenImport}>Import a sequence diagram</button>
      </div>
    </div>
  )
}

function OpEditor({ s, step, stepIndex, op, opIndex, edit }: {
  s: Scenario; step: Step; stepIndex: number; op: Op; opIndex: number; edit: Edit
}) {
  const ents = entityIndex(s)
  const before = recordsBefore(s, stepIndex, opIndex)
  const entity = op.op === 'create' ? ents.get(op.entity) : before.find((r) => r.rec === op.rec)?.entity
  const setOp = (next: Op | null, key?: string) => edit((x) => {
    const cur = x.steps.find((st) => st.id === step.id)!
    const ops = [...cur.ops]
    if (next) ops[opIndex] = next
    else ops.splice(opIndex, 1)
    return updateStep(x, step.id, { ops })
  }, key)
  const setVal = (field: string, v: Value | undefined) => {
    const values = { ...op.values }
    if (v === undefined || v === '') delete values[field]
    else values[field] = v
    setOp({ ...op, values } as Op, typeof v === 'string' ? `op-${step.id}-${opIndex}-${field}` : undefined)
  }
  const entOptions = s.entities.map((e) => ({
    value: e.id, label: `${s.participants.find((p) => p.id === e.systemId)?.name ?? ''}: ${e.name}`,
    group: s.participants.find((p) => p.id === e.systemId)?.name ?? '',
  }))

  return (
    <div className="op">
      <div className="op-head">
        {op.op === 'create' ? (
          <Select id={`op-ent-${step.id}-${opIndex}`} label="Create a new" value={op.entity} options={entOptions}
            onChange={(v) => setOp({ ...op, entity: v, values: {} })} />
        ) : (
          <Select id={`op-rec-${step.id}-${opIndex}`} label="Update" value={op.rec}
            options={[...(before.some((r) => r.rec === op.rec) ? [] : [{ value: op.rec, label: '(missing record)' }]),
              ...before.map((r) => ({ value: r.rec, label: r.label, group: s.participants.find((p) => p.id === r.entity.systemId)?.name }))]}
            onChange={(v) => setOp({ ...op, rec: v, values: {} })} />
        )}
        <IconButton label="Remove this change" danger onClick={() => setOp(null)}>{G.del}</IconButton>
      </div>
      {entity ? (
        <div className="op-fields">
          {entity.fields.map((f) => {
            const v = op.values[f.name]
            const fid = `op-${step.id}-${opIndex}-${f.name}`
            if ((f.key === 'fk' || f.key === 'xref') && f.ref) {
              const choices = before.filter((r) => r.entity.id === f.ref)
              const cur = v && typeof v !== 'string' ? v.ref : ''
              return (
                <label key={f.name} className="opf" htmlFor={fid}>
                  <span>{f.name}<em>{f.key === 'xref' ? 'link' : 'ref'}</em></span>
                  <select id={fid} value={cur} onChange={(e) => setVal(f.name, e.target.value ? { ref: e.target.value } : undefined)}>
                    <option value="">{op.op === 'update' ? 'Unchanged' : 'Empty'}</option>
                    {choices.map((r) => <option key={r.rec} value={r.rec}>{r.label}</option>)}
                  </select>
                </label>
              )
            }
            return (
              <label key={f.name} className="opf" htmlFor={fid}>
                <span>{f.name}{f.key === 'pk' && <em>key</em>}</span>
                <input id={fid} type="text" value={typeof v === 'string' ? v : ''}
                  placeholder={op.op === 'update' ? 'Unchanged' : 'Empty'} onChange={(e) => setVal(f.name, e.target.value)} />
              </label>
            )
          })}
        </div>
      ) : <p className="hint">Pick a record to edit its values.</p>}
    </div>
  )
}

import { useRef, useState } from 'react'
import type { Entity, Mapping, Participant, Scenario } from '../../model/types'
import {
  addConcept, addEntity, addField, addParticipant, deleteConcept, deleteEntity, deleteField, deleteParticipant,
  moveInList, renameField, suggestMappings, uid, updateEntity, updateField,
} from '../../model/edit'
import { normalize } from '../../model/useScenario'
import { participantIcon } from '../FlowPane'
import { saveFile } from '../../export/exporter'
import { CommitText, G, IconButton, IconPicker, Select, Text } from './controls'

type Edit = (fn: (s: Scenario) => Scenario, mergeKey?: string) => void
const sysName = (s: Scenario, id: string) => s.participants.find((p) => p.id === id)?.name ?? id

// ---------- Systems and people ----------

const KINDS: { value: Participant['kind']; label: string }[] = [
  { value: 'person', label: 'Person' }, { value: 'app', label: 'System' }, { value: 'middleware', label: 'Integration hub' },
]

export function SystemsEditor({ scenario: s, edit }: { scenario: Scenario; edit: Edit }) {
  const upd = (id: string, patch: Partial<Participant>, key?: string) =>
    edit((x) => ({ ...x, participants: x.participants.map((p) => (p.id === id ? { ...p, ...patch } : p)) }), key)
  return (
    <div>
      <p className="hint">Drag people and systems on the map to move them. Deleting one also deletes its entities and the steps it takes part in. Undo brings them back.</p>
      <ul className="rows">
        {s.participants.map((p) => (
          <li key={p.id} className="prow">
            <IconPicker id={`pi-${p.id}`} value={p.icon} fallback={participantIcon({ ...p, icon: undefined })}
              onChange={(v) => upd(p.id, { icon: v })} />
            <div className="prow-f">
              <Text id={`pn-${p.id}`} label="Name" value={p.name} onChange={(v) => upd(p.id, { name: v }, `pn-${p.id}`)} />
              <div className="row2">
                <Text id={`pd-${p.id}`} label="Detail" value={p.detail ?? ''} placeholder="e.g. Salesforce"
                  onChange={(v) => upd(p.id, { detail: v }, `pd-${p.id}`)} />
                <Select id={`pk-${p.id}`} label="Kind" value={p.kind} options={KINDS} onChange={(v) => upd(p.id, { kind: v })} />
              </div>
            </div>
            <IconButton label={`Delete ${p.name}`} danger onClick={() => edit((x) => deleteParticipant(x, p.id))}>{G.del}</IconButton>
          </li>
        ))}
      </ul>
      <div className="btn-row">
        <button type="button" className="btn small" onClick={() => edit((x) => addParticipant(x, 'app'))}>Add system</button>
        <button type="button" className="btn small" onClick={() => edit((x) => addParticipant(x, 'person'))}>Add person</button>
        <button type="button" className="btn small" onClick={() => edit((x) => addParticipant(x, 'middleware'))}>Add integration hub</button>
      </div>
    </div>
  )
}

// ---------- Schemas ----------

const TYPES = ['string', 'number', 'currency', 'date', 'datetime', 'boolean', 'email', 'phone', 'picklist', 'id', 'text']
const KEYS = [
  { value: '', label: 'Plain field' }, { value: 'pk', label: 'Primary key' },
  { value: 'fk', label: 'Points to (same system)' }, { value: 'xref', label: 'Id from another system' },
]

export function SchemaEditor({ scenario: s, edit, systemId, onSystem, onOpenImport }: {
  scenario: Scenario; edit: Edit; systemId: string; onSystem: (id: string) => void; onOpenImport: (into: string) => void
}) {
  const systems = s.participants.filter((p) => p.kind !== 'person')
  const sys = systems.find((p) => p.id === systemId) ?? systems[0]
  if (!sys) return <p className="hint">Add a system first.</p>
  const ents = s.entities.filter((e) => e.systemId === sys.id)
  const conceptOpts = [{ value: '', label: 'None' }, ...s.concepts.map((c) => ({ value: c.id, label: c.name }))]

  return (
    <div>
      <Select id="schema-sys" label="System" value={sys.id} options={systems.map((p) => ({ value: p.id, label: p.name }))} onChange={onSystem} />
      {sys.kind === 'middleware' && <p className="hint">Integration hubs usually store nothing, but you can model staging tables here.</p>}
      {ents.map((e) => <EntityEditor key={e.id} s={s} e={e} edit={edit} conceptOpts={conceptOpts} />)}
      <div className="btn-row">
        <button type="button" className="btn small" onClick={() => edit((x) => addEntity(x, sys.id))}>Add entity to {sys.name}</button>
        <button type="button" className="btn small" onClick={() => onOpenImport(sys.id)}>Import an ERD</button>
      </div>
    </div>
  )
}

function EntityEditor({ s, e, edit, conceptOpts }: {
  s: Scenario; e: Entity; edit: Edit; conceptOpts: { value: string; label: string }[]
}) {
  const concept = s.concepts.find((c) => c.id === e.conceptId)
  const refOpts = (key: string | undefined) => s.entities
    .filter((x) => x.id !== e.id && (key === 'fk' ? x.systemId === e.systemId : x.systemId !== e.systemId))
    .map((x) => ({ value: x.id, label: x.name, group: key === 'xref' ? sysName(s, x.systemId) : undefined }))

  return (
    <section className="ent-ed" style={{ ['--c' as string]: concept?.color ?? 'var(--muted)' }}>
      <div className="ent-ed-head">
        <IconPicker id={`ei-${e.id}`} value={e.icon} fallback={concept?.icon ?? 'box'} color={concept?.color}
          onChange={(v) => edit((x) => updateEntity(x, e.id, { icon: v }))} />
        <CommitText id={`en-${e.id}`} ariaLabel="Entity name" value={e.name} onCommit={(v) => edit((x) => updateEntity(x, e.id, { name: v }))} />
        <Select id={`ec-${e.id}`} ariaLabel="Concept" value={e.conceptId ?? ''} options={conceptOpts}
          onChange={(v) => edit((x) => updateEntity(x, e.id, { conceptId: v || undefined }))} />
        <IconButton label={`Delete ${e.name}`} danger onClick={() => edit((x) => deleteEntity(x, e.id))}>{G.del}</IconButton>
      </div>
      <div className="fields-ed">
        {e.fields.map((f, i) => (
          <div key={f.name} className="fr">
            <CommitText id={`fn-${e.id}-${i}`} ariaLabel="Field name" value={f.name}
              onCommit={(v) => edit((x) => renameField(x, e.id, f.name, v))} />
            <Select id={`ft-${e.id}-${i}`} ariaLabel="Type" value={f.type ?? 'string'}
              options={[...new Set([...TYPES, f.type ?? 'string'])].map((t) => ({ value: t, label: t }))}
              onChange={(v) => edit((x) => updateField(x, e.id, f.name, { type: v === 'string' ? undefined : v }))} />
            <Select id={`fk-${e.id}-${i}`} ariaLabel="Key" value={f.key ?? ''} options={KEYS}
              onChange={(v) => edit((x) => updateField(x, e.id, f.name, {
                key: (v || undefined) as 'pk' | 'fk' | 'xref' | undefined,
                ref: v === 'fk' || v === 'xref' ? refOpts(v)[0]?.value : undefined,
              }))} />
            {f.key === 'fk' || f.key === 'xref' ? (
              <Select id={`fr-${e.id}-${i}`} ariaLabel="Points to" value={f.ref ?? ''}
                options={[{ value: '', label: 'Choose' }, ...refOpts(f.key)]}
                onChange={(v) => edit((x) => updateField(x, e.id, f.name, { ref: v || undefined }))} />
            ) : <span />}
            <div className="fr-act">
              <IconButton label="Move field up" disabled={i === 0}
                onClick={() => edit((x) => updateEntity(x, e.id, { fields: moveInList(e.fields, i, -1) }))}>{G.up}</IconButton>
              <IconButton label={`Delete field ${f.name}`} danger onClick={() => edit((x) => deleteField(x, e.id, f.name))}>{G.del}</IconButton>
            </div>
          </div>
        ))}
      </div>
      <button type="button" className="btn small" onClick={() => edit((x) => addField(x, e.id))}>Add field</button>
    </section>
  )
}

// ---------- Mappings ----------

export function MappingsEditor({ scenario: s, edit, stepFilter, onStepFilter }: {
  scenario: Scenario; edit: Edit; stepFilter: string; onStepFilter: (v: string) => void
}) {
  const [note, setNote] = useState('')
  const entOpts = s.entities.map((e) => ({ value: e.id, label: `${sysName(s, e.systemId)}: ${e.name}`, group: sysName(s, e.systemId) }))
  const fieldOpts = (entityId: string) => (s.entities.find((e) => e.id === entityId)?.fields ?? []).map((f) => ({ value: f.name, label: f.name }))
  const stepOpts = [{ value: '', label: 'No step' }, ...s.steps.map((st, i) => ({ value: st.id, label: `${i + 1}. ${st.label}` }))]
  const shown = s.mappings.filter((m) => stepFilter === 'all' || (stepFilter === 'none' ? !m.stepId : m.stepId === stepFilter))
  const upd = (id: string, patch: Partial<Mapping>, key?: string) =>
    edit((x) => ({ ...x, mappings: x.mappings.map((m) => (m.id === id ? { ...m, ...patch } : m)) }), key)
  const firstField = (entityId: string) => s.entities.find((e) => e.id === entityId)?.fields[0]?.name ?? ''

  const add = () => {
    const st = s.steps.find((x) => x.id === stepFilter)
    const target = s.entities.find((e) => e.systemId === st?.to) ?? s.entities[0]
    const source = s.entities.find((e) => e.systemId === st?.from && e.id !== target?.id) ?? s.entities.find((e) => e.id !== target?.id) ?? target
    if (!source || !target) return
    edit((x) => ({
      ...x,
      mappings: [...x.mappings, {
        id: uid('m'), stepId: st?.id,
        source: { entity: source.id, field: firstField(source.id) }, target: { entity: target.id, field: firstField(target.id) },
      }],
    }))
  }

  return (
    <div>
      <div className="btn-row">
        <Select id="map-filter" label="Show" value={stepFilter} onChange={onStepFilter}
          options={[{ value: 'all', label: `All mappings (${s.mappings.length})` }, { value: 'none', label: 'Not tied to a step' },
            ...s.steps.map((st, i) => ({ value: st.id, label: `Step ${i + 1}: ${st.label}` }))]} />
      </div>
      <ul className="rows maps">
        {shown.map((m) => (
          <li key={m.id} className="mrow">
            <div className="mends">
              <div className="mend">
                <span className="mlabel">Source</span>
                <Select id={`ms-e-${m.id}`} ariaLabel="Source entity" value={m.source.entity} options={entOpts}
                  onChange={(v) => upd(m.id, { source: { entity: v, field: firstField(v) } })} />
                <Select id={`ms-f-${m.id}`} ariaLabel="Source field" value={m.source.field} options={fieldOpts(m.source.entity)}
                  onChange={(v) => upd(m.id, { source: { ...m.source, field: v } })} />
              </div>
              <IconButton label="Swap source and target" onClick={() => upd(m.id, { source: m.target, target: m.source })}>{G.swap}</IconButton>
              <div className="mend">
                <span className="mlabel">Target</span>
                <Select id={`mt-e-${m.id}`} ariaLabel="Target entity" value={m.target.entity} options={entOpts}
                  onChange={(v) => upd(m.id, { target: { entity: v, field: firstField(v) } })} />
                <Select id={`mt-f-${m.id}`} ariaLabel="Target field" value={m.target.field} options={fieldOpts(m.target.entity)}
                  onChange={(v) => upd(m.id, { target: { ...m.target, field: v } })} />
              </div>
            </div>
            <div className="row2">
              <Text id={`mr-${m.id}`} label="Transformation" value={m.rule ?? ''} placeholder="Copy as is"
                onChange={(v) => upd(m.id, { rule: v || undefined }, `mr-${m.id}`)} />
              <Select id={`mst-${m.id}`} label="Step" value={m.stepId ?? ''} options={stepOpts}
                onChange={(v) => upd(m.id, { stepId: v || undefined })} />
            </div>
            <IconButton label="Delete mapping" danger onClick={() => edit((x) => ({ ...x, mappings: x.mappings.filter((y) => y.id !== m.id) }))}>{G.del}</IconButton>
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p className="hint">No mappings here yet.</p>}
      <div className="btn-row">
        <button type="button" className="btn small" onClick={add}>Add mapping</button>
        <button type="button" className="btn small" onClick={() => {
          const found = suggestMappings(s)
          if (found.length) edit((x) => ({ ...x, mappings: [...x.mappings, ...found] }))
          setNote(found.length
            ? `Added ${found.length} suggested mapping${found.length > 1 ? 's' : ''} between same-concept entities with matching field names. Review them and assign steps.`
            : 'No new matches found by field name.')
        }}>Suggest by matching names</button>
      </div>
      {note && <p className="hint" role="status">{note}</p>}
    </div>
  )
}

// ---------- Concepts ----------

export function ConceptsEditor({ scenario: s, edit }: { scenario: Scenario; edit: Edit }) {
  const upd = (id: string, patch: Partial<Scenario['concepts'][number]>, key?: string) =>
    edit((x) => ({ ...x, concepts: x.concepts.map((c) => (c.id === id ? { ...c, ...patch } : c)) }), key)
  return (
    <div>
      <p className="hint">A concept ties entities that mean the same thing in different systems. They share its color and, unless you pick another, its icon.</p>
      <ul className="rows">
        {s.concepts.map((c) => {
          const used = s.entities.filter((e) => e.conceptId === c.id).length
          return (
            <li key={c.id} className="prow">
              <IconPicker id={`ci-${c.id}`} value={c.icon} fallback="box" color={c.color} onChange={(v) => upd(c.id, { icon: v ?? 'box' })} />
              <div className="prow-f">
                <div className="row2">
                  <Text id={`cn-${c.id}`} label="Name" value={c.name} onChange={(v) => upd(c.id, { name: v }, `cn-${c.id}`)} />
                  <label className="fld" htmlFor={`cc-${c.id}`}><span>Color</span>
                    <input id={`cc-${c.id}`} type="color" value={c.color} onChange={(e) => upd(c.id, { color: e.target.value }, `cc-${c.id}`)} /></label>
                </div>
                <Text id={`cd-${c.id}`} label="Description" value={c.description ?? ''}
                  onChange={(v) => upd(c.id, { description: v }, `cd-${c.id}`)} />
                <small className="hint">Used by {used} entit{used === 1 ? 'y' : 'ies'}</small>
              </div>
              <IconButton label={`Delete ${c.name}`} danger onClick={() => edit((x) => deleteConcept(x, c.id))}>{G.del}</IconButton>
            </li>
          )
        })}
      </ul>
      <button type="button" className="btn small" onClick={() => edit(addConcept)}>Add concept</button>
    </div>
  )
}

// ---------- Scenario file ----------

export function ScenarioEditor({ scenario: s, edit, replace, resetToSample }: {
  scenario: Scenario; edit: Edit; replace: (s: Scenario) => void; resetToSample: () => void
}) {
  const file = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')
  const [confirmReset, setConfirmReset] = useState(false)
  const slug = s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'scenario'
  return (
    <div>
      <Text id="sc-name" label="Scenario name" value={s.name} onChange={(v) => edit((x) => ({ ...x, name: v }), 'sc-name')} />
      <Text id="sc-sum" label="Summary" value={s.summary} multiline onChange={(v) => edit((x) => ({ ...x, summary: v }), 'sc-sum')} />
      <p className="hint">Your edits are saved in this browser automatically. Save a file to keep a copy, share it, or move it to another computer.</p>
      <div className="btn-row">
        <button type="button" className="btn small" onClick={() => saveFile(new Blob([JSON.stringify(s, null, 2)]), `${slug}.json`)
          .then(() => setMsg('Saved.')).catch((e) => setMsg(e?.code === 'declined' ? 'Save declined.' : 'Could not save the file.'))}>
          Save scenario file
        </button>
        <button type="button" className="btn small" onClick={() => file.current?.click()}>Open scenario file</button>
        <input ref={file} id="sc-file" type="file" accept=".json,application/json" hidden onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          try {
            replace(normalize(JSON.parse(await f.text())))
            setMsg(`Opened ${f.name}. Undo returns to what you had.`)
          } catch (err) {
            setMsg(err instanceof Error ? err.message : 'That file could not be read.')
          }
        }} />
      </div>
      <div className="btn-row">
        {confirmReset ? (
          <>
            <span className="hint">Replace everything with the sample scenario?</span>
            <button type="button" className="btn small danger" onClick={() => { resetToSample(); setConfirmReset(false); setMsg('Reset to the sample. Undo brings your version back.') }}>Reset</button>
            <button type="button" className="btn small" onClick={() => setConfirmReset(false)}>Keep mine</button>
          </>
        ) : <button type="button" className="btn small" onClick={() => setConfirmReset(true)}>Reset to the sample scenario</button>}
      </div>
      {msg && <p className="hint" role="status">{msg}</p>}
    </div>
  )
}

import type { Entity, Field, Mapping, Op, Participant, Scenario, Step, Value } from './types'

/** Short random id for new items. */
export const uid = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 8)}`

/** The entity each record belongs to, from the steps that create them. */
export function recordEntities(s: Scenario): Map<string, string> {
  const m = new Map<string, string>()
  for (const st of s.steps) for (const op of st.ops) if (op.op === 'create') m.set(op.rec, op.entity)
  return m
}

const mapOps = (s: Scenario, fn: (op: Op) => Op | null): Scenario => ({
  ...s,
  steps: s.steps.map((st) => ({ ...st, ops: st.ops.map(fn).filter((o): o is Op => o !== null) })),
})

const withoutKeys = (values: Record<string, Value>, drop: (k: string, v: Value) => boolean) =>
  Object.fromEntries(Object.entries(values).filter(([k, v]) => !drop(k, v)))

// ---------- Participants ----------

/** A free spot on the flow map for a new participant. */
export function freeSpot(s: Scenario, kind: Participant['kind']): [number, number] {
  const taken = s.participants.map((p) => p.at)
  const xs = kind === 'person' ? [90] : [350, 620, 890, 220, 480, 750]
  const ys = [120, 280, 440, 200, 360]
  for (const x of xs) for (const y of ys) {
    if (taken.every(([tx, ty]) => Math.abs(tx - x) > 150 || Math.abs(ty - y) > 110)) return [x, y]
  }
  // The map is full: take the spot furthest from everything, so tiles at least don't stack.
  let best: [number, number] = [500, 280], bestGap = -1
  for (let x = kind === 'person' ? 90 : 220; x <= (kind === 'person' ? 90 : 900); x += 35) {
    for (let y = 60; y <= 500; y += 20) {
      const gap = Math.min(...taken.map(([tx, ty]) => Math.max(Math.abs(tx - x) / 150, Math.abs(ty - y) / 110)), 99)
      if (gap > bestGap) { bestGap = gap; best = [x, y] }
    }
  }
  return best
}

export function addParticipant(s: Scenario, kind: Participant['kind']): Scenario {
  const name = kind === 'person' ? 'New person' : kind === 'middleware' ? 'New hub' : 'New system'
  const p: Participant = { id: uid(kind === 'person' ? 'p' : 'sys'), name, detail: '', kind, at: freeSpot(s, kind) }
  return { ...s, participants: [...s.participants, p] }
}

/** Removes a participant with its entities and every step it sends or receives. */
export function deleteParticipant(s: Scenario, id: string): Scenario {
  let out: Scenario = s
  for (const e of s.entities.filter((e) => e.systemId === id)) out = deleteEntity(out, e.id)
  const gone = new Set(out.steps.filter((st) => st.from === id || st.to === id).map((st) => st.id))
  return {
    ...out,
    participants: out.participants.filter((p) => p.id !== id),
    steps: out.steps.filter((st) => !gone.has(st.id)),
    mappings: out.mappings.map((m) => (m.stepId && gone.has(m.stepId) ? { ...m, stepId: undefined } : m)),
  }
}

// ---------- Entities and fields ----------

export function addEntity(s: Scenario, systemId: string): Scenario {
  const used = new Set(s.entities.filter((e) => e.systemId === systemId).map((e) => e.pos.join(',')))
  let pos: [number, number] = [0, 0]
  for (let i = 0; i < 30; i++) {
    const c: [number, number] = [i % 3, Math.floor(i / 3)]
    if (!used.has(c.join(','))) { pos = c; break }
  }
  const e: Entity = {
    id: `${systemId}.${uid('e')}`, systemId, name: 'New entity', pos,
    fields: [{ name: 'Id', key: 'pk' }],
  }
  return { ...s, entities: [...s.entities, e] }
}

/** Removes an entity, the changes that create or update its records, references to them, and its mappings. */
export function deleteEntity(s: Scenario, id: string): Scenario {
  const recs = recordEntities(s)
  const dead = new Set([...recs].filter(([, e]) => e === id).map(([r]) => r))
  const out = mapOps(s, (op) => {
    if (op.op === 'create' ? op.entity === id : dead.has(op.rec)) return null
    return { ...op, values: withoutKeys(op.values, (_, v) => typeof v !== 'string' && dead.has(v.ref)) }
  })
  return {
    ...out,
    entities: out.entities
      .filter((e) => e.id !== id)
      .map((e) => ({ ...e, fields: e.fields.map((f) => (f.ref === id ? { ...f, ref: undefined } : f)) })),
    mappings: out.mappings.filter((m) => m.source.entity !== id && m.target.entity !== id),
  }
}

export function updateEntity(s: Scenario, id: string, patch: Partial<Entity>): Scenario {
  return { ...s, entities: s.entities.map((e) => (e.id === id ? { ...e, ...patch } : e)) }
}

export function addField(s: Scenario, entityId: string): Scenario {
  const e = s.entities.find((x) => x.id === entityId)!
  let name = 'New field'
  for (let i = 2; e.fields.some((f) => f.name === name); i++) name = `New field ${i}`
  return updateEntity(s, entityId, { fields: [...e.fields, { name }] })
}

/** Renames a field everywhere: the schema, record values in steps, and mappings. */
export function renameField(s: Scenario, entityId: string, from: string, to: string): Scenario {
  const e = s.entities.find((x) => x.id === entityId)
  if (!e || from === to || !to.trim() || e.fields.some((f) => f.name === to)) return s
  const recs = recordEntities(s)
  const out = mapOps(s, (op) => {
    const ent = op.op === 'create' ? op.entity : recs.get(op.rec)
    if (ent !== entityId || !(from in op.values)) return op
    return { ...op, values: Object.fromEntries(Object.entries(op.values).map(([k, v]) => [k === from ? to : k, v])) }
  })
  const fix = (end: Mapping['source']) => (end.entity === entityId && end.field === from ? { ...end, field: to } : end)
  return {
    ...updateEntity(out, entityId, { fields: e.fields.map((f) => (f.name === from ? { ...f, name: to } : f)) }),
    mappings: out.mappings.map((m) => ({ ...m, source: fix(m.source), target: fix(m.target) })),
  }
}

export function updateField(s: Scenario, entityId: string, name: string, patch: Partial<Field>): Scenario {
  const e = s.entities.find((x) => x.id === entityId)!
  return updateEntity(s, entityId, { fields: e.fields.map((f) => (f.name === name ? { ...f, ...patch } : f)) })
}

export function deleteField(s: Scenario, entityId: string, name: string): Scenario {
  const e = s.entities.find((x) => x.id === entityId)!
  const recs = recordEntities(s)
  const out = mapOps(s, (op) => {
    const ent = op.op === 'create' ? op.entity : recs.get(op.rec)
    return ent === entityId ? { ...op, values: withoutKeys(op.values, (k) => k === name) } : op
  })
  const hit = (end: Mapping['source']) => end.entity === entityId && end.field === name
  return {
    ...updateEntity(out, entityId, { fields: e.fields.filter((f) => f.name !== name) }),
    mappings: out.mappings.filter((m) => !hit(m.source) && !hit(m.target)),
  }
}

export function moveInList<T>(list: T[], index: number, dir: -1 | 1): T[] {
  const j = index + dir
  if (j < 0 || j >= list.length) return list
  const out = [...list]
  ;[out[index], out[j]] = [out[j], out[index]]
  return out
}

// ---------- Steps ----------

export function addStep(s: Scenario, afterIndex: number): Scenario {
  const prev = s.steps[afterIndex]
  const sys = s.participants.filter((p) => p.kind !== 'person')
  const st: Step = {
    id: uid('s'),
    from: prev?.to ?? sys[0]?.id ?? s.participants[0]?.id ?? '',
    to: sys.find((p) => p.id !== prev?.to)?.id ?? s.participants[0]?.id ?? '',
    via: 'api', label: 'New step', narration: '', ops: [],
  }
  const steps = [...s.steps]
  steps.splice(afterIndex + 1, 0, st)
  return { ...s, steps }
}

export function updateStep(s: Scenario, id: string, patch: Partial<Step>): Scenario {
  return { ...s, steps: s.steps.map((st) => (st.id === id ? { ...st, ...patch } : st)) }
}

export function deleteStep(s: Scenario, id: string): Scenario {
  return {
    ...s,
    steps: s.steps.filter((st) => st.id !== id),
    mappings: s.mappings.map((m) => (m.stepId === id ? { ...m, stepId: undefined } : m)),
  }
}

export function duplicateStep(s: Scenario, id: string): Scenario {
  const i = s.steps.findIndex((st) => st.id === id)
  if (i < 0) return s
  // A copy can't create the same records again, so creates become updates of the originals.
  const src = s.steps[i]
  const copy: Step = {
    ...src, id: uid('s'), label: `${src.label} (copy)`,
    ops: src.ops.map((op) => (op.op === 'create' ? { op: 'update', rec: op.rec, values: { ...op.values } } : { ...op, values: { ...op.values } })),
  }
  const steps = [...s.steps]
  steps.splice(i + 1, 0, copy)
  return { ...s, steps }
}

// ---------- Concepts ----------

const PALETTE = ['#0e9384', '#2f6fde', '#d98a06', '#c8371e', '#7a5af5', '#3d8b2f', '#d6336c', '#5c6b7a']

export function addConcept(s: Scenario): Scenario {
  const color = PALETTE.find((c) => !s.concepts.some((x) => x.color === c)) ?? PALETTE[s.concepts.length % PALETTE.length]
  return { ...s, concepts: [...s.concepts, { id: uid('c'), name: 'New concept', color, icon: 'order' }] }
}

export function deleteConcept(s: Scenario, id: string): Scenario {
  return {
    ...s,
    concepts: s.concepts.filter((c) => c.id !== id),
    entities: s.entities.map((e) => (e.conceptId === id ? { ...e, conceptId: undefined } : e)),
    steps: s.steps.map((st) => (st.carries?.includes(id) ? { ...st, carries: st.carries.filter((c) => c !== id) } : st)),
  }
}

// ---------- Mappings ----------

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Proposes mappings between same-concept entities in different systems whose field names match,
 * skipping any pair already mapped. A starting point to review, not a final answer.
 */
export function suggestMappings(s: Scenario): Mapping[] {
  const have = new Set(s.mappings.map((m) => `${m.source.entity}.${m.source.field}>${m.target.entity}.${m.target.field}`))
  const out: Mapping[] = []
  for (const a of s.entities) for (const b of s.entities) {
    if (a === b || !a.conceptId || a.conceptId !== b.conceptId || a.systemId === b.systemId) continue
    for (const fa of a.fields) {
      if (fa.key === 'pk' || fa.key === 'xref' || fa.key === 'fk') continue
      const fb = b.fields.find((f) => !f.key && norm(f.name) === norm(fa.name))
      if (!fb) continue
      const k = `${a.id}.${fa.name}>${b.id}.${fb.name}`
      const back = `${b.id}.${fb.name}>${a.id}.${fa.name}`
      if (have.has(k) || have.has(back)) continue
      have.add(k)
      out.push({ id: uid('m'), source: { entity: a.id, field: fa.name }, target: { entity: b.id, field: fb.name } })
    }
  }
  return out
}

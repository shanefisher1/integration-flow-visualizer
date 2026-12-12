import type { Entity, Scenario, Step, Value } from '../model/types'

/**
 * Time model. Playback time t runs from 0 to steps.length. Step i occupies [i, i + 1):
 * its message travels during the first LAND of that interval, and its record changes
 * land at i + LAND. The rest of the interval lets the audience see the result.
 */
export const LAND = 0.6

export interface RecordState {
  rec: string
  entity: string
  values: Record<string, Value>
  /** Index of the step that created the record. */
  created: number
  /** For each field, the index of the step that last set it. */
  changedAt: Record<string, number>
}

/** World state after some number of steps have landed: record id to record. */
export type Snapshot = Map<string, RecordState>

/**
 * Replay steps and return one snapshot per landed count: snapshots[k] is the state after k steps.
 * Changes that can't apply (such as updating a record that doesn't exist yet) are skipped, so a
 * scenario stays playable while it is being edited; validate() reports them.
 */
export function buildSnapshots(steps: Step[]): Snapshot[] {
  const out: Snapshot[] = [new Map()]
  let cur: Snapshot = new Map()
  steps.forEach((step, i) => {
    const next: Snapshot = new Map(cur)
    for (const op of step.ops) {
      if (op.op === 'create') {
        if (next.has(op.rec)) continue
        next.set(op.rec, {
          rec: op.rec,
          entity: op.entity,
          values: { ...op.values },
          created: i,
          changedAt: Object.fromEntries(Object.keys(op.values).map((f) => [f, i])),
        })
      } else {
        const prev = next.get(op.rec)
        if (!prev) continue
        next.set(op.rec, {
          ...prev,
          values: { ...prev.values, ...op.values },
          changedAt: { ...prev.changedAt, ...Object.fromEntries(Object.keys(op.values).map((f) => [f, i])) },
        })
      }
    }
    out.push(next)
    cur = next
  })
  return out
}

export const clampTime = (t: number, n: number) => Math.min(Math.max(t, 0), n)

/** How many steps have landed at time t. */
export function landedCount(t: number, n: number): number {
  if (t >= n) return n
  return Math.min(n, Math.max(0, Math.floor(t - LAND + 1e-9) + 1))
}

/** The step being shown at time t (the last one once playback reaches the end). */
export function currentStepIndex(t: number, n: number): number {
  return Math.min(n - 1, Math.max(0, Math.floor(t)))
}

/** Travel progress of the current step's message, from 0 (leaving) to 1 (arrived). */
export function travelProgress(t: number, n: number): number {
  if (t >= n) return 1
  const frac = t - Math.floor(t)
  return Math.min(1, frac / LAND)
}

/** Concepts a step carries: those of the entities it touches, else its declared carries. */
export function stepConcepts(step: Step, scenario: Scenario, snap: Snapshot): string[] {
  const byId = entityIndex(scenario)
  const ids = new Set<string>()
  for (const op of step.ops) {
    const entityId = op.op === 'create' ? op.entity : snap.get(op.rec)?.entity
    const c = entityId ? byId.get(entityId)?.conceptId : undefined
    if (c) ids.add(c)
  }
  for (const c of step.carries ?? []) ids.add(c)
  return [...ids]
}

const indexCache = new WeakMap<Scenario, Map<string, Entity>>()
export function entityIndex(s: Scenario): Map<string, Entity> {
  let m = indexCache.get(s)
  if (!m) {
    m = new Map(s.entities.map((e) => [e.id, e]))
    indexCache.set(s, m)
  }
  return m
}

/** Display text for a value: references show the referenced record's primary key value. */
export function displayValue(v: Value | undefined, snap: Snapshot, s: Scenario): string {
  if (v === undefined) return ''
  if (typeof v === 'string') return v
  const target = snap.get(v.ref)
  if (!target) return '(pending)'
  return primaryKeyValue(target, s)
}

export function primaryKeyValue(r: RecordState, s: Scenario): string {
  const ent = entityIndex(s).get(r.entity)
  const pk = ent?.fields.find((f) => f.key === 'pk')?.name
  const v = pk ? r.values[pk] : undefined
  return typeof v === 'string' ? v : r.rec
}

export interface Tie {
  /** Records that represent the same thing in different systems. */
  a: string
  b: string
  /** True when one record stores the other's id, so the systems can find each other. */
  linked: boolean
}

/**
 * For each concept, which records represent it in which systems, and which pairs of
 * records across systems are tied by a stored id.
 */
export function equivalence(s: Scenario, snap: Snapshot) {
  const ents = entityIndex(s)
  const xrefPairs = new Set<string>()
  for (const r of snap.values()) {
    const ent = ents.get(r.entity)
    for (const f of ent?.fields ?? []) {
      const v = r.values[f.name]
      if (f.key === 'xref' && v && typeof v !== 'string' && snap.has(v.ref)) {
        xrefPairs.add([r.rec, v.ref].sort().join('|'))
      }
    }
  }
  return s.concepts.map((c) => {
    const records = [...snap.values()].filter((r) => ents.get(r.entity)?.conceptId === c.id)
    const systems = new Set(records.map((r) => ents.get(r.entity)!.systemId))
    const ties: Tie[] = []
    for (let i = 0; i < records.length; i++)
      for (let j = i + 1; j < records.length; j++) {
        const a = records[i], b = records[j]
        if (ents.get(a.entity)!.systemId === ents.get(b.entity)!.systemId) continue
        ties.push({ a: a.rec, b: b.rec, linked: xrefPairs.has([a.rec, b.rec].sort().join('|')) })
      }
    return { concept: c, records, systemCount: systems.size, ties }
  })
}

export interface Issue {
  stepId?: string
  message: string
}

/** Problems that make part of a scenario unplayable or an export incomplete. */
export function validate(s: Scenario): Issue[] {
  const issues: Issue[] = []
  const ents = entityIndex(s)
  const parts = new Set(s.participants.map((p) => p.id))
  const live = new Map<string, string>() // record id to entity id
  s.steps.forEach((step, i) => {
    const at = `Step ${i + 1}`
    if (!parts.has(step.from) || !parts.has(step.to)) issues.push({ stepId: step.id, message: `${at} has a missing sender or receiver.` })
    const createdHere = new Map<string, string>()
    for (const op of step.ops) {
      const entityId = op.op === 'create' ? op.entity : live.get(op.rec) ?? createdHere.get(op.rec)
      const ent = entityId ? ents.get(entityId) : undefined
      if (op.op === 'create') {
        if (!ent) issues.push({ stepId: step.id, message: `${at} creates a record of an entity that no longer exists.` })
        if (live.has(op.rec)) issues.push({ stepId: step.id, message: `${at} creates a record that already exists.` })
        createdHere.set(op.rec, op.entity)
      } else if (!ent) {
        issues.push({ stepId: step.id, message: `${at} updates a record that doesn't exist at that point.` })
      }
      for (const [field, v] of Object.entries(op.values)) {
        if (ent && !ent.fields.some((f) => f.name === field)) {
          issues.push({ stepId: step.id, message: `${at} sets ${ent.name}.${field}, which isn't in the schema.` })
        }
        if (typeof v !== 'string' && !live.has(v.ref) && !createdHere.has(v.ref)) {
          issues.push({ stepId: step.id, message: `${at} points ${field} at a record that doesn't exist yet.` })
        }
      }
    }
    for (const [k, v] of createdHere) live.set(k, v)
  })
  for (const m of s.mappings) {
    for (const end of [m.source, m.target]) {
      const e = ents.get(end.entity)
      if (!e || !e.fields.some((f) => f.name === end.field)) {
        issues.push({ message: `A mapping refers to ${e ? `${e.name}.${end.field}` : 'an entity'} that no longer exists.` })
        break
      }
    }
  }
  return issues
}

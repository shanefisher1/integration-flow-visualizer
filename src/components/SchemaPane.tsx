import type { Concept, Entity, Scenario } from '../model/types'
import { displayValue, entityIndex, type RecordState, type Snapshot } from '../engine/timeline'
import { Icon } from './Icon'

const NODE_W = 132
const NODE_H = 44
const GAP_X = 46
const GAP_Y = 30

/**
 * Shows one system's schema filling in: a small relationship map of its entities, and a
 * card per entity whose fields gain values as steps land.
 */
export function SchemaPane({ scenario, snap, lastLanded, systemId, onSystem, follow, onFollow, mappingHints }: {
  scenario: Scenario
  /** For fields filled by the last step's mappings: "entity|field" to where the value came from. */
  mappingHints: Map<string, string>
  snap: Snapshot
  /** Index of the most recently landed step, or -1. Fields it changed are highlighted. */
  lastLanded: number
  systemId: string
  onSystem: (id: string) => void
  follow: boolean
  onFollow: (v: boolean) => void
}) {
  const systems = scenario.participants.filter((p) => p.kind !== 'person')
  const system = systems.find((s) => s.id === systemId) ?? systems[0]
  const entities = scenario.entities.filter((e) => e.systemId === system.id)
  const concepts = new Map(scenario.concepts.map((c) => [c.id, c]))
  const recordsOf = (e: Entity) => [...snap.values()].filter((r) => r.entity === e.id)

  return (
    <section className="pane schema" aria-labelledby="schema-h">
      <header className="pane-head">
        <div>
          <h2 id="schema-h">What each system stores</h2>
          <p className="pane-sub">Records and their links fill in as each step lands.</p>
        </div>
        <label className="follow">
          <input id="follow" type="checkbox" checked={follow} onChange={(e) => onFollow(e.target.checked)} />
          Follow the action
        </label>
      </header>
      <div className="tabs" role="tablist" aria-label="System">
        {systems.map((s) => {
          const count = [...snap.values()].filter((r) => entityIndex(scenario).get(r.entity)?.systemId === s.id).length
          return (
            <button key={s.id} role="tab" type="button" aria-selected={s.id === system.id}
              className="tab" onClick={() => { onFollow(false); onSystem(s.id) }}>
              {s.name}{count > 0 && <span className="tab-count">{count}</span>}
            </button>
          )
        })}
      </div>

      {entities.length === 0 ? (
        <p className="empty">
          {system.kind === 'middleware'
            ? `The ${system.name.toLowerCase()} passes data between systems and reshapes it on the way. It keeps no records of its own, so there is no schema to fill in.`
            : `${system.name} has no schema yet. Add its entities and fields under Edit, then Schemas.`}
        </p>
      ) : (
        <>
          <RelationshipMap entities={entities} concepts={concepts} snap={snap} lastLanded={lastLanded} />
          <div className="cards">
            {entities.map((e) => (
              <EntityCard key={e.id} entity={e} concept={e.conceptId ? concepts.get(e.conceptId) : undefined}
                records={recordsOf(e)} scenario={scenario} snap={snap} lastLanded={lastLanded} hints={mappingHints} />
            ))}
          </div>
        </>
      )}
    </section>
  )
}

/** Lets snake_case names from databases wrap after an underscore instead of mid-word. */
const soft = (name: string) => name.replace(/_/g, '_\u200b')

/** Shrinks long entity names (common in imported database tables) to fit their box. */
const fitLabel = (name: string) => (name.length > 14 ? { fontSize: `${Math.max(10.5, (14 * 14) / Math.min(name.length, 22))}px` } : undefined)

function RelationshipMap({ entities, concepts, snap, lastLanded }: {
  entities: Entity[]; concepts: Map<string, Concept>; snap: Snapshot; lastLanded: number
}) {
  const cols = Math.max(...entities.map((e) => e.pos[0])) + 1
  const rows = Math.max(...entities.map((e) => e.pos[1])) + 1
  const w = cols * NODE_W + (cols - 1) * GAP_X + 8
  const h = rows * NODE_H + (rows - 1) * GAP_Y + 8
  const xy = (e: Entity) => [4 + e.pos[0] * (NODE_W + GAP_X), 4 + e.pos[1] * (NODE_H + GAP_Y)] as const
  const byId = new Map(entities.map((e) => [e.id, e]))
  const records = [...snap.values()]

  const edges = entities.flatMap((e) =>
    e.fields
      .filter((f) => f.key === 'fk' && f.ref && byId.has(f.ref))
      .map((f) => {
        const setBy = records.filter((r) => r.entity === e.id && r.values[f.name] !== undefined)
        return {
          key: `${e.id}.${f.name}`, from: e, to: byId.get(f.ref!)!, name: f.name,
          live: setBy.length > 0,
          fresh: setBy.some((r) => r.changedAt[f.name] === lastLanded),
        }
      }),
  )

  return (
    <div className="relmap-wrap">
      <svg className="relmap" viewBox={`0 0 ${w} ${h}`} style={{ maxWidth: w }} role="img"
        aria-label="How this system's records relate to each other">
        {edges.map((ed) => {
          const [x0, y0] = xy(ed.from), [x1, y1] = xy(ed.to)
          return (
            <line key={ed.key} x1={x0 + NODE_W / 2} y1={y0 + NODE_H / 2} x2={x1 + NODE_W / 2} y2={y1 + NODE_H / 2}
              className={`rel${ed.live ? ' live' : ''}${ed.fresh ? ' fresh' : ''}`}>
              <title>{`${ed.from.name}.${ed.name} points to ${ed.to.name}`}</title>
            </line>
          )
        })}
        {entities.map((e) => {
          const [x, y] = xy(e)
          const c = e.conceptId ? concepts.get(e.conceptId) : undefined
          const has = records.some((r) => r.entity === e.id)
          const fresh = records.some((r) => r.entity === e.id && r.created === lastLanded)
          return (
            <g key={e.id} className={`ent${has ? ' has' : ''}${fresh ? ' fresh' : ''}`}
              style={{ ['--c' as string]: c?.color ?? 'var(--muted)' }}>
              <rect x={x} y={y} width={NODE_W} height={NODE_H} rx={10} />
              <text x={x + NODE_W / 2} y={y + NODE_H / 2 + 5} style={fitLabel(e.name)}>
                {e.name.length > 22 ? `${e.name.slice(0, 21)}…` : e.name}
                <title>{e.name}</title>
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

function EntityCard({ entity, concept, records, scenario, snap, lastLanded, hints }: {
  entity: Entity; concept?: Concept; records: RecordState[]; scenario: Scenario; snap: Snapshot; lastLanded: number
  hints: Map<string, string>
}) {
  const ents = entityIndex(scenario)
  const r = records[0]
  const isNew = r?.created === lastLanded
  return (
    <article className={`card${r ? ' has' : ''}${isNew ? ' fresh' : ''}`}
      style={{ ['--c' as string]: concept?.color ?? 'var(--muted)' }}>
      <header>
        <span className="chip-icon">{(entity.icon ?? concept?.icon) && <Icon name={(entity.icon ?? concept?.icon)!} size={16} strokeWidth={2.2} />}</span>
        <h3>{soft(entity.name)}</h3>
        {concept && <span className="concept-name">{concept.name}</span>}
      </header>
      <dl>
        {entity.fields.map((f) => {
          const v = r?.values[f.name]
          const fresh = r !== undefined && r.changedAt[f.name] === lastLanded
          const target = v && typeof v !== 'string' ? snap.get(v.ref) : undefined
          const targetEnt = target ? ents.get(target.entity) : undefined
          const targetConcept = targetEnt?.conceptId
            ? scenario.concepts.find((c) => c.id === targetEnt.conceptId) : undefined
          const targetSystem = targetEnt && targetEnt.systemId !== entity.systemId
            ? scenario.participants.find((p) => p.id === targetEnt.systemId)?.name : undefined
          return (
            <div key={f.name} className={`row${fresh ? ' fresh' : ''}`}>
              <dt>
                {soft(f.name)}
                {f.key === 'pk' && <span className="key" title="Primary key">key</span>}
                {f.key === 'xref' && <span className="key x" title="Holds another system's id">link</span>}
              </dt>
              <dd key={fresh ? `f${lastLanded}` : 'v'}>
                {v === undefined ? <span className="blank">empty</span> : target && targetEnt ? (
                  <span className="ref" style={{ ['--c' as string]: targetConcept?.color ?? 'var(--muted)' }}>
                    {(targetEnt.icon ?? targetConcept?.icon) && <Icon name={(targetEnt.icon ?? targetConcept?.icon)!} size={13} strokeWidth={2.4} />}
                    {targetSystem ? `${targetSystem} ` : ''}{targetEnt.name} {displayValue(v, snap, scenario)}
                  </span>
                ) : displayValue(v, snap, scenario)}
                {fresh && hints.get(`${entity.id}|${f.name}`) && <small className="from">{hints.get(`${entity.id}|${f.name}`)}</small>}
              </dd>
            </div>
          )
        })}
      </dl>
    </article>
  )
}

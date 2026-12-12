import type { Scenario } from '../model/types'
import { entityIndex, equivalence, primaryKeyValue, type Snapshot } from '../engine/timeline'
import { Icon } from './Icon'

/**
 * One row per shared concept (Person, Company, ...), one column per system. Entities that
 * represent the same concept share its color and icon, and a bar ties the systems that
 * hold it. The bar is solid when an id stored in one system links every copy, dashed otherwise.
 */
export function EquivalencePane({ scenario, snap, lastLanded }: {
  scenario: Scenario; snap: Snapshot; lastLanded: number
}) {
  const systems = scenario.participants.filter((p) => p.kind === 'app')
  const ents = entityIndex(scenario)
  const rows = equivalence(scenario, snap)
  const sysName = (rec: string) => {
    const e = ents.get(snap.get(rec)!.entity)!
    return `${scenario.participants.find((p) => p.id === e.systemId)?.name} ${e.name}`
  }

  return (
    <section className="pane equiv" aria-labelledby="equiv-h">
      <header className="pane-head">
        <div>
          <h2 id="equiv-h">Matching records across systems</h2>
          <p className="pane-sub">Matching things share a color and icon. A solid tie means one system stores the other's id, so they can find each other's copy. A dashed tie means they hold the same thing with no id link.</p>
        </div>
      </header>
      <div className="eq-scroll">
        <div className="eq-grid" style={{ ['--cols' as string]: systems.length }}>
          <div className="eq-corner" />
          {systems.map((s) => <div key={s.id} className="eq-sys">{s.name}</div>)}

          {rows.map(({ concept, records, systemCount, ties }) => {
            const filledCols = systems
              .map((s, i) => ({ i, has: records.some((r) => ents.get(r.entity)!.systemId === s.id) }))
              .filter((x) => x.has).map((x) => x.i)
            const first = Math.min(...filledCols), last = Math.max(...filledCols)
            const linkedTies = ties.filter((t) => t.linked)
            // Connected if every system holding the concept is reachable through linked ties.
            const sysOf = (rec: string) => ents.get(snap.get(rec)!.entity)!.systemId
            const seen = new Set<string>()
            const holding = [...new Set(records.map((r) => ents.get(r.entity)!.systemId))]
            if (holding.length) {
              const stack = [holding[0]]
              while (stack.length) {
                const s = stack.pop()!
                if (seen.has(s)) continue
                seen.add(s)
                for (const t of linkedTies) {
                  const a = sysOf(t.a), b = sysOf(t.b)
                  if (a === s) stack.push(b)
                  if (b === s) stack.push(a)
                }
              }
            }
            const allLinked = holding.length > 1 && seen.size === holding.length
            const unlinkedPairs = ties.filter((t) => !t.linked)

            return (
              <div key={concept.id} className="eq-row" style={{ ['--c' as string]: concept.color }}>
                <div className="eq-concept">
                  <span className="dot"><Icon name={concept.icon} size={18} strokeWidth={2.2} /></span>
                  <div>
                    <strong>{concept.name}</strong>
                    <small>{systemCount === 0 ? 'Not created yet' : `In ${systemCount} system${systemCount > 1 ? 's' : ''}`}</small>
                  </div>
                </div>
                <div className="eq-cells">
                  {filledCols.length > 1 && (
                    <div className={`eq-bar${allLinked ? '' : ' dashed'}`}
                      style={{
                        left: `calc(${(first + 0.5) / systems.length} * 100%)`,
                        width: `calc(${(last - first) / systems.length} * 100%)`,
                      }} />
                  )}
                  {systems.map((s) => {
                    const here = scenario.entities.filter((e) => e.systemId === s.id && e.conceptId === concept.id)
                    return (
                      <div key={s.id} className="eq-cell">
                        {here.map((e) => {
                          const r = records.find((x) => x.entity === e.id)
                          const fresh = r?.created === lastLanded
                          return (
                            <span key={e.id + (fresh ? lastLanded : '')} className={`eq-chip${r ? ' has' : ''}${fresh ? ' fresh' : ''}`}
                              title={r ? `${s.name} ${e.name} ${primaryKeyValue(r, scenario)}` : `${s.name} ${e.name}, not created yet`}>
                              <Icon name={e.icon ?? concept.icon} size={14} strokeWidth={2.4} />
                              <span>{e.name}</span>
                              {r && <em>{primaryKeyValue(r, scenario)}</em>}
                            </span>
                          )
                        })}
                      </div>
                    )
                  })}
                </div>
                {(linkedTies.length > 0 || unlinkedPairs.length > 0) && (
                  <ul className="eq-ties">
                    {linkedTies.map((t) => <li key={t.a + t.b} className="ok">{sysName(t.a)} and {sysName(t.b)} are linked by a stored id</li>)}
                    {unlinkedPairs.map((t) => <li key={t.a + t.b} className="warn">{sysName(t.a)} and {sysName(t.b)} have no direct id link</li>)}
                  </ul>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

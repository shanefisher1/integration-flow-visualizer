import { describe, expect, it } from 'vitest'
import { leadConversion as s } from '../model/leadConversion'
import { sequenceMermaid, sequencePlantUml } from '../export/documents'
import { validate } from '../engine/timeline'
import { applyImport, detectFormat, parseSequence } from './sequence'

describe('sequence import', () => {
  it('round-trips our Mermaid export onto the same systems, with records', () => {
    const d = parseSequence(sequenceMermaid(s))
    expect(d.warnings).toEqual([])
    expect(d.messages).toHaveLength(s.steps.length)
    const { scenario, summary } = applyImport(s, d, 'update')
    expect(summary.added).toEqual([])
    expect(summary.recordsCreated).toBe(s.steps.flatMap((x) => x.ops).filter((o) => o.op === 'create').length)
    expect(summary.relinked).toBe(s.mappings.length)
    expect(scenario.steps.map((x) => x.via)).toEqual(s.steps.map((x) => x.via === 'batch' ? 'api' : x.via))
    expect(validate(scenario)).toEqual([])
  })

  it('round-trips our PlantUML export', () => {
    const d = parseSequence(sequencePlantUml(s))
    expect(d.format).toBe('plantuml')
    expect(d.warnings).toEqual([])
    expect(d.messages).toHaveLength(s.steps.length)
    expect(applyImport(s, d, 'update').summary.added).toEqual([])
  })

  it('reads hand-written Mermaid with actors, blocks, notes and implicit participants', () => {
    const src = [
      '```mermaid', 'sequenceDiagram', '  title Order to cash', '  actor C as Customer', '  participant Shop',
      '  C->>Shop: Places order', '  Note right of Shop: Checks stock<br/>first',
      '  alt in stock', '    Shop-)Kafka Bus: OrderPlaced', '  else backorder', '    Shop-->>C: Sorry', '  end',
      '  Shop->>Shop: Logs it', '  Kafka Bus->>ERP: Create sales order', '```',
    ].join('\n')
    const d = parseSequence(src)
    expect(d.title).toBe('Order to cash')
    expect(d.participants.map((p) => [p.name, p.kind])).toEqual([
      ['Customer', 'person'], ['Shop', 'app'], ['Kafka Bus', 'middleware'], ['ERP', 'app'],
    ])
    expect(d.messages.map((m) => m.via)).toEqual(['human', 'event', 'human', 'internal', 'api'])
    expect(d.messages[0].notes).toEqual(['Checks stock first'])
    expect(d.messages[1].block).toBe('alt in stock')
    expect(d.messages[2].block).toBe('else backorder')
    const { scenario, summary } = applyImport(s, d, 'new')
    expect(scenario.name).toBe('Order to cash')
    expect(summary.added).toHaveLength(4)
    expect(scenario.steps[4].carries).toContain('deal')
  })

  it('reads hand-written PlantUML with quoted names, reversed arrows and multi-line notes', () => {
    const src = [
      '@startuml', 'actor "Field Tech" as tech', 'participant "Service Cloud" as sc #lightblue', 'queue Events',
      'tech -> sc : Closes work order', 'note over sc', 'Status set', 'to Done', 'end note',
      'sc ->> Events : WorkOrderClosed', 'Events <-- sc : ack', 'sc -[#red]> sc : Recalculate', '@enduml',
    ].join('\n')
    expect(detectFormat(src)).toBe('plantuml')
    const d = parseSequence(src)
    expect(d.warnings).toEqual([])
    expect(d.participants.map((p) => [p.id, p.name, p.kind])).toEqual([
      ['tech', 'Field Tech', 'person'], ['sc', 'Service Cloud', 'app'], ['Events', 'Events', 'middleware'],
    ])
    expect(d.messages.map((m) => [m.from, m.to, m.via])).toEqual([
      ['tech', 'sc', 'human'], ['sc', 'Events', 'event'], ['sc', 'Events', 'api'], ['sc', 'sc', 'internal'],
    ])
    expect(d.messages[0].notes).toEqual(['Status set to Done'])
  })

  it('rejects text that is not a sequence diagram', () => {
    expect(() => parseSequence('hello world')).toThrow()
  })

  it('reads quoted participant names, a leading note, and lets the person reuse existing systems', () => {
    const src = [
      'sequenceDiagram',
      '  participant S as "Salesforce Lead Management"',
      '  participant D as "Drafter"',
      '  participant C as "Curator / BigQuery"',
      '  Note over S,C: Salesforce-led hybrid (option 3)',
      '  activate S',
      '  S->>S: 2: Qualify lead',
      '  S->>D: 4: Convert lead',
      '  D->>C: 13: Send contract and roster data',
      '  Note over C: How do we surface this?<br/>And correct it?',
      '  deactivate S',
    ].join('\n')
    const d = parseSequence(src)
    expect(d.warnings).toEqual([])
    expect(d.participants.map((p) => p.name)).toEqual(['Salesforce Lead Management', 'Drafter', 'Curator / BigQuery'])
    expect(d.intro).toBe('Salesforce-led hybrid (option 3)')
    expect(d.messages[2].notes).toEqual(['How do we surface this? And correct it?'])

    const fresh = applyImport(s, d, 'new')
    expect(fresh.scenario.summary).toBe('Salesforce-led hybrid (option 3)')
    expect(fresh.scenario.participants.map((p) => p.name)).toEqual(['Salesforce Lead Management', 'Drafter', 'Curator / BigQuery'])

    // Reuse CRM for S and Contracts for D: their schemas and positions carry over.
    const { scenario, summary } = applyImport(s, d, 'update', { S: 'crm', D: 'clm', C: '' })
    expect(summary.matched).toEqual(['CRM', 'Contracts'])
    expect(summary.added).toEqual(['Curator / BigQuery'])
    expect(scenario.steps.map((x) => [x.from, x.to])).toEqual([['crm', 'crm'], ['crm', 'clm'], ['clm', expect.stringMatching(/^sys/)]])
    const added = scenario.participants.at(-1)!
    for (const p of scenario.participants.slice(0, -1)) {
      expect(Math.abs(p.at[0] - added.at[0]) > 100 || Math.abs(p.at[1] - added.at[1]) > 60).toBe(true)
    }
  })
})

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
})

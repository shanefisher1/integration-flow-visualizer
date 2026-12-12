import { describe, expect, it } from 'vitest'
import { leadConversion as s } from '../model/leadConversion'
import { buildSnapshots, currentStepIndex, equivalence, landedCount, LAND, validate } from './timeline'

const snaps = buildSnapshots(s.steps)
const n = s.steps.length

describe('timeline', () => {
  it('builds one snapshot per landed count without errors', () => {
    expect(snaps).toHaveLength(n + 1)
    expect(snaps[0].size).toBe(0)
  })

  it('lands a step only after its message arrives', () => {
    expect(landedCount(0, n)).toBe(0)
    expect(landedCount(LAND - 0.01, n)).toBe(0)
    expect(landedCount(LAND, n)).toBe(1)
    expect(landedCount(1, n)).toBe(1)
    expect(landedCount(n, n)).toBe(n)
    expect(currentStepIndex(n, n)).toBe(n - 1)
  })

  it('every reference and entity in the scenario resolves', () => {
    const ents = new Set(s.entities.map((e) => e.id))
    const final = snaps[n]
    for (const r of final.values()) {
      expect(ents.has(r.entity)).toBe(true)
      const fields = new Set(s.entities.find((e) => e.id === r.entity)!.fields.map((f) => f.name))
      for (const [k, v] of Object.entries(r.values)) {
        expect(fields.has(k), `${r.entity}.${k}`).toBe(true)
        if (typeof v !== 'string') expect(final.has(v.ref), `${r.rec}.${k}`).toBe(true)
      }
    }
    const parts = new Set(s.participants.map((p) => p.id))
    for (const st of s.steps) expect(parts.has(st.from) && parts.has(st.to)).toBe(true)
  })

  it('the sample scenario has no validation issues', () => {
    expect(validate(s)).toEqual([])
  })

  it('skips changes that cannot apply instead of failing', () => {
    const broken = [{ ...s.steps[1], ops: [{ op: 'update' as const, rec: 'nope', values: { Score: '1' } }] }]
    expect(buildSnapshots(broken)[1].size).toBe(0)
    expect(validate({ ...s, steps: broken }).length).toBeGreaterThan(0)
  })

  it('rewinding is just an earlier snapshot', () => {
    expect(snaps[3].get('p1')?.values.Lifecycle).toBe('MQL')
    expect(snaps[n].get('p1')?.values.Lifecycle).toBe('Opportunity')
    expect(snaps[3].has('a1')).toBe(false)
  })

  it('ties Company across CRM and ERP only once the ids are stored', () => {
    const company = (k: number) => equivalence(s, snaps[k]).find((r) => r.concept.id === 'company')!
    expect(company(13).ties).toEqual([{ a: 'a1', b: 'e1', linked: true }])
    expect(company(n).systemCount).toBe(2)
  })
})

import { describe, expect, it } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { leadConversion as s } from '../model/leadConversion'
import { erdDbml, erdMermaid, erdSql, mappingRows, mappingsXlsx, sequenceMermaid, sequencePlantUml, toCsv, MAPPING_COLUMNS } from './documents'
import { renameField, deleteEntity, suggestMappings } from '../model/edit'
import { validate } from '../engine/timeline'

describe('exports', () => {
  it('writes a Mermaid sequence diagram with every step', () => {
    const m = sequenceMermaid(s)
    expect(m.startsWith('sequenceDiagram')).toBe(true)
    expect(m.match(/->>|-\)|-->>/g)!.length).toBe(s.steps.length)
    expect(m).toContain('Note over crm: Creates Account 001-3390')
  })
  it('writes PlantUML', () => {
    const p = sequencePlantUml(s)
    expect(p).toMatch(/^@startuml/)
    expect(p.trim().endsWith('@enduml')).toBe(true)
  })
  it('writes ERDs with keys and cross-system links', () => {
    const m = erdMermaid(s)
    expect(m).toContain('crm_Contact }o--|| crm_Account : "Account"')
    expect(m).toContain('erp_Customer }o..o| crm_Account')
    expect(erdDbml(s)).toContain('Ref: "crm"."Contact"."Account" > "crm"."Account"."Id"')
    const sql = erdSql(s)
    expect(sql).toContain('CREATE TABLE "crm"."Lead" (')
    expect(sql).not.toMatch(/,\n\);/)
  })
  it('writes mappings as CSV and a valid xlsx zip', () => {
    const rows = mappingRows(s)
    expect(rows.length).toBe(s.mappings.length)
    expect(rows[0][0]).toBe('3')
    const csv = toCsv(MAPPING_COLUMNS, rows)
    expect(csv).toContain('"First name + "" "" + Last name"')
    const files = unzipSync(mappingsXlsx(s))
    expect(Object.keys(files)).toContain('xl/worksheets/sheet2.xml')
    expect(strFromU8(files['xl/worksheets/sheet1.xml'])).toContain('Signer email')
  })
})

describe('edits', () => {
  it('renaming a field updates steps and mappings', () => {
    const r = renameField(s, 'crm.Lead', 'Email', 'Email address')
    expect(validate(r)).toEqual([])
    expect(r.mappings.some((m) => m.target.entity === 'crm.Lead' && m.target.field === 'Email address')).toBe(true)
  })
  it('deleting an entity removes its records, references and mappings cleanly', () => {
    const r = deleteEntity(s, 'crm.Account')
    expect(validate(r)).toEqual([])
    expect(r.mappings.some((m) => m.source.entity === 'crm.Account' || m.target.entity === 'crm.Account')).toBe(false)
  })
  it('suggests no duplicate mappings', () => {
    const sug = suggestMappings(s)
    const keys = sug.map((m) => `${m.source.entity}.${m.source.field}>${m.target.entity}.${m.target.field}`)
    expect(new Set(keys).size).toBe(keys.length)
  })
})

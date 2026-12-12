import { strToU8, zipSync } from 'fflate'
import type { Entity, Field, Scenario, Step } from '../model/types'
import { buildSnapshots, displayValue, entityIndex, primaryKeyValue } from '../engine/timeline'

/**
 * Text and spreadsheet exports of a scenario: sequence diagrams (Mermaid, PlantUML),
 * ERDs (Mermaid, DBML, SQL), source-to-target mappings (CSV, Excel), and the scenario itself (JSON).
 */

const sysName = (s: Scenario, id: string) => s.participants.find((p) => p.id === id)?.name ?? id
const typeOf = (f: Field) => f.type?.trim() || 'string'
/** Identifier-safe version of a name, for formats that don't allow spaces. */
const ident = (x: string) => x.replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'x'
/** One-line text without characters that break diagram syntax. */
const line = (x: string) => x.replace(/[\r\n]+/g, ' ').replace(/[;#]/g, ',').trim()

/** Plain-language summary of what a step does to records, for diagram notes. */
function stepNotes(s: Scenario, step: Step, i: number, snaps: ReturnType<typeof buildSnapshots>): string[] {
  const ents = entityIndex(s)
  const after = snaps[i + 1]
  return step.ops.map((op) => {
    const r = after.get(op.rec)
    const ent = ents.get(op.op === 'create' ? op.entity : r?.entity ?? '')
    const name = ent ? `${ent.name}${r ? ` ${primaryKeyValue(r, s)}` : ''}` : 'record'
    const fields = Object.keys(op.values).filter((f) => ent?.fields.find((x) => x.name === f)?.key !== 'pk')
    return op.op === 'create' ? `Creates ${name}` : `Updates ${name}: ${fields.join(', ')}`
  })
}

export function sequenceMermaid(s: Scenario): string {
  const snaps = buildSnapshots(s.steps)
  const ids = new Map(s.participants.map((p) => [p.id, ident(p.id)]))
  const out = ['sequenceDiagram', `  title ${line(s.name)}`, '  autonumber']
  for (const p of s.participants) {
    out.push(`  ${p.kind === 'person' ? 'actor' : 'participant'} ${ids.get(p.id)} as ${line(p.name)}`)
  }
  s.steps.forEach((st, i) => {
    const a = ids.get(st.from), b = ids.get(st.to)
    if (!a || !b) return
    const arrow = st.via === 'event' ? '-)' : st.via === 'batch' ? '-->>' : '->>'
    out.push(`  ${a}${arrow}${b}: ${line(st.label)}`)
    for (const n of stepNotes(s, st, i, snaps)) out.push(`  Note over ${b}: ${line(n)}`)
  })
  return out.join('\n') + '\n'
}

export function sequencePlantUml(s: Scenario): string {
  const snaps = buildSnapshots(s.steps)
  const ids = new Map(s.participants.map((p) => [p.id, ident(p.id)]))
  const out = ['@startuml', `title ${line(s.name)}`, 'autonumber']
  for (const p of s.participants) {
    const kind = p.kind === 'person' ? 'actor' : p.kind === 'middleware' ? 'queue' : 'participant'
    out.push(`${kind} "${line(p.name)}" as ${ids.get(p.id)}`)
  }
  s.steps.forEach((st, i) => {
    const a = ids.get(st.from), b = ids.get(st.to)
    if (!a || !b) return
    const arrow = st.via === 'event' ? '->>' : st.via === 'batch' ? '-->' : '->'
    out.push(`${a} ${arrow} ${b} : ${line(st.label)}`)
    const notes = stepNotes(s, st, i, snaps)
    if (notes.length) out.push(`note over ${b}`, ...notes.map(line), 'end note')
  })
  out.push('@enduml')
  return out.join('\n') + '\n'
}

const entityKey = (e: Entity) => ident(`${e.systemId}_${e.name}`)
const pkField = (e: Entity) => e.fields.find((f) => f.key === 'pk')

export function erdMermaid(s: Scenario): string {
  const ents = entityIndex(s)
  const out = ['erDiagram']
  for (const e of s.entities) {
    out.push(`  ${entityKey(e)}["${line(sysName(s, e.systemId))}: ${line(e.name)}"] {`)
    for (const f of e.fields) {
      const key = f.key === 'pk' ? ' PK' : f.key === 'fk' ? ' FK' : ''
      const target = f.ref ? ents.get(f.ref) : undefined
      const note = f.key === 'xref' && target ? ` "id in ${line(sysName(s, target.systemId))} ${line(target.name)}"`
        : ident(f.name) !== f.name ? ` "${line(f.name)}"` : ''
      out.push(`    ${ident(typeOf(f))} ${ident(f.name)}${key}${note}`)
    }
    out.push('  }')
  }
  for (const e of s.entities) for (const f of e.fields) {
    const t = f.ref ? ents.get(f.ref) : undefined
    if (!t || (f.key !== 'fk' && f.key !== 'xref')) continue
    // fk: many of this to one target. xref: a dotted link between systems.
    const rel = f.key === 'fk' ? '}o--||' : '}o..o|'
    out.push(`  ${entityKey(e)} ${rel} ${entityKey(t)} : "${line(f.name)}"`)
  }
  return out.join('\n') + '\n'
}

const q = (x: string) => `"${x.replace(/"/g, '\'')}"`

export function erdDbml(s: Scenario): string {
  const ents = entityIndex(s)
  const out: string[] = [`// ${line(s.name)}: one schema per system`]
  for (const e of s.entities) {
    out.push(`Table ${q(ident(e.systemId))}.${q(e.name)} [note: ${q(`${sysName(s, e.systemId)} ${e.name}`)}] {`)
    for (const f of e.fields) {
      const opts: string[] = []
      if (f.key === 'pk') opts.push('pk')
      const t = f.ref ? ents.get(f.ref) : undefined
      if (f.key === 'xref' && t) opts.push(`note: ${q(`id of ${sysName(s, t.systemId)} ${t.name}`)}`)
      out.push(`  ${q(f.name)} ${ident(typeOf(f))}${opts.length ? ` [${opts.join(', ')}]` : ''}`)
    }
    out.push('}', '')
  }
  for (const e of s.entities) for (const f of e.fields) {
    const t = f.ref ? ents.get(f.ref) : undefined
    if (!t || (f.key !== 'fk' && f.key !== 'xref')) continue
    const tpk = pkField(t)?.name ?? 'Id'
    const comment = f.key === 'xref' ? ' // cross-system id, not enforced' : ''
    out.push(`Ref: ${q(ident(e.systemId))}.${q(e.name)}.${q(f.name)} > ${q(ident(t.systemId))}.${q(t.name)}.${q(tpk)}${comment}`)
  }
  return out.join('\n') + '\n'
}

const sqlType = (f: Field) => {
  const t = typeOf(f).toLowerCase()
  if (t === 'number') return 'numeric'
  if (t === 'currency') return 'numeric(18,2)'
  if (t === 'date') return 'date'
  if (t === 'datetime') return 'timestamp'
  if (t === 'boolean') return 'boolean'
  return 'text'
}

export function erdSql(s: Scenario): string {
  const ents = entityIndex(s)
  const out: string[] = [`-- ${line(s.name)}: one schema per system`]
  for (const sys of new Set(s.entities.map((e) => e.systemId))) out.push(`CREATE SCHEMA IF NOT EXISTS ${q(ident(sys))};`)
  out.push('')
  for (const e of s.entities) {
    const cols = e.fields.map((f) => {
      const t = f.ref ? ents.get(f.ref) : undefined
      const c = f.key === 'xref' && t ? ` -- id of ${line(sysName(s, t.systemId))} ${line(t.name)}` : ''
      return `  ${q(f.name)} ${sqlType(f)}${f.key === 'pk' ? ' PRIMARY KEY' : ''},${c}`
    })
    for (const f of e.fields) {
      const t = f.key === 'fk' && f.ref ? ents.get(f.ref) : undefined
      if (t) cols.push(`  FOREIGN KEY (${q(f.name)}) REFERENCES ${q(ident(t.systemId))}.${q(t.name)} (${q(pkField(t)?.name ?? 'Id')}),`)
    }
    // Drop the trailing comma of the last real column line, keeping any comment after it.
    const lastIdx = cols.length - 1
    cols[lastIdx] = cols[lastIdx].replace(/,(\s*--.*)?$/, '$1')
    out.push(`-- ${line(sysName(s, e.systemId))}: ${line(e.name)}`, `CREATE TABLE ${q(ident(e.systemId))}.${q(e.name)} (`, ...cols, ');', '')
  }
  return out.join('\n')
}

// ---------- Mappings ----------

export const MAPPING_COLUMNS = [
  'Step', 'Step label', 'Source system', 'Source entity', 'Source field', 'Source type',
  'Target system', 'Target entity', 'Target field', 'Target type', 'Transformation', 'Concept',
]

export function mappingRows(s: Scenario): string[][] {
  const ents = entityIndex(s)
  const stepNo = new Map(s.steps.map((st, i) => [st.id, i + 1]))
  const rows = s.mappings.map((m) => {
    const se = ents.get(m.source.entity), te = ents.get(m.target.entity)
    const sf = se?.fields.find((f) => f.name === m.source.field)
    const tf = te?.fields.find((f) => f.name === m.target.field)
    const st = m.stepId ? s.steps.find((x) => x.id === m.stepId) : undefined
    const concept = s.concepts.find((c) => c.id === te?.conceptId)?.name ?? ''
    return {
      order: m.stepId ? stepNo.get(m.stepId) ?? 999 : 999,
      row: [
        st ? String(stepNo.get(st.id)) : '', st?.label ?? '',
        se ? sysName(s, se.systemId) : '', se?.name ?? m.source.entity, m.source.field, sf ? typeOf(sf) : '',
        te ? sysName(s, te.systemId) : '', te?.name ?? m.target.entity, m.target.field, tf ? typeOf(tf) : '',
        m.rule?.trim() || 'Copy as is', concept,
      ],
    }
  })
  return rows.sort((a, b) => a.order - b.order).map((r) => r.row)
}

export const DICTIONARY_COLUMNS = ['System', 'Entity', 'Concept', 'Field', 'Type', 'Key', 'References']

export function dictionaryRows(s: Scenario): string[][] {
  const ents = entityIndex(s)
  return s.entities.flatMap((e) => e.fields.map((f) => {
    const t = f.ref ? ents.get(f.ref) : undefined
    return [
      sysName(s, e.systemId), e.name, s.concepts.find((c) => c.id === e.conceptId)?.name ?? '',
      f.name, typeOf(f), f.key === 'pk' ? 'Primary key' : f.key === 'fk' ? 'Foreign key' : f.key === 'xref' ? 'Cross-system id' : '',
      t ? `${sysName(s, t.systemId)} ${t.name}` : '',
    ]
  }))
}

export function toCsv(header: string[], rows: string[][]): string {
  const cell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  // Byte order mark so Excel opens UTF-8 text correctly.
  return '﻿' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

const xml = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // Characters XML 1.0 forbids.
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')

function colName(i: number) {
  let n = i + 1, out = ''
  while (n > 0) { const m = (n - 1) % 26; out = String.fromCharCode(65 + m) + out; n = Math.floor((n - 1) / 26) }
  return out
}

function sheetXml(header: string[], rows: string[][]): string {
  const all = [header, ...rows]
  const widths = header.map((_, c) => Math.min(60, Math.max(10, ...all.map((r) => (r[c] ?? '').length + 2))))
  const body = all.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) =>
    `<c r="${colName(ci)}${ri + 1}" t="inlineStr"${ri === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${xml(v ?? '')}</t></is></c>`).join('')}</row>`).join('')
  const last = `${colName(header.length - 1)}${all.length}`
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    + `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${body}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`
}

/** A minimal Excel workbook: one sheet per entry, bold frozen header row, filters on. */
export function toXlsx(sheets: { name: string; header: string[]; rows: string[][] }[]): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
      + '</Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
      + '</Relationships>'),
    'xl/workbook.xml': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
      + sheets.map((sh, i) => `<sheet name="${xml(sh.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')
      + '</sheets>'
      + `<definedNames>${sheets.map((sh, i) => `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xml(sh.name.slice(0, 31))}'!$A$1:$${colName(sh.header.length - 1)}$${sh.rows.length + 1}</definedName>`).join('')}</definedNames>`
      + '</workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
      + `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
      + '</Relationships>'),
    'xl/styles.xml': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
      + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
      + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
      + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
      + '</styleSheet>'),
  }
  sheets.forEach((sh, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(sh.header, sh.rows)) })
  return zipSync(files, { level: 6 })
}

export function mappingsXlsx(s: Scenario): Uint8Array {
  return toXlsx([
    { name: 'Source to target', header: MAPPING_COLUMNS, rows: mappingRows(s) },
    { name: 'Data dictionary', header: DICTIONARY_COLUMNS, rows: dictionaryRows(s) },
  ])
}

/** Sample values at the end of the flow, used in previews: entity field to its final value. */
export function finalValue(s: Scenario, rec: string, field: string): string {
  const snaps = buildSnapshots(s.steps)
  const last = snaps[snaps.length - 1]
  return displayValue(last.get(rec)?.values[field], last, s)
}

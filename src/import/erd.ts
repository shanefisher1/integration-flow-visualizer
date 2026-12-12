import { unzipSync, strFromU8 } from 'fflate'
import type { Concept, Entity, Field, Participant, Scenario } from '../model/types'
import { deleteField, freeSpot, uid } from '../model/edit'

/**
 * Reads an ERD (DBML, SQL DDL, Mermaid erDiagram, or a data dictionary as CSV, TSV or Excel)
 * into tables and fields, then merges those into the scenario's schemas. Schemas, labels or a
 * System column decide which system each table belongs to; foreign keys become links, within a
 * system or across systems. No external parser: these readers cover the common subset that
 * design tools and database dumps produce, and they round-trip this app's own exports.
 */

export type ErdFormat = 'dbml' | 'sql' | 'mermaid' | 'dictionary'

export interface TableRef { schema?: string; table: string; field?: string }

export interface ParsedField {
  name: string
  /** The type as written, such as varchar(255). */
  rawType?: string
  pk?: boolean
  /** A foreign key or a cross-system id this field holds. */
  ref?: TableRef
  /** A free-text "id of <System> <Entity>" hint, from this app's exports or a dictionary. */
  refText?: string
  /** The source said this is an id for another system. */
  xref?: boolean
}

export interface ParsedTable {
  /** Schema, or the system named by a label or a System column. Undefined when unqualified. */
  schema?: string
  /** A display name for the system, when the source gives one. */
  systemName?: string
  name: string
  /** A concept name, from a data dictionary's Concept column. */
  concept?: string
  fields: ParsedField[]
}

export interface ParsedErd {
  format: ErdFormat
  tables: ParsedTable[]
  warnings: string[]
}

// ---------- Shared helpers ----------

export const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '')
/** Name comparison that ignores case, punctuation and a plural s, so sales_orders finds Sales order. */
export const sameName = (a: string, b: string) => norm(a).replace(/s$/, '') === norm(b).replace(/s$/, '')
const unq = (x: string) => x.trim().replace(/^(["'`[])(.*)(["'`\]])$/, '$2').trim()

/** Splits a dotted name, respecting quotes and brackets: "crm"."Lead" or [dbo].[Lead]. */
function splitDotted(x: string): string[] {
  const out: string[] = []
  let cur = '', q = ''
  for (const ch of x.trim()) {
    if (q) { if (ch === q) q = ''; else cur += ch; continue }
    if (ch === '"' || ch === '`' || ch === "'") { q = ch; continue }
    if (ch === '[') { q = ']'; continue }
    if (ch === '.') { out.push(cur.trim()); cur = ''; continue }
    cur += ch
  }
  out.push(cur.trim())
  return out.filter((p) => p !== '')
}

/** Schemas that every database has; they say nothing about which system a table belongs to. */
const GENERIC_SCHEMAS = new Set(['public', 'dbo', 'main', 'default'])

function tableName(raw: string): { schema?: string; table: string } {
  const parts = splitDotted(raw)
  const table = parts.at(-1) ?? raw
  const schema = parts.length > 1 ? parts.at(-2) : undefined
  return { table, schema: schema && !GENERIC_SCHEMAS.has(schema.toLowerCase()) ? schema : undefined }
}

/** Splits on a separator outside quotes and brackets. */
function splitTop(x: string, sep: string): string[] {
  const out: string[] = []
  let depth = 0, q = '', cur = ''
  for (const ch of x) {
    if (q) { cur += ch; if (ch === q) q = ''; continue }
    if (ch === '"' || ch === "'" || ch === '`') { q = ch; cur += ch; continue }
    if (ch === '(' || ch === '[' || ch === '{') depth++
    if (ch === ')' || ch === ']' || ch === '}') depth--
    if (ch === sep && depth === 0) { out.push(cur); cur = ''; continue }
    cur += ch
  }
  out.push(cur)
  return out
}

/** Pulls the diagram out of a Markdown file's fenced block, if there is one. */
function extract(text: string): string {
  const fence = text.match(/```\s*(mermaid|dbml|sql)?\s*\n([\s\S]*?)```/i)
  return fence ? fence[2] : text
}

export function detectErdFormat(text: string): ErdFormat | null {
  const t = extract(text)
  if (/^\s*erDiagram\b/m.test(t)) return 'mermaid'
  if (/\bcreate\s+table\b/i.test(t)) return 'sql'
  if (/^\s*Table\s+[^\s{]+.*\{/m.test(t)) return 'dbml'
  const first = t.split(/\r?\n/).find((l) => l.trim())?.toLowerCase() ?? ''
  if (/(entity|table|object)/.test(first) && /(field|column|attribute)/.test(first) && /[,\t;]/.test(first)) return 'dictionary'
  return null
}

export function parseErd(text: string): ParsedErd {
  const format = detectErdFormat(text)
  if (!format) throw new Error('That doesn’t look like DBML, SQL CREATE TABLE statements, a Mermaid erDiagram, or a data dictionary with Entity and Field columns.')
  const src = extract(text)
  const out = format === 'mermaid' ? parseMermaidEr(src) : format === 'sql' ? parseSql(src) : format === 'dbml' ? parseDbml(src) : parseDictionary(src)
  if (!out.tables.length) out.warnings.unshift('No tables were found.')
  return out
}

/** Attaches a relationship to the field that holds it, adding the field if the table lacks it. */
function attachRef(tables: ParsedTable[], from: TableRef, to: TableRef, warnings: string[]) {
  const t = findTable(tables, from)
  if (!t) { warnings.push(`A link starts at ${from.table}, which isn't in the file.`); return }
  const name = from.field ?? `${to.table}_id`
  let f = t.fields.find((x) => norm(x.name) === norm(name))
  if (!f) { f = { name }; t.fields.push(f) }
  f.ref = to
}

function findTable(tables: ParsedTable[], r: TableRef): ParsedTable | undefined {
  const named = tables.filter((t) => norm(t.name) === norm(r.table))
  if (named.length <= 1 || !r.schema) return named[0]
  return named.find((t) => norm(t.schema ?? '') === norm(r.schema!)) ?? named[0]
}

// ---------- SQL DDL ----------

/** A table name, possibly qualified and quoted: crm."Sales order", [dbo].[Lead], `db`.`t`. */
const PART = '(?:"[^"]+"|`[^`]+`|\\[[^\\]]+\\]|[^\\s(."`\\[,;]+)'
const NAME = `(${PART}(?:\\s*\\.\\s*${PART})*)`
const REFS = new RegExp(`references\\s+${NAME}\\s*(?:\\(([^)]*)\\))?`, 'i')
const CREATE = new RegExp(`^create\\s+(?:or\\s+replace\\s+)?(?:(?:global\\s+|local\\s+)?(?:temporary|temp)\\s+|unlogged\\s+)?table\\s+(?:if\\s+not\\s+exists\\s+)?${NAME}\\s*\\(`, 'i')
const ALTER = new RegExp(`^alter\\s+table\\s+(?:only\\s+)?(?:if\\s+exists\\s+)?${NAME}\\s+(?:with\\s+(?:no)?check\\s+)?add\\s+(?:constraint\\s+\\S+\\s+)?([\\s\\S]*)$`, 'i')
const FOREIGN = new RegExp(`^foreign\\s+key\\s*\\(([^)]*)\\)\\s*${REFS.source}`, 'i')

const COLUMN_STOP = /^(not|null|default|primary|references|unique|check|constraint|collate|auto_increment|autoincrement|identity|generated|comment|on|as|charset|encode)$/i

interface Statement { sql: string; comments: string[] }

/** Splits a script into statements, keeping each one's line comments (with the line they were on). */
function sqlStatements(src: string): Statement[] {
  const out: Statement[] = []
  let cur = '', q = '', comments: string[] = []
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (q) { cur += ch; if (ch === q) q = ''; continue }
    if (ch === "'" || ch === '"' || ch === '`') { q = ch; cur += ch; continue }
    if (ch === '[' && /\[\w/.test(src.slice(i, i + 2))) { q = ']'; cur += ch; continue }
    if (ch === '-' && src[i + 1] === '-') {
      const end = src.indexOf('\n', i)
      const text = src.slice(i + 2, end < 0 ? undefined : end).trim()
      // Remember where the comment sat, so a column can claim the comment on its line.
      comments.push(text)
      cur += ` /*@c${comments.length - 1}*/ `
      i = end < 0 ? src.length : end - 1
      continue
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2)
      i = end < 0 ? src.length : end + 1
      continue
    }
    if (ch === ';') { out.push({ sql: cur, comments }); cur = ''; comments = []; continue }
    cur += ch
  }
  if (cur.trim()) out.push({ sql: cur, comments })
  return out
}

const COMMENT_MARK = /\/\*@c(\d+)\*\//g

function parseSql(src: string): ParsedErd {
  const tables: ParsedTable[] = []
  const warnings: string[] = []
  const refs: { from: TableRef; to: TableRef }[] = []
  let ignored = 0

  // SQL Server scripts end batches with GO instead of semicolons, and some omit both, so a
  // CREATE or ALTER at the start of a line also starts a new statement.
  const split = src.replace(/^\s*GO\s*$/gim, ';')
    .replace(/^([ \t]*)(create|alter)(\s+(?:or\s+replace\s+)?(?:temporary\s+|temp\s+|unique\s+)?(?:table|index|view|schema|sequence|procedure|function|trigger|type)\b)/gim, ';$1$2$3')
  for (const st of sqlStatements(split)) {
    const sql = st.sql
    const bare = sql.replace(COMMENT_MARK, ' ').trim()
    if (!bare) continue
    const create = bare.match(CREATE)
    if (create) {
      const { schema, table } = tableName(create[1])
      const t: ParsedTable = { schema, name: table, fields: [] }
      // A comment just before the statement, like "-- CRM: Lead", names the system.
      const leading = sql.slice(0, sql.search(/create/i)).match(/\/\*@c(\d+)\*\//g) ?? []
      for (const m of leading) {
        const c = st.comments[Number(m.slice(4, -2))].match(/^(.+?):\s*(.+)$/)
        if (c && sameName(c[2], table)) t.systemName = c[1].trim()
      }
      const open = sql.indexOf('(', sql.search(/create/i))
      const close = sql.lastIndexOf(')')
      const body = sql.slice(open + 1, close)
      let prev: ParsedField | undefined
      for (const rawItem of splitTop(body, ',')) {
        // A comment at the start of this item, on the same line as the comma before it, belongs to
        // the previous column ("col text, -- id of ERP Customer"). Others belong to this one.
        const textOf = (m: RegExpMatchArray) => st.comments[Number(m[1])]
        const stripped = rawItem.replace(/^(\s*\/\*@c\d+\*\/)+/, '')
        const leadPart = rawItem.slice(0, rawItem.length - stripped.length)
        const tailComments: string[] = [...stripped.matchAll(COMMENT_MARK)].map(textOf)
        for (const m of leadPart.matchAll(COMMENT_MARK)) {
          if (prev && !rawItem.slice(0, m.index).includes('\n')) noteRef(prev, textOf(m))
          else tailComments.push(textOf(m))
        }
        const item = stripped.replace(COMMENT_MARK, ' ').replace(/\s+/g, ' ').trim()
        if (!item) continue
        let m: RegExpMatchArray | null
        const cons = item.replace(/^constraint\s+\S+\s+/i, '')
        if ((m = cons.match(/^primary\s+key\s*(?:\w+\s*)?\(([^)]*)\)/i))) {
          for (const c of m[1].split(',').map(unq)) { const f = t.fields.find((x) => norm(x.name) === norm(c)); if (f) f.pk = true }
          continue
        }
        if ((m = cons.match(FOREIGN))) {
          const cols = m[1].split(',').map(unq), to = tableName(m[2]), tcols = (m[3] ?? '').split(',').map(unq)
          cols.forEach((c, i) => refs.push({ from: { schema, table, field: c }, to: { ...to, field: tcols[i] || undefined } }))
          continue
        }
        if (/^(unique|check|index|key|fulltext|spatial|exclude|period)\b/i.test(cons)) continue
        // A column: name, then type words up to the first constraint keyword.
        const words = splitWords(item)
        const name = unq(words[0])
        const typeWords: string[] = []
        let j = 1
        while (j < words.length && !COLUMN_STOP.test(words[j])) typeWords.push(words[j++])
        const rest = words.slice(j).join(' ')
        const f: ParsedField = { name, rawType: typeWords.join(' ') || undefined }
        if (/\bprimary\s+key\b/i.test(rest)) f.pk = true
        const r = rest.match(REFS)
        if (r) refs.push({ from: { schema, table, field: name }, to: { ...tableName(r[1]), field: r[2] ? unq(r[2]) : undefined } })
        const cm = rest.match(/\bcomment\s+'((?:[^']|'')*)'/i)
        if (cm) noteRef(f, cm[1])
        for (const c of tailComments) noteRef(f, c)
        t.fields.push(f)
        prev = f
      }
      tables.push(t)
      continue
    }
    const alter = bare.match(ALTER)
    if (alter) {
      const { schema, table } = tableName(alter[1])
      const what = alter[2].replace(/\s+/g, ' ').trim()
      let m: RegExpMatchArray | null
      if ((m = what.match(/^primary\s+key\s*(?:clustered\s+|nonclustered\s+)?\(([^)]*)\)/i))) {
        const t = findTable(tables, { schema, table })
        for (const c of m[1].split(',').map(unq)) { const f = t?.fields.find((x) => norm(x.name) === norm(c)); if (f) f.pk = true }
        continue
      }
      if ((m = what.match(FOREIGN))) {
        const cols = m[1].split(',').map(unq), to = tableName(m[2]), tcols = (m[3] ?? '').split(',').map(unq)
        cols.forEach((c, i) => refs.push({ from: { schema, table, field: c }, to: { ...to, field: tcols[i] || undefined } }))
        continue
      }
    }
    // Settings, schemas and transactions say nothing about the model; anything else is worth a mention.
    if (!/^(set|use|begin|commit|start|create\s+(schema|database|extension|sequence)|drop|comment|select|alter\s+(schema|sequence|database)|grant|revoke|go\b)/i.test(bare)) ignored++
  }
  for (const r of refs) attachRef(tables, r.from, r.to, warnings)
  if (ignored && tables.length) warnings.push(`${ignored} other statement${ignored > 1 ? 's' : ''} (indexes, settings, views and the like) were ignored.`)
  return { format: 'sql', tables, warnings }
}

/** Splits a column definition into words, keeping quoted names and parenthesized sizes together. */
function splitWords(x: string): string[] {
  const out: string[] = []
  let cur = '', q = '', depth = 0
  for (const ch of x) {
    if (q) { cur += ch; if (ch === q) q = ''; continue }
    if (ch === '"' || ch === "'" || ch === '`') { q = ch; cur += ch; continue }
    if (ch === '[' && !cur) { q = ']'; cur += ch; continue }
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (/\s/.test(ch) && depth === 0) { if (cur) out.push(cur); cur = ''; continue }
    cur += ch
  }
  if (cur) out.push(cur)
  // "varchar (255)" reads as one type word.
  return out.reduce<string[]>((acc, w) => (w.startsWith('(') && acc.length ? [...acc.slice(0, -1), acc.at(-1) + w] : [...acc, w]), [])
}

/** Keeps a note that says the field holds another system's id. */
function noteRef(f: ParsedField, text: string) {
  const m = text.match(/\bid (?:of|in|from) (.+)$/i)
  if (m) { f.refText = m[1].trim().replace(/[.,;]+$/, ''); f.xref = true }
}

// ---------- DBML ----------

function stripDbmlComments(src: string): string {
  let out = '', q = ''
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (q) { out += ch; if (ch === q && src[i - 1] !== '\\') q = ''; continue }
    if (ch === "'" || ch === '"' || ch === '`') { q = ch; out += ch; continue }
    if (ch === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? src.length : e - 1; continue }
    if (ch === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 1; continue }
    out += ch
  }
  return out
}

/** "a.b.c" or a.b.(c, d) into a table ref. */
function dbmlEndpoint(x: string): TableRef {
  const parts = splitDotted(x.replace(/\(.*\)/, (m) => m.slice(1, -1).split(',')[0]))
  const field = parts.pop()
  const { schema, table } = tableName(parts.join('.'))
  return { schema, table, field }
}

function parseDbml(src0: string): ParsedErd {
  const src = stripDbmlComments(src0)
  const tables: ParsedTable[] = []
  const warnings: string[] = []
  const refs: { from: TableRef; to: TableRef }[] = []
  const aliases = new Map<string, string>()

  const addRef = (a: string, op: string, b: string) => {
    const l = dbmlEndpoint(a), r = dbmlEndpoint(b)
    if (op === '<>') { warnings.push(`Skipped a many-to-many link between ${l.table} and ${r.table}.`); return }
    // ">" and "-": the left side holds the key. "<": the right side does.
    if (op === '<') refs.push({ from: r, to: l })
    else refs.push({ from: l, to: r })
  }

  const lines = src.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue
    let m: RegExpMatchArray | null
    if ((m = line.match(/^Table\s+(.+?)(?:\s+as\s+(\S+))?\s*(\[[^\]]*\])?\s*\{\s*$/i))) {
      const { schema, table } = tableName(m[1])
      const t: ParsedTable = { schema, name: table, fields: [] }
      if (m[2]) aliases.set(unq(m[2]), table)
      const note = m[3]?.match(/note\s*:\s*(['"])(.*?)\1/i)?.[2]
      if (note && norm(note).endsWith(norm(table)) && norm(note) !== norm(table)) t.systemName = note.slice(0, note.length - table.length).trim()
      // Read the table body up to its closing brace, skipping nested blocks such as indexes.
      let depth = 1
      for (i++; i < lines.length && depth > 0; i++) {
        const l = lines[i].trim()
        if (!l) continue
        if (l.startsWith('}')) { depth--; if (depth === 0) break; continue }
        if (/\{\s*$/.test(l) || /^(indexes|Note)\s*\{/i.test(l)) { depth++; continue }
        if (depth > 1) { if (/\}/.test(l)) depth--; continue }
        if (/^note\s*:/i.test(l)) continue
        const fm = l.match(/^("[^"]+"|`[^`]+`|\S+)\s+("[^"]+"|[^\s[]+(?:\s*\([^)]*\))?)\s*(\[(.*)\])?/)
        if (!fm) { warnings.push(`Skipped a line in ${table}: ${l.slice(0, 60)}`); continue }
        const f: ParsedField = { name: unq(fm[1]), rawType: unq(fm[2]) }
        const opts = fm[4] ? splitTop(fm[4], ',').map((o) => o.trim()) : []
        for (const o of opts) {
          if (/^(pk|primary key)$/i.test(o)) f.pk = true
          const r = o.match(/^ref\s*:\s*(<>|>|<|-)\s*(.+)$/i)
          if (r) addRef(`${m[1]}.${fm[1]}`, r[1], r[2])
          const n = o.match(/^note\s*:\s*(['"])(.*)\1$/i)
          if (n) noteRef(f, n[2])
        }
        t.fields.push(f)
      }
      tables.push(t)
      continue
    }
    if ((m = line.match(/^Ref(?:\s+[^:{]+)?\s*:\s*(.+?)\s*(<>|>|<|-)\s*(.+?)(?:\s*\[.*\])?$/i))) { addRef(m[1], m[2], m[3]); continue }
    if (/^Ref\b[^{]*\{\s*$/i.test(line)) {
      for (i++; i < lines.length && !/^\s*\}/.test(lines[i]); i++) {
        const r = lines[i].trim().match(/^(.+?)\s*(<>|>|<|-)\s*(.+?)(?:\s*\[.*\])?$/)
        if (r) addRef(r[1], r[2], r[3])
      }
      continue
    }
    if (/^(Enum|TableGroup|Project|Note|TablePartial|Records)\b[^{]*\{.*\}\s*$/i.test(line)) continue
    if (/^(Enum|TableGroup|Project|Note|TablePartial|Records)\b.*\{\s*$/i.test(line)) {
      let depth = 1
      for (i++; i < lines.length && depth > 0; i++) {
        depth += (lines[i].match(/\{/g) ?? []).length - (lines[i].match(/\}/g) ?? []).length
        if (depth <= 0) break
      }
      continue
    }
    if (line === '}') continue
    warnings.push(`Skipped a line I couldn't read: ${line.slice(0, 80)}`)
  }
  for (const r of refs) {
    const resolve = (x: TableRef) => ({ ...x, table: aliases.get(x.table) ?? x.table })
    attachRef(tables, resolve(r.from), resolve(r.to), warnings)
  }
  return { format: 'dbml', tables, warnings }
}

// ---------- Mermaid erDiagram ----------

function parseMermaidEr(src: string): ParsedErd {
  const tables: ParsedTable[] = []
  const warnings: string[] = []
  const byKey = new Map<string, ParsedTable>()
  const fks = new Set<ParsedField>()
  const rels: { a: string; b: string; left: string; right: string; dotted: boolean; label: string }[] = []

  const ensure = (key: string, label?: string) => {
    let t = byKey.get(key)
    if (!t) {
      t = { name: key, fields: [] }
      byKey.set(key, t)
      tables.push(t)
    }
    if (label) {
      // This app's exports label entities "System: Entity".
      const m = label.match(/^(.+?):\s*(.+)$/)
      if (m) { t.systemName = m[1].trim(); t.schema = m[1].trim(); t.name = m[2].trim() } else t.name = label.trim()
    }
    return t
  }

  const lines = src.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line || line.startsWith('%%') || /^erDiagram\b/.test(line) || /^(direction|title|accTitle|accDescr|style|classDef|class)\b/.test(line)) continue
    let m: RegExpMatchArray | null
    if ((m = line.match(/^([\w-]+|"[^"]+")\s*(?:\[\s*"?([^"\]]*)"?\s*\])?\s*\{\s*$/))) {
      const t = ensure(unq(m[1]), m[2])
      for (i++; i < lines.length && !/^\s*\}/.test(lines[i]); i++) {
        const l = lines[i].trim()
        if (!l || l.startsWith('%%')) continue
        const a = l.match(/^(\S+)\s+(\S+)((?:\s+(?:PK|FK|UK)\s*,?)*)\s*(?:"([^"]*)")?\s*$/i)
        if (!a) { warnings.push(`Skipped an attribute of ${t.name}: ${l.slice(0, 60)}`); continue }
        const comment = a[4]
        // Our exports put a field's real name in the comment when it isn't a plain identifier.
        const plainComment = comment && !/\bid (of|in|from)\b/i.test(comment) && norm(comment) === norm(a[2]) ? comment : undefined
        const f: ParsedField = { name: plainComment ?? a[2], rawType: a[1] }
        if (/\bPK\b/i.test(a[3])) f.pk = true
        if (/\bFK\b/i.test(a[3])) fks.add(f)
        if (comment) noteRef(f, comment)
        t.fields.push(f)
      }
      continue
    }
    if ((m = line.match(/^([\w-]+|"[^"]+")\s*(?:\[\s*"?([^"\]]*)"?\s*\])\s*$/))) { ensure(unq(m[1]), m[2]); continue }
    if ((m = line.match(/^([\w-]+|"[^"]+")\s+([|}o]{2})(--|\.\.)([|{o]{2})\s+([\w-]+|"[^"]+")\s*:\s*(.*)$/))) {
      ensure(unq(m[1])); ensure(unq(m[5]))
      rels.push({ a: unq(m[1]), b: unq(m[5]), left: m[2], right: m[4], dotted: m[3] === '..', label: unq(m[6]) })
      continue
    }
    warnings.push(`Skipped a line I couldn't read: ${line.slice(0, 80)}`)
  }

  for (const r of rels) {
    const A = byKey.get(r.a)!, B = byKey.get(r.b)!
    // The side that can have many rows holds the key: "}o" on the left, "o{" on the right.
    const aMany = r.left.includes('}'), bMany = r.right.includes('{')
    const pairs: [ParsedTable, ParsedTable][] = aMany && !bMany ? [[A, B]] : bMany && !aMany ? [[B, A]] : [[A, B], [B, A]]
    let done = false
    for (const [child, parent] of pairs) {
      const fs = child.fields
      const open = fs.filter((x) => fks.has(x) && !x.ref)
      const f = fs.find((x) => norm(x.name) === norm(r.label))
        ?? open.find((x) => norm(x.name).includes(norm(parent.name).replace(/s$/, '')))
        ?? (open.length === 1 ? open[0] : undefined)
      if (f) {
        f.ref = { schema: parent.schema, table: parent.name }
        if (r.dotted && parent.schema !== child.schema) f.xref = true
        done = true
        break
      }
    }
    if (!done) warnings.push(`The link "${r.label}" between ${A.name} and ${B.name} names no key field, so it was left out.`)
  }
  return { format: 'mermaid', tables, warnings }
}

// ---------- Data dictionary (CSV, TSV, Excel) ----------

export function parseDelimited(text: string): string[][] {
  const t = text.replace(/^﻿/, '')
  const first = t.split(/\r?\n/)[0] ?? ''
  const sep = first.includes('\t') ? '\t' : (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ','
  const rows: string[][] = []
  let row: string[] = [], cell = '', q = false
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (q) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') q = false
      else cell += ch
      continue
    }
    if (ch === '"' && cell === '') { q = true; continue }
    if (ch === sep) { row.push(cell); cell = ''; continue }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
      continue
    }
    cell += ch
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((c) => c.trim()))
}

const COLS = {
  system: /^(system|application|app|source|schema|database)( name)?$/,
  entity: /^(entity|table|object|record( type)?)( name)?$/,
  concept: /^(concept|business object|domain)$/,
  field: /^(field|column|attribute|property)( name)?$/,
  type: /^(type|data ?type|datatype)$/,
  key: /^(key|key type|pk\/fk|constraint)$/,
  ref: /^(references?|refers to|lookup|foreign table|related (entity|table|object)|target)$/,
}

function parseDictionary(src: string): ParsedErd {
  const rows = parseDelimited(src)
  const warnings: string[] = []
  const header = rows[0].map((h) => h.trim().toLowerCase())
  const col = Object.fromEntries(Object.entries(COLS).map(([k, re]) => [k, header.findIndex((h) => re.test(h))])) as Record<keyof typeof COLS, number>
  if (col.entity < 0 || col.field < 0) throw new Error('The data dictionary needs an Entity (or Table) column and a Field (or Column) column.')
  const tables: ParsedTable[] = []
  const get = (r: string[], k: keyof typeof COLS) => (col[k] >= 0 ? (r[col[k]] ?? '').trim() : '')
  for (const r of rows.slice(1)) {
    const ent = get(r, 'entity'), name = get(r, 'field')
    if (!ent || !name) continue
    const sys = get(r, 'system') || undefined
    let t = tables.find((x) => x.name === ent && x.schema === sys)
    if (!t) { t = { schema: sys, systemName: sys, name: ent, fields: [] }; tables.push(t) }
    if (!t.concept && get(r, 'concept')) t.concept = get(r, 'concept')
    const key = get(r, 'key').toLowerCase()
    const f: ParsedField = { name, rawType: get(r, 'type') || undefined }
    if (/primary|^pk$|^p$/.test(key)) f.pk = true
    const ref = get(r, 'ref')
    if (ref) {
      f.refText = ref
      if (/cross|xref|external|other system/.test(key)) f.xref = true
    }
    t.fields.push(f)
  }
  return { format: 'dictionary', tables, warnings }
}

/**
 * Turns an Excel workbook into tab-separated text: the sheet whose header has Entity and Field
 * columns (such as the "Data dictionary" sheet of this app's mapping export), else the first.
 */
export function xlsxToText(data: Uint8Array): string {
  const files = unzipSync(data)
  const read = (p: string) => (files[p] ? strFromU8(files[p]) : '')
  const shared = [...read('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xmlText(m[1]))
  const wb = read('xl/workbook.xml'), rels = read('xl/_rels/workbook.xml.rels')
  const sheets = [...wb.matchAll(/<sheet\b[^>]*name="([^"]*)"[^>]*r:id="([^"]*)"/g)].map((m) => {
    const target = rels.match(new RegExp(`Id="${m[2]}"[^>]*Target="([^"]*)"`))?.[1] ?? rels.match(new RegExp(`Target="([^"]*)"[^>]*Id="${m[2]}"`))?.[1] ?? ''
    return { name: unescapeXml(m[1]), path: target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}` }
  })
  const toRows = (xml: string) => [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((r) => {
    const out: string[] = []
    for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = c[1].match(/r="([A-Z]+)\d+"/)?.[1]
      const idx = ref ? [...ref].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : out.length
      const t = c[1].match(/t="(\w+)"/)?.[1]
      const inner = c[2] ?? ''
      const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1]
      out[idx] = t === 's' ? shared[Number(v)] ?? '' : t === 'inlineStr' ? xmlText(inner) : unescapeXml(v ?? '')
    }
    return Array.from(out, (x) => (x ?? '').replace(/[\t\r\n]+/g, ' '))
  })
  const all = sheets.map((s) => ({ ...s, rows: toRows(read(s.path)) }))
  const pick = all.find((s) => {
    const h = (s.rows[0] ?? []).map((x) => x.trim().toLowerCase())
    return h.some((x) => COLS.entity.test(x)) && h.some((x) => COLS.field.test(x))
  }) ?? all[0]
  if (!pick) throw new Error('That workbook has no sheets I could read.')
  return pick.rows.map((r) => r.join('\t')).join('\n') + '\n'
}

const unescapeXml = (x: string) => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const xmlText = (x: string) => unescapeXml([...x.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''))

// ---------- Types ----------

/** Maps a database type to the app's plain vocabulary: string, email, number, currency, date, datetime, boolean. */
export function normalizeType(raw: string | undefined, fieldName: string): string | undefined {
  if (!raw) return undefined
  const t = raw.toLowerCase().trim()
  let out: string
  if (['string', 'email', 'number', 'currency', 'date', 'datetime', 'boolean'].includes(t)) out = t
  else if (/^(money|smallmoney)\b/.test(t) || /^(decimal|numeric|number)\s*\(\s*\d+\s*,\s*[24]\s*\)/.test(t)) out = 'currency'
  else if (/^(bool|boolean|bit)\b/.test(t) || /^tinyint\s*\(\s*1\s*\)/.test(t)) out = 'boolean'
  else if (/^(timestamp|datetime|datetime2|datetimeoffset|smalldatetime|timestamptz)\b/.test(t)) out = 'datetime'
  else if (/^date\b/.test(t)) out = 'date'
  else if (/^(int|integer|bigint|smallint|tinyint|mediumint|serial|bigserial|smallserial|decimal|numeric|number|float|double|real|dec)\b/.test(t)) out = 'number'
  else out = 'string'
  if (out === 'string' && /e-?mail/i.test(fieldName)) out = 'email'
  return out
}

// ---------- Planning and merging ----------

/** Words that suggest which shared concept an entity stands for. */
const CONCEPT_WORDS: { concept: string; icon: string; words: string[] }[] = [
  { concept: 'person', icon: 'person', words: ['contact', 'lead', 'person', 'people', 'individual', 'prospect', 'customer contact', 'employee', 'patient', 'member', 'user'] },
  { concept: 'company', icon: 'company', words: ['account', 'company', 'organization', 'organisation', 'org', 'customer', 'client', 'vendor', 'supplier', 'partner', 'business'] },
  { concept: 'deal', icon: 'deal', words: ['opportunity', 'deal', 'order', 'sales order', 'salesorder', 'quote', 'purchase order', 'booking'] },
  { concept: 'agreement', icon: 'agreement', words: ['contract', 'agreement', 'subscription', 'envelope', 'policy'] },
]

export const NEW_SYSTEM = '__new__'
export const NEW_CONCEPT = '__new__'

export interface SystemGroup {
  /** Grouping key: the normalized schema, or '' for tables without one. */
  key: string
  /** What the file calls the system, if anything. */
  label?: string
  tables: number
  /** The participant it matches by name or id, if any. */
  match?: Participant
}

export interface TablePlan {
  /** Index into parsed.tables. */
  index: number
  group: string
  name: string
  fields: number
  conceptGuess: string
}

export interface ErdPlan { groups: SystemGroup[]; tables: TablePlan[] }

export interface ErdChoices {
  /** Per group key: an existing participant id, or NEW_SYSTEM with a name. */
  systems: Record<string, { target: string; name: string }>
  /** Per table index: a concept id, '' for none, or NEW_CONCEPT. */
  concepts: Record<number, string>
  /** Drop fields of matching entities that the ERD doesn't list. */
  removeMissing: boolean
}

const groupKey = (t: ParsedTable) => (t.schema ? norm(t.schema) : '')

export function matchParticipant(s: Scenario, label: string): Participant | undefined {
  const n = norm(label)
  if (!n) return undefined
  return s.participants.find((p) => p.kind !== 'person' && (norm(p.name) === n || norm(p.id) === n || norm(p.detail ?? '').replace(/^eg/, '') === n))
}

/** Guesses a concept for an entity: one already tied to an entity with that name, else from its name's words. */
export function guessConcept(s: Scenario, name: string, hint?: string): string {
  if (hint) {
    const c = s.concepts.find((x) => norm(x.name) === norm(hint) || norm(x.id) === norm(hint))
    if (c) return c.id
  }
  const twin = s.entities.find((e) => e.conceptId && sameName(e.name, name))
  if (twin) return twin.conceptId!
  // The last word names the thing: "sales_order" is an order, "order_line" is not.
  const spaced = ` ${name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `
  for (const g of CONCEPT_WORDS) {
    if (g.words.some((w) => spaced.endsWith(` ${w} `) || spaced.endsWith(` ${w}s `))) {
      const c = s.concepts.find((x) => x.id === g.concept || norm(x.name) === g.concept)
      if (c) return c.id
    }
  }
  return ''
}

export function planErd(s: Scenario, d: ParsedErd): ErdPlan {
  const groups = new Map<string, SystemGroup>()
  for (const t of d.tables) {
    const key = groupKey(t)
    const g = groups.get(key) ?? { key, label: t.systemName ?? t.schema, tables: 0 }
    g.tables++
    groups.set(key, g)
  }
  for (const g of groups.values()) g.match = g.label ? matchParticipant(s, g.label) : undefined
  const tables = d.tables.map((t, index) => ({
    index, group: groupKey(t), name: t.name, fields: t.fields.length, conceptGuess: guessConcept(s, t.name, t.concept),
  }))
  return { groups: [...groups.values()], tables }
}

/** Default choices: matched systems where found, else a new system named after the schema. */
export function defaultChoices(plan: ErdPlan): ErdChoices {
  const systems: ErdChoices['systems'] = {}
  for (const g of plan.groups) {
    systems[g.key] = g.match
      ? { target: g.match.id, name: g.match.name }
      : { target: NEW_SYSTEM, name: g.label ? titleCase(g.label) : 'Imported system' }
  }
  return { systems, concepts: Object.fromEntries(plan.tables.map((t) => [t.index, t.conceptGuess])), removeMissing: false }
}

const titleCase = (x: string) => {
  const w = x.replace(/[_-]+/g, ' ').trim()
  return w.length <= 4 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)
}

export interface ErdSummary {
  tables: number
  merged: string[]
  added: string[]
  fieldsAdded: number
  fieldsUpdated: number
  fieldsRemoved: number
  links: number
  crossLinks: number
  newSystems: string[]
  newConcepts: string[]
  unresolved: string[]
}

const PALETTE = ['#0e9384', '#2f6fde', '#d98a06', '#c8371e', '#7a5af5', '#3d8b2f', '#d6336c', '#5c6b7a']

/**
 * Merges the parsed tables into the scenario. Tables land in the system chosen for their group;
 * a table whose name matches an entity there updates it (new fields added, types and keys taken
 * from the ERD), others become new entities. Links resolve after every table has a home.
 */
export function applyErd(current: Scenario, d: ParsedErd, choices: ErdChoices): { scenario: Scenario; summary: ErdSummary } {
  let s: Scenario = { ...current, participants: [...current.participants], entities: [...current.entities], concepts: [...current.concepts] }
  const summary: ErdSummary = { tables: d.tables.length, merged: [], added: [], fieldsAdded: 0, fieldsUpdated: 0, fieldsRemoved: 0, links: 0, crossLinks: 0, newSystems: [], newConcepts: [], unresolved: [] }

  // 1. Systems.
  const systemOf = new Map<string, string>()
  for (const [key, c] of Object.entries(choices.systems)) {
    if (c.target !== NEW_SYSTEM && s.participants.some((p) => p.id === c.target)) { systemOf.set(key, c.target); continue }
    const name = c.name.trim() || 'Imported system'
    const existing = s.participants.find((p) => p.kind !== 'person' && norm(p.name) === norm(name))
    if (existing) { systemOf.set(key, existing.id); continue }
    const p: Participant = { id: uid('sys'), name, detail: '', kind: 'app', at: freeSpot(s, 'app') }
    s.participants.push(p)
    systemOf.set(key, p.id)
    summary.newSystems.push(name)
  }

  // 2. Entities, without links yet.
  const entityOf = new Map<number, string>()
  const before = new Set(current.entities.map((e) => e.id))
  d.tables.forEach((t, i) => {
    const sys = systemOf.get(groupKey(t)) ?? systemOf.values().next().value!
    let conceptId = choices.concepts[i] ?? ''
    if (conceptId === NEW_CONCEPT) {
      const words = CONCEPT_WORDS.find((g) => g.words.some((w) => sameName(w, t.name)))
      const c: Concept = {
        id: uid('c'), name: t.name.charAt(0).toUpperCase() + t.name.slice(1).replace(/_/g, ' '),
        color: PALETTE.find((x) => !s.concepts.some((y) => y.color === x)) ?? PALETTE[s.concepts.length % PALETTE.length],
        icon: words?.icon ?? 'order',
      }
      s.concepts.push(c)
      summary.newConcepts.push(c.name)
      conceptId = c.id
    }
    const hit = s.entities.find((e) => e.systemId === sys && sameName(e.name, t.name))
    const incoming: Field[] = t.fields.map((f) => ({
      name: f.name,
      ...(normalizeType(f.rawType, f.name) ? { type: normalizeType(f.rawType, f.name) } : {}),
      ...(f.pk ? { key: 'pk' as const } : {}),
    }))
    if (hit) {
      const fields = [...hit.fields]
      for (const f of incoming) {
        const j = fields.findIndex((x) => norm(x.name) === norm(f.name))
        if (j < 0) { fields.push(f); summary.fieldsAdded++; continue }
        const old = fields[j]
        const next: Field = { ...old, ...(f.type ? { type: f.type } : {}), ...(f.key === 'pk' ? { key: 'pk', ref: undefined } : {}) }
        if (next.type !== old.type || next.key !== old.key) summary.fieldsUpdated++
        fields[j] = next
      }
      s.entities = s.entities.map((e) => (e.id === hit.id ? { ...e, fields, ...(conceptId ? { conceptId } : {}) } : e))
      entityOf.set(i, hit.id)
      summary.merged.push(hit.name)
    } else {
      const e: Entity = { id: `${sys}.${uid('e')}`, systemId: sys, name: t.name, fields: incoming, pos: [0, 0], ...(conceptId ? { conceptId } : {}) }
      if (!e.fields.some((f) => f.key === 'pk')) {
        const id = e.fields.find((f) => /id$/i.test(f.name) && sameName(f.name.replace(/_?id$/i, ''), t.name)) ?? e.fields.find((f) => /^id$/i.test(f.name))
        if (id) id.key = 'pk'
      }
      s.entities.push(e)
      entityOf.set(i, e.id)
      summary.added.push(t.name)
    }
  })

  // 3. Links: a key to another table in the file, else to an entity already in the scenario.
  const label = (e: Entity) => `${s.participants.find((p) => p.id === e.systemId)?.name ?? e.systemId} ${e.name}`
  const resolve = (f: ParsedField, from: Entity): Entity | undefined => {
    if (f.ref) {
      const t = findTable(d.tables, f.ref)
      if (t) return s.entities.find((e) => e.id === entityOf.get(d.tables.indexOf(t)))
      const sys = f.ref.schema ? matchParticipant(s, f.ref.schema)?.id : undefined
      return s.entities.find((e) => e.systemId === (sys ?? from.systemId) && sameName(e.name, f.ref!.table))
        ?? s.entities.find((e) => sameName(e.name, f.ref!.table))
    }
    if (f.refText) {
      const n = norm(f.refText)
      const dotted = f.refText.split('.').length === 2 ? f.refText.split('.')[0] : undefined
      return s.entities.find((e) => norm(label(e)) === n)
        ?? s.entities.find((e) => e.systemId === from.systemId && (sameName(e.name, f.refText!) || (dotted !== undefined && sameName(e.name, dotted))))
        ?? s.entities.find((e) => sameName(e.name, f.refText!) || (dotted !== undefined && sameName(e.name, dotted)))
    }
    return undefined
  }
  d.tables.forEach((t, i) => {
    const id = entityOf.get(i)!
    for (const f of t.fields) {
      if (!f.ref && !f.refText) continue
      const from = s.entities.find((e) => e.id === id)!
      const target = resolve(f, from)
      if (!target) { summary.unresolved.push(`${t.name}.${f.name}`); continue }
      const cross = target.systemId !== from.systemId || f.xref === true
      s.entities = s.entities.map((e) => e.id !== id ? e : {
        ...e,
        fields: e.fields.map((x) => (norm(x.name) !== norm(f.name) || x.key === 'pk' ? x : { ...x, key: cross ? 'xref' : 'fk', ref: target.id })),
      })
      summary.links++
      if (cross) summary.crossLinks++
    }
  })

  // 4. Optionally drop fields the ERD doesn't list from entities it updated.
  if (choices.removeMissing) {
    d.tables.forEach((t, i) => {
      const id = entityOf.get(i)!
      if (!before.has(id)) return
      const keep = new Set(t.fields.map((f) => norm(f.name)))
      for (const f of s.entities.find((e) => e.id === id)!.fields) {
        if (!keep.has(norm(f.name))) { s = deleteField(s, id, f.name); summary.fieldsRemoved++ }
      }
    })
  }

  // 5. Lay out new entities in each system's relationship map.
  s = { ...s, entities: layoutEntities(s.entities, new Set(s.entities.filter((e) => !before.has(e.id)).map((e) => e.id))) }
  summary.merged = [...new Set(summary.merged)]
  return { scenario: s, summary }
}

/**
 * Places new entities by how many links deep they sit within their system: parents in the first
 * column, their children next, and so on. A system's existing entities keep their places and
 * new ones go to the right of them. Tall columns wrap so the map stays readable.
 */
function layoutEntities(all: Entity[], fresh: Set<string>): Entity[] {
  const out = new Map(all.map((e) => [e.id, e]))
  for (const sys of new Set(all.filter((e) => fresh.has(e.id)).map((e) => e.systemId))) {
    const mine = all.filter((e) => e.systemId === sys)
    const old = mine.filter((e) => !fresh.has(e.id))
    const neu = mine.filter((e) => fresh.has(e.id))
    const ids = new Set(mine.map((e) => e.id))
    const depth = new Map<string, number>()
    const level = (e: Entity, seen: Set<string>): number => {
      if (depth.has(e.id)) return depth.get(e.id)!
      if (seen.has(e.id)) return 0
      seen.add(e.id)
      const parents = e.fields.filter((f) => f.key === 'fk' && f.ref && ids.has(f.ref) && f.ref !== e.id).map((f) => out.get(f.ref!)!)
      const d = parents.length ? Math.max(...parents.map((p) => level(p, seen))) + 1 : 0
      depth.set(e.id, d)
      return d
    }
    const startCol = old.length ? Math.max(...old.map((e) => e.pos[0])) + 1 : 0
    const byLevel = new Map<number, Entity[]>()
    for (const e of neu) { const l = level(e, new Set()); byLevel.set(l, [...(byLevel.get(l) ?? []), e]) }
    const perCol = Math.max(3, Math.ceil(Math.sqrt(neu.length)))
    let col = startCol
    for (const l of [...byLevel.keys()].sort((a, b) => a - b)) {
      const list = byLevel.get(l)!
      list.forEach((e, i) => out.set(e.id, { ...e, pos: [col + Math.floor(i / perCol), i % perCol] }))
      col += Math.ceil(list.length / perCol)
    }
  }
  return all.map((e) => out.get(e.id)!)
}

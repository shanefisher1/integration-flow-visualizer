import type { Op, Participant, Scenario, Step } from '../model/types'
import { freeSpot, uid } from '../model/edit'

/**
 * Reads a Mermaid or PlantUML sequence diagram into participants and messages, then turns
 * those into the scenario's flow. Blocks such as alt, loop and par are flattened in order,
 * since playback is one path; their labels are kept in the narration.
 */

export interface ParsedParticipant { id: string; name: string; kind: Participant['kind'] }
export interface ParsedMessage { from: string; to: string; label: string; via: Step['via']; notes: string[]; block?: string }
export interface ParsedDiagram {
  format: 'mermaid' | 'plantuml'
  title?: string
  /** Notes that come before the first message, such as a heading over the whole diagram. */
  intro?: string
  participants: ParsedParticipant[]
  messages: ParsedMessage[]
  warnings: string[]
}

const HUB_WORDS = /\b(hub|ipaas|esb|bus|broker|middleware|integration|mulesoft|boomi|workato|kafka|queue|gateway|api gateway|snaplogic|celigo|tibco|event ?grid|sns|sqs|pub\/?sub)\b/i

function guessKind(name: string, declared?: string): Participant['kind'] {
  const d = declared?.toLowerCase()
  if (d === 'actor') return 'person'
  if (d === 'queue' || d === 'collections') return 'middleware'
  return HUB_WORDS.test(name) ? 'middleware' : 'app'
}

const unquote = (x: string) => x.trim().replace(/^"(.*)"$/, '$1').trim()
const clean = (x: string) => x.replace(/<br\s*\/?>/gi, ' ').replace(/\\n/g, ' ').replace(/#59;/g, ';').replace(/\s+/g, ' ').trim()

/** Pulls the diagram out of a Markdown file's fenced block, if there is one. */
function extract(text: string): string {
  const fence = text.match(/```\s*(mermaid|plantuml|puml)?\s*\n([\s\S]*?)```/i)
  return fence ? fence[2] : text
}

export function detectFormat(text: string): 'mermaid' | 'plantuml' | null {
  const t = extract(text)
  if (/^\s*sequenceDiagram\b/m.test(t)) return 'mermaid'
  if (/@startuml/i.test(t) || /^\s*(actor|participant|boundary|control|entity|database|collections|queue)\s+.+/m.test(t) && /\S\s*-+>/m.test(t)) return 'plantuml'
  if (/\S\s*-+>>?\s*\S+\s*:/m.test(t)) return 'mermaid'
  return null
}

export function parseSequence(text: string): ParsedDiagram {
  const format = detectFormat(text)
  if (!format) throw new Error('That doesn’t look like a Mermaid or PlantUML sequence diagram.')
  return format === 'mermaid' ? parseMermaid(extract(text)) : parsePlantUml(extract(text))
}

class Builder {
  participants: ParsedParticipant[] = []
  messages: ParsedMessage[] = []
  warnings: string[] = []
  title?: string
  blocks: string[] = []
  pendingNotes: string[] = []

  declare(id: string, name: string, declared?: string) {
    const existing = this.participants.find((p) => p.id === id)
    if (existing) { existing.name = name; existing.kind = guessKind(name, declared); return }
    this.participants.push({ id, name, kind: guessKind(name, declared) })
  }
  ensure(id: string) {
    if (!this.participants.some((p) => p.id === id)) this.participants.push({ id, name: id, kind: guessKind(id) })
  }
  message(from: string, to: string, label: string, via: Step['via']) {
    this.ensure(from)
    this.ensure(to)
    const block = this.blocks.filter(Boolean).join(' / ') || undefined
    this.messages.push({ from, to, label: clean(label), via: from === to ? 'internal' : via, notes: [], block })
  }
  note(text: string) {
    const last = this.messages.at(-1)
    if (last) last.notes.push(clean(text))
    else this.pendingNotes.push(clean(text))
  }
  done(format: ParsedDiagram['format']): ParsedDiagram {
    const ppl = new Set(this.participants.filter((p) => p.kind === 'person').map((p) => p.id))
    for (const m of this.messages) if (m.via !== 'internal' && (ppl.has(m.from) || ppl.has(m.to))) m.via = 'human'
    if (!this.messages.length) this.warnings.unshift('No messages were found.')
    const intro = this.pendingNotes.join(' ') || undefined
    return { format, title: this.title, intro, participants: this.participants, messages: this.messages, warnings: this.warnings }
  }
}

function parseMermaid(src: string): ParsedDiagram {
  const b = new Builder()
  const arrow = /^(.+?)\s*(<<-->>|<<->>|-->>|->>|--x|-x|--\)|-\)|-->|->)\s*([+-]?)\s*(.+?)\s*:\s*(.*)$/
  for (const raw of src.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('%%') || /^sequenceDiagram\b/.test(line) || /^(autonumber|activate|deactivate|destroy|link|links|properties|details)\b/.test(line)) continue
    let m: RegExpMatchArray | null
    if ((m = line.match(/^title\s*:?\s*(.+)$/i))) { b.title = clean(m[1]); continue }
    if ((m = line.match(/^(?:create\s+)?(participant|actor)\s+(.+?)(?:@\{(.*)\})?(?:\s+as\s+(.+))?$/))) {
      const id = m[2].trim()
      const type = m[3]?.match(/"type"\s*:\s*"(\w+)"/)?.[1]
      b.declare(unquote(id), clean(unquote(m[4] ?? id)), type ?? m[1])
      continue
    }
    if ((m = line.match(/^(alt|else|opt|loop|par|and|critical|option|break|rect|box)\b\s*(.*)$/))) {
      const label = m[1] === 'rect' || m[1] === 'box' ? '' : clean(`${m[1]} ${m[2]}`)
      if (['else', 'and', 'option'].includes(m[1])) b.blocks[b.blocks.length - 1] = label
      else b.blocks.push(label)
      continue
    }
    if (line === 'end') { b.blocks.pop(); continue }
    if ((m = line.match(/^note\s+(?:over|left of|right of)\s+[^:]+:\s*(.*)$/i))) { b.note(m[1]); continue }
    if ((m = line.match(arrow))) {
      const a = m[2]
      const via: Step['via'] = a.includes(')') ? 'event' : a.startsWith('--') ? 'api' : 'api'
      b.message(unquote(m[1]), unquote(m[4]), m[5], via)
      continue
    }
    b.warnings.push(`Skipped a line I couldn't read: ${line.slice(0, 80)}`)
  }
  return b.done('mermaid')
}

function parsePlantUml(src: string): ParsedDiagram {
  const b = new Builder()
  const lines = src.split(/\r?\n/)
  const idOf = (x: string) => unquote(x)
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim()
    if (!line || line.startsWith("'") || /^@(start|end)uml/i.test(line) || /^(skinparam|hide|show|autonumber|activate|deactivate|destroy|create|return|footer|header|legend|end legend|newpage|!|\.\.\.|\|\|\||==|left to right|scale)/i.test(line)) continue
    let m: RegExpMatchArray | null
    if ((m = line.match(/^title\s+(.+)$/i))) { b.title = clean(m[1]); continue }
    if ((m = line.match(/^(actor|participant|boundary|control|entity|database|collections|queue)\s+(.+?)$/i))) {
      // Forms: X | "Name" as X | X as "Name" | X as Name; trailing #color or order N.
      const rest = m[2].replace(/\s+(order\s+\d+|#\w+)\s*$/i, '').replace(/\s+(order\s+\d+|#\w+)\s*$/i, '')
      const as = rest.match(/^(.+?)\s+as\s+(.+)$/i)
      let id: string, name: string
      if (as) {
        const left = as[1].trim(), right = as[2].trim()
        if (left.startsWith('"')) { name = unquote(left); id = unquote(right) } else { id = unquote(left); name = unquote(right) }
      } else { id = unquote(rest); name = id }
      b.declare(id, clean(name), m[1])
      continue
    }
    if ((m = line.match(/^(alt|else|opt|loop|par|group|critical|break)\b\s*(.*)$/i))) {
      const label = clean(`${m[1].toLowerCase()} ${m[2]}`)
      if (m[1].toLowerCase() === 'else') b.blocks[b.blocks.length - 1] = label
      else b.blocks.push(label)
      continue
    }
    if (/^end$/i.test(line)) { b.blocks.pop(); continue }
    if ((m = line.match(/^(?:h|r)?note\s+(?:over|left of|right of|left|right)\b[^:]*?(?::\s*(.*))?$/i))) {
      if (m[1] !== undefined) { b.note(m[1]); continue }
      const body: string[] = []
      while (++i < lines.length && !/^\s*end\s*(note|hnote|rnote)\s*$/i.test(lines[i])) body.push(lines[i].trim())
      b.note(body.join(' '))
      continue
    }
    if (/^ref\s+over/i.test(line)) continue
    // Strip arrow colors and styles such as -[#red]> or -[bold]->.
    line = line.replace(/-\[[^\]]*\]/g, '-')
    if ((m = line.match(/^("[^"]+"|[^\s<>-]+(?:\s+[^\s<>-]+)*?)\s*(<<?-{1,2}[ox]?|[ox]?-{1,2}>>?[ox]?|-{1,2}\\\\|-{1,2}\/\/)\s*("[^"]+"|[^:]+?)\s*(?::\s*(.*))?$/))) {
      const a = m[2]
      const reverse = a.startsWith('<')
      const from = idOf(reverse ? m[3] : m[1]), to = idOf(reverse ? m[1] : m[3])
      const via: Step['via'] = a.includes('>>') || a.includes('\\\\') || a.includes('//') ? 'event' : 'api'
      b.message(from, to, m[4] ?? '', via)
      continue
    }
    b.warnings.push(`Skipped a line I couldn't read: ${line.slice(0, 80)}`)
  }
  return b.done('plantuml')
}

// ---------- Applying an import ----------

export type ImportMode = 'update' | 'new'

export interface ImportSummary {
  steps: number
  matched: string[]
  added: string[]
  recordsCreated: number
  /** Participants kept from the scenario that the diagram doesn't use. */
  unused: string[]
  /** Mappings still tied to a step after the import. */
  relinked: number
}

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Builds a scenario from a parsed diagram. In "update" mode, participants are matched to the
 * current scenario's by name or id, so their schemas, icons and positions carry over; steps are
 * replaced, and mappings stay but lose their step links. In "new" mode everything starts fresh.
 */
/** The current participant a diagram participant stands for: same name, id, or product name. */
export function matchParticipant(current: Scenario, p: { id: string; name: string }): Participant | undefined {
  const product = (x: Participant) => norm((x.detail ?? '').replace(/^e\.?g\.?\s*/i, ''))
  return current.participants.find((x) => norm(x.name) === norm(p.name) || (p.id.length > 1 && norm(x.id) === norm(p.id)) || (product(x) !== '' && product(x) === norm(p.name)))
}

/**
 * Builds a scenario from a parsed diagram. In "update" mode, participants are matched to the
 * current scenario's by name or id (or as `assign` says: an existing participant id, or '' for a
 * new one), so their schemas, icons and positions carry over; steps are replaced, and mappings
 * stay but lose their step links. In "new" mode everything starts fresh.
 */
export function applyImport(current: Scenario, d: ParsedDiagram, mode: ImportMode, assign: Record<string, string> = {}): { scenario: Scenario; summary: ImportSummary } {
  const base: Scenario = mode === 'new'
    ? { id: uid('scn'), name: d.title ?? 'Imported flow', summary: d.intro ?? '', participants: [], entities: [], concepts: current.concepts, steps: [], mappings: [] }
    : { ...current, name: d.title ?? current.name, summary: d.intro ?? current.summary }
  const participants = [...base.participants]
  const idMap = new Map<string, string>()
  const matched: string[] = [], added: string[] = []

  for (const p of d.participants) {
    const chosen = assign[p.id]
    const hit = mode === 'new' ? undefined
      : chosen !== undefined ? participants.find((x) => x.id === chosen)
      : matchParticipant({ ...base, participants }, p)
    if (hit) { idMap.set(p.id, hit.id); matched.push(hit.name); continue }
    const np: Participant = { id: uid(p.kind === 'person' ? 'p' : 'sys'), name: p.name, detail: '', kind: p.kind, at: [0, 0] }
    np.at = freeSpot({ ...base, participants }, p.kind)
    participants.push(np)
    idMap.set(p.id, np.id)
    added.push(p.name)
  }

  // Token colors for messages without record changes: words in the label that name a known
  // entity (from any system, so "sales order" finds Deal) or a concept.
  const words = (x: string) => new Set(x.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))
  const guessCarries = (label: string): string[] => {
    const w = words(label)
    const out = new Set<string>()
    for (const e of current.entities) {
      if (e.conceptId && [...words(e.name)].every((x) => w.has(x) || w.has(`${x}s`))) out.add(e.conceptId)
    }
    for (const c of base.concepts) if (words(c.name).size && [...words(c.name)].every((x) => w.has(x))) out.add(c.id)
    return [...out]
  }

  // Our own exports write "Creates <Entity> <key>" notes; turn those back into record changes.
  let recordsCreated = 0
  const steps: Step[] = d.messages.map((m) => {
    const from = idMap.get(m.from)!, to = idMap.get(m.to)!
    const ops: Op[] = []
    const narration: string[] = []
    for (const note of m.notes) {
      const c = note.match(/^Creates\s+(.+?)(?:\s+(\S*\d\S*))?$/i)
      const ent = c && base.entities.find((e) => e.systemId === to && norm(e.name) === norm(c[1]))
      if (ent) {
        const pk = ent.fields.find((f) => f.key === 'pk')?.name
        ops.push({ op: 'create', rec: uid('r'), entity: ent.id, values: pk && c![2] ? { [pk]: c![2] } : {} })
        recordsCreated++
      } else if (!/^Updates\s/i.test(note) || !base.entities.length) narration.push(note)
    }
    if (m.block) narration.unshift(`(${m.block})`)
    const carries = ops.length ? undefined : guessCarries(m.label)
    return {
      id: uid('s'), from, to, via: from === to ? 'internal' : m.via, label: m.label || 'Message',
      narration: narration.join(' '), ops, ...(carries?.length ? { carries } : {}),
    }
  })

  // Keep a mapping's step link when the diagram has the same message between the same participants.
  const relink = (stepId?: string) => {
    const old = stepId ? base.steps.find((x) => x.id === stepId) : undefined
    return old ? steps.find((n) => n.from === old.from && n.to === old.to && norm(n.label) === norm(old.label))?.id : undefined
  }
  if (mode === 'new') layoutFresh(participants)
  const scenario: Scenario = {
    ...base,
    participants,
    steps,
    mappings: base.mappings.map((x) => ({ ...x, stepId: relink(x.stepId) })),
  }
  const used = new Set(steps.flatMap((x) => [x.from, x.to]))
  return {
    scenario,
    summary: {
      steps: steps.length, matched: [...new Set(matched)], added, recordsCreated,
      unused: participants.filter((p) => !used.has(p.id)).map((p) => p.name),
      relinked: scenario.mappings.filter((x) => x.stepId).length,
    },
  }
}

/**
 * Lays out a fresh map in order of first appearance: people down the left, systems across the
 * rest, alternating between two rows so participants that talk in sequence sit near each other.
 */
function layoutFresh(ps: Participant[]) {
  const people = ps.filter((p) => p.kind === 'person')
  const systems = ps.filter((p) => p.kind !== 'person')
  people.forEach((p, i) => {
    p.at = [90, people.length === 1 ? 160 : Math.round(110 + (i * 340) / (people.length - 1))]
  })
  const oneRow = systems.length <= 3
  const cols = oneRow ? systems.length : Math.ceil(systems.length / 2)
  systems.forEach((p, i) => {
    const col = oneRow ? i : Math.floor(i / 2)
    const x = cols <= 1 ? 620 : Math.round(340 + (col * 550) / (cols - 1))
    const y = oneRow ? 280 : i % 2 === 0 ? 140 : 420
    p.at = [x, y]
  })
}

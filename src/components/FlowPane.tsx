import { useRef, useState } from 'react'
import type { Concept, Participant, Scenario, Step } from '../model/types'
import {
  currentStepIndex, entityIndex, landedCount, stepConcepts, travelProgress, type Snapshot,
} from '../engine/timeline'
import { SvgIcon } from './Icon'

const W = 1000
const H = 560
const TILE_W = 172
const TILE_H = 92

type Pt = [number, number]

/** A gentle curve between two participants, bowed to one side so return trips don't overlap. */
function curve(a: Pt, b: Pt): { p0: Pt; c: Pt; p1: Pt } {
  const [x0, y0] = a, [x1, y1] = b
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2
  const dx = x1 - x0, dy = y1 - y0
  const len = Math.hypot(dx, dy) || 1
  const bow = Math.min(60, len * 0.14)
  return { p0: a, c: [mx - (dy / len) * bow, my + (dx / len) * bow], p1: b }
}

function at({ p0, c, p1 }: ReturnType<typeof curve>, t: number): Pt {
  const u = 1 - t
  return [u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]]
}

/** Approximate curve length, so the live arrow can draw itself in with a dash offset. */
function curveLength(cv: ReturnType<typeof curve>): number {
  let len = 0
  let prev = cv.p0
  for (let i = 1; i <= 24; i++) {
    const p = at(cv, i / 24)
    len += Math.hypot(p[0] - prev[0], p[1] - prev[1])
    prev = p
  }
  return len
}

const pathD = ({ p0, c, p1 }: ReturnType<typeof curve>) => `M${p0[0]} ${p0[1]} Q${c[0]} ${c[1]} ${p1[0]} ${p1[1]}`

const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2)

export function FlowPane({ scenario, snapshots, t, onMove }: {
  scenario: Scenario
  snapshots: Snapshot[]
  t: number
  /** When set, people and systems can be dragged to new positions. */
  onMove?: (id: string, at: [number, number]) => void
}) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const n = scenario.steps.length
  const idx = currentStepIndex(t, n)
  const landed = landedCount(t, n)
  const snap = snapshots[Math.min(landed, snapshots.length - 1)]
  const progress = travelProgress(t, n)
  const byId = new Map(scenario.participants.map((p) => [p.id, p]))
  const concepts = new Map(scenario.concepts.map((c) => [c.id, c]))
  const ents = entityIndex(scenario)
  const step = scenario.steps[idx] as Step | undefined
  const from = step && byId.get(step.from)
  const to = step && byId.get(step.to)

  // Channels: every pair of participants that talk at some point, drawn faintly as the "wiring".
  const channels = new Map<string, [Participant, Participant]>()
  for (const s of scenario.steps) {
    const a = byId.get(s.from), b = byId.get(s.to)
    if (!a || !b || a === b) continue
    channels.set([a.id, b.id].sort().join('|'), [a, b])
  }

  // Concepts each system holds right now, with a record count, for the badges on its tile.
  const held = new Map<string, Map<string, number>>()
  for (const r of snap.values()) {
    const e = ents.get(r.entity)
    if (!e?.conceptId) continue
    const m = held.get(e.systemId) ?? new Map<string, number>()
    m.set(e.conceptId, (m.get(e.conceptId) ?? 0) + 1)
    held.set(e.systemId, m)
  }

  // Recent trail: the previous few completed messages, fading out.
  const trail = scenario.steps
    .map((s, i) => ({ s, i, a: byId.get(s.from), b: byId.get(s.to) }))
    .filter(({ s, i, a, b }) => a && b && i < idx && i >= idx - 3 && s.from !== s.to)

  const svgPoint = (e: React.PointerEvent): [number, number] => {
    const svg = svgRef.current!
    const m = svg.getScreenCTM()!.inverse()
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m)
    return [Math.round(Math.min(W - 60, Math.max(60, pt.x))), Math.round(Math.min(H - 60, Math.max(50, pt.y)))]
  }
  const drag = onMove && {
    onPointerDown: (id: string) => (e: React.PointerEvent) => {
      (e.target as Element).setPointerCapture?.(e.pointerId)
      setDragging(id)
    },
    onPointerMove: (e: React.PointerEvent) => { if (dragging) onMove(dragging, svgPoint(e)) },
    onPointerUp: () => setDragging(null),
  }

  const cv = from && to ? curve(from.at, to.at) : undefined
  const self = step?.from === step?.to
  const carried = step ? stepConcepts(step, scenario, snapshots[idx]).map((c) => concepts.get(c)!).filter(Boolean) : []
  const arriving = progress >= 1

  return (
    <svg ref={svgRef} className={`flow${onMove ? ' editing' : ''}`} viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label={step && from && to ? `Step ${idx + 1}: ${from.name} to ${to.name}, ${step.label}` : 'Flow map'}
      onPointerMove={drag?.onPointerMove} onPointerUp={drag?.onPointerUp} onPointerLeave={drag?.onPointerUp}>
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" fill="var(--accent)" />
        </marker>
      </defs>

      {[...channels.values()].map(([a, b]) => (
        <path key={a.id + b.id} d={pathD(curve(a.at, b.at))} className="channel" />
      ))}

      {trail.map(({ s, i, a, b }) => (
        <path key={s.id} d={pathD(curve(a!.at, b!.at))}
          className="trail" style={{ opacity: 0.18 + 0.14 * (3 - (idx - i)) }} />
      ))}

      {cv && !self && (
        <path d={pathD(cv)} className="live" markerEnd="url(#arrow)"
          strokeDasharray={curveLength(cv)} strokeDashoffset={curveLength(cv) * (1 - ease(progress))} />
      )}

      {scenario.participants.map((p) => (
        <ParticipantNode key={p.id} p={p} active={p.id === step?.from || p.id === step?.to}
          receiving={arriving && p.id === step?.to} held={held.get(p.id)} concepts={concepts}
          onPointerDown={drag?.onPointerDown(p.id)} dragging={dragging === p.id} />
      ))}

      {from && cv && (self ? (
        <SelfPulse at={from.at} progress={progress} color={carried[0]?.color ?? 'var(--accent)'} />
      ) : (
        !arriving && <Packet at={at(cv, ease(progress))} carried={carried} />
      ))}

      {step && from && to && <Label text={step.label} {...labelPlacement(from, to)} />}
      {n === 0 && <text x={W / 2} y={H - 30} className="node-detail" textAnchor="middle">No steps yet. Add one in the editor.</text>}
    </svg>
  )
}

/** Shrinks long names so they stay inside a tile: full size up to `chars` characters, never below 11px. */
/**
 * Splits a long system name over two lines at the space nearest the middle, so names such as
 * "Salesforce Account & Contract Management" stay inside the tile. Very long names are cut.
 */
function wrapName(name: string): string[] {
  if (name.length <= 16) return [name]
  const spaces = [...name.matchAll(/ /g)].map((m) => m.index!)
  if (!spaces.length) return [name]
  const at = spaces.reduce((b, i) => (Math.abs(i - name.length / 2) < Math.abs(b - name.length / 2) ? i : b))
  const cut = (x: string) => (x.length > 22 ? `${x.slice(0, 21)}…` : x)
  return [cut(name.slice(0, at)), cut(name.slice(at + 1))]
}

const fit = (text: string, chars: number, size: number) => Math.max(11, Math.min(size, (size * chars) / Math.max(1, text.length)))

export const participantIcon = (p: Participant) =>
  p.icon ?? (p.kind === 'person' ? 'user' : p.kind === 'middleware' ? 'hub' : 'app')

function ParticipantNode({ p, active, receiving, held, concepts, onPointerDown, dragging }: {
  p: Participant; active: boolean; receiving: boolean
  held?: Map<string, number>; concepts: Map<string, Concept>
  onPointerDown?: (e: React.PointerEvent) => void; dragging?: boolean
}) {
  const [x, y] = p.at
  const lines = wrapName(p.name)
  const nameSize = Math.min(15, ...lines.map((l) => fit(l, 15, 15)))
  const dragProps = onPointerDown ? { onPointerDown, style: { cursor: dragging ? 'grabbing' : 'grab' } } : {}
  if (p.kind === 'person') {
    return (
      <g className={`node person${active ? ' active' : ''}${receiving ? ' receiving' : ''}`} {...dragProps}>
        <circle cx={x} cy={y} r={38} className="node-bg" />
        <SvgIcon name={participantIcon(p)} x={x} y={y - 2} size={34} strokeWidth={1.6} />
        <text x={x} y={y + 60} className="node-name" textAnchor="middle">{p.name}</text>
        <text x={x} y={y + 78} className="node-detail" textAnchor="middle">{p.detail}</text>
      </g>
    )
  }
  const badges = [...(held ?? new Map()).entries()]
  return (
    <g className={`node ${p.kind}${active ? ' active' : ''}${receiving ? ' receiving' : ''}`} {...dragProps}>
      <rect x={x - TILE_W / 2} y={y - TILE_H / 2} width={TILE_W} height={TILE_H} rx={14} className="node-bg" />
      <SvgIcon name={participantIcon(p)} x={x - TILE_W / 2 + 22} y={y - TILE_H / 2 + 24} size={20} />
      {lines.length === 1 ? (
        <text x={x - TILE_W / 2 + 40} y={y - TILE_H / 2 + 30} className="node-name" textAnchor="start"
          style={{ fontSize: fit(p.name, 13, 17) }}>{p.name}</text>
      ) : (
        <text x={x - TILE_W / 2 + 40} y={y - TILE_H / 2 + 24} className="node-name" textAnchor="start" style={{ fontSize: nameSize }}>
          {lines.map((l, i) => <tspan key={i} x={x - TILE_W / 2 + 40} dy={i ? nameSize * 1.15 : 0}>{l}</tspan>)}
          <title>{p.name}</title>
        </text>
      )}
      <text x={x - TILE_W / 2 + 14} y={y - TILE_H / 2 + (lines.length > 1 ? 58 : 50)} className="node-detail" textAnchor="start">{p.detail}</text>
      {p.kind === 'middleware' && (
        <text x={x - TILE_W / 2 + 14} y={y + TILE_H / 2 - 14} className="node-detail" textAnchor="start">Stores no records</text>
      )}
      {badges.map(([cid, count], i) => {
        const c = concepts.get(cid)!
        const bx = x - TILE_W / 2 + 24 + i * 34
        const by = y + TILE_H / 2 - 20
        return (
          <g key={cid} className="badge">
            <title>{`${count} ${c.name} record${count > 1 ? 's' : ''}`}</title>
            <circle cx={bx} cy={by} r={13} fill={c.color} />
            <SvgIcon name={c.icon} x={bx} y={by} size={15} color="#fff" strokeWidth={2.2} />
            {count > 1 && <text x={bx + 12} y={by - 8} className="badge-count">{count}</text>}
          </g>
        )
      })}
    </g>
  )
}

function Packet({ at: [x, y], carried }: { at: Pt; carried: Concept[] }) {
  const list = carried.length ? carried : []
  const spread = 30
  const x0 = x - ((list.length - 1) * spread) / 2
  return (
    <g className="packet">
      {list.length === 0 && <circle cx={x} cy={y} r={12} fill="var(--accent)" />}
      {list.map((c, i) => (
        <g key={c.id}>
          <circle cx={x0 + i * spread} cy={y} r={19} fill={c.color} className="packet-dot" />
          <SvgIcon name={c.icon} x={x0 + i * spread} y={y} size={20} color="#fff" strokeWidth={2.2} />
        </g>
      ))}
    </g>
  )
}

function SelfPulse({ at: [x, y], progress, color }: { at: Pt; progress: number; color: string }) {
  if (progress >= 1) return null
  return (
    <rect x={x - TILE_W / 2 - 10 * progress} y={y - TILE_H / 2 - 10 * progress}
      width={TILE_W + 20 * progress} height={TILE_H + 20 * progress} rx={18}
      fill="none" stroke={color} strokeWidth={3} opacity={1 - progress} />
  )
}

/** Beside a mostly vertical message; above both endpoints for a mostly horizontal one. */
function labelPlacement(from: Participant, to: Participant): { at: Pt; side: boolean } {
  const top = (p: Participant) => p.at[1] - (p.kind === 'person' ? 38 : TILE_H / 2)
  if (from.id === to.id) return { at: [from.at[0], top(from) - 4], side: false }
  const [x0, y0] = from.at, [x1, y1] = to.at
  if (Math.abs(y1 - y0) > Math.abs(x1 - x0)) return { at: at(curve(from.at, to.at), 0.5), side: true }
  return { at: [(x0 + x1) / 2, Math.min(top(from), top(to)) - 4], side: false }
}

/** The step's label, beside a mostly vertical message or above a mostly horizontal one, clear of the packet. */
function Label({ at: [x, y], text, side }: { at: Pt; text: string; side?: boolean }) {
  const w = text.length * 7.6 + 24
  // Beside the line, on the right unless that runs off the map; above, kept inside the map.
  const right = x + w + 28 <= W - 4
  const cx = side ? (right ? x + w / 2 + 28 : x - w / 2 - 28) : Math.min(W - 4 - w / 2, Math.max(4 + w / 2, x))
  const cy = side ? y + 13 : y - 26
  return (
    <g className="step-label">
      <rect x={cx - w / 2} y={cy - 26} width={w} height={26} rx={13} />
      <text x={cx} y={cy - 8}>{text}</text>
    </g>
  )
}

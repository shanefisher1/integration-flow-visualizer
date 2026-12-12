import { useCallback, useEffect, useRef, useState } from 'react'
import type { Scenario } from './types'
import { leadConversion } from './leadConversion'

const KEY = 'ifv-scenario-v1'
const LIMIT = 200
/** Edits with the same key within this many ms merge into one undo step, so typing undoes per word or so. */
const MERGE_MS = 1000

function load(): Scenario {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return normalize(JSON.parse(raw))
  } catch { /* fall back to the sample */ }
  return leadConversion
}

/** Fills in anything an older or hand-written scenario file may lack. */
export function normalize(x: Partial<Scenario>): Scenario {
  if (!x || !Array.isArray(x.participants) || !Array.isArray(x.steps) || !Array.isArray(x.entities)) {
    throw new Error('This file is not a visualizer scenario.')
  }
  return {
    id: x.id ?? 'scenario', name: x.name ?? 'Untitled', summary: x.summary ?? '',
    participants: x.participants, entities: x.entities, steps: x.steps,
    concepts: x.concepts ?? [], mappings: x.mappings ?? [],
  }
}

/**
 * The scenario being viewed and edited, with undo and redo, saved in this browser as you go.
 */
export function useScenario() {
  const [hist, setHist] = useState(() => ({ past: [] as Scenario[], now: load(), future: [] as Scenario[] }))
  const last = useRef<{ key?: string; at: number }>({ at: 0 })

  useEffect(() => {
    const id = setTimeout(() => {
      try { localStorage.setItem(KEY, JSON.stringify(hist.now)) } catch { /* storage full or blocked */ }
    }, 400)
    return () => clearTimeout(id)
  }, [hist.now])

  /** Apply an edit. Pass a mergeKey (such as a field id) to fold rapid edits of one thing into one undo step. */
  const edit = useCallback((fn: (s: Scenario) => Scenario, mergeKey?: string) => {
    setHist((h) => {
      const next = fn(h.now)
      if (next === h.now) return h
      const now = Date.now()
      const merge = mergeKey !== undefined && last.current.key === mergeKey && now - last.current.at < MERGE_MS
      last.current = { key: mergeKey, at: now }
      return {
        past: merge ? h.past : [...h.past, h.now].slice(-LIMIT),
        now: next,
        future: [],
      }
    })
  }, [])

  const undo = useCallback(() => setHist((h) => (h.past.length
    ? { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], future: [h.now, ...h.future] } : h)), [])
  const redo = useCallback(() => setHist((h) => (h.future.length
    ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1) } : h)), [])
  const replace = useCallback((s: Scenario) => edit(() => s), [edit])

  return {
    scenario: hist.now, edit, undo, redo, replace,
    canUndo: hist.past.length > 0, canRedo: hist.future.length > 0,
    resetToSample: () => replace(leadConversion),
  }
}

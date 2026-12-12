import { useRef, useState } from 'react'
import { exportAnimation, nextPaint, saveFile, type ExportFormat } from '../export/exporter'
import type { Scenario } from '../model/types'
import {
  erdDbml, erdMermaid, erdSql, mappingRows, mappingsXlsx, MAPPING_COLUMNS, sequenceMermaid, sequencePlantUml, toCsv,
} from '../export/documents'

type Area = 'flow' | 'all'
type Status =
  | { kind: 'idle' }
  | { kind: 'running'; done: number; total: number }
  | { kind: 'done'; message: string }
  | { kind: 'error'; message: string }

/**
 * Exports the animation as a GIF or MP4 by stepping playback frame by frame and filming the
 * chosen area. Elements marked no-export, such as the playback controls, are hidden meanwhile.
 */
export function ExportDialog({ open, onClose, n, secondsPerStep, seek, getNode, name, scenario }: {
  scenario: Scenario
  open: boolean
  onClose: () => void
  n: number
  secondsPerStep: number
  seek: (t: number) => void
  getNode: (area: Area) => HTMLElement | null
  name: string
}) {
  const [format, setFormat] = useState<ExportFormat>('mp4')
  const [area, setArea] = useState<Area>('flow')
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [tab, setTab] = useState<'docs' | 'video'>('docs')
  const abort = useRef<AbortController | null>(null)
  const running = status.kind === 'running'
  const seconds = Math.round(n * secondsPerStep + 2)

  const start = async () => {
    const node = getNode(area)
    if (!node) return
    const ac = new AbortController()
    abort.current = ac
    setStatus({ kind: 'running', done: 0, total: 1 })
    document.documentElement.classList.add('exporting')
    await nextPaint()
    try {
      const blob = await exportAnimation({
        node, format, n, secondsPerStep, signal: ac.signal,
        renderAt: async (t) => { seek(t); await nextPaint() },
        onProgress: (done, total) => setStatus({ kind: 'running', done, total }),
      })
      const file = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${area === 'flow' ? 'flow' : 'all-panes'}.${format}`
      await saveFile(blob, file)
      setStatus({ kind: 'done', message: `Saved ${file} (${(blob.size / 1048576).toFixed(1)} MB).` })
    } catch (e) {
      const err = e as { name?: string; code?: string; message?: string }
      if (err.name === 'AbortError') setStatus({ kind: 'idle' })
      else if (err.code === 'declined') setStatus({ kind: 'error', message: 'The download was declined.' })
      else setStatus({ kind: 'error', message: err.message ?? 'Export failed.' })
    } finally {
      document.documentElement.classList.remove('exporting')
      abort.current = null
    }
  }

  if (!open) return null
  const pct = running ? Math.round((status.done / status.total) * 100) : 0

  return (
    <div className="modal-backdrop" onClick={() => !running && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="export-h" onClick={(e) => e.stopPropagation()}>
        <h2 id="export-h">Export</h2>
        <div className="tabs" role="tablist" aria-label="Export type">
          <button type="button" role="tab" className="tab" aria-selected={tab === 'docs'} disabled={running} onClick={() => setTab('docs')}>Diagrams and mappings</button>
          <button type="button" role="tab" className="tab" aria-selected={tab === 'video'} onClick={() => setTab('video')}>Video or GIF</button>
        </div>
        {tab === 'docs' ? <DocExports scenario={scenario} onClose={onClose} /> : <>
        <p className="modal-sub">
          Records the full flow from step 1 to the end at the speed set in the player (about {seconds} seconds at 1×).
        </p>

        <fieldset disabled={running}>
          <legend>Format</legend>
          <label className="opt"><input type="radio" name="fmt" id="fmt-mp4" checked={format === 'mp4'} onChange={() => setFormat('mp4')} />
            <span><b>MP4 video</b><small>Sharp and small. Plays in slides, email and chat.</small></span></label>
          <label className="opt"><input type="radio" name="fmt" id="fmt-gif" checked={format === 'gif'} onChange={() => setFormat('gif')} />
            <span><b>Animated GIF</b><small>Plays anywhere images do, at lower quality and larger size.</small></span></label>
        </fieldset>

        <fieldset disabled={running}>
          <legend>What to record</legend>
          <label className="opt"><input type="radio" name="area" id="area-flow" checked={area === 'flow'} onChange={() => setArea('flow')} />
            <span><b>Data journey only</b><small>The map and the step captions.</small></span></label>
          <label className="opt"><input type="radio" name="area" id="area-all" checked={area === 'all'} onChange={() => setArea('all')} />
            <span><b>All three panes</b><small>Journey, system records and matching records together.</small></span></label>
        </fieldset>

        {running && (
          <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ width: `${pct}%` }} />
            <span>Recording frame {status.done} of {status.total}</span>
          </div>
        )}
        {status.kind === 'done' && <p className="note ok">{status.message}</p>}
        {status.kind === 'error' && <p className="note warn">{status.message}</p>}

        <div className="modal-actions">
          {running
            ? <button type="button" className="btn" onClick={() => abort.current?.abort()}>Cancel</button>
            : <button type="button" className="btn" onClick={onClose}>Close</button>}
          <button type="button" className="btn primary" onClick={start} disabled={running}>
            {running ? 'Recording…' : 'Export'}
          </button>
        </div>
        </>}
      </div>
    </div>
  )
}

const md = (title: string, code: string) => `# ${title}\n\n\`\`\`mermaid\n${code}\`\`\`\n`

/** Diagram and mapping exports: download as a file, or copy the text. */
function DocExports({ scenario: s, onClose }: { scenario: Scenario; onClose: () => void }) {
  const [msg, setMsg] = useState('')
  const slug = s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'scenario'
  const groups: { title: string; note: string; items: { label: string; file: string; make: () => string | Uint8Array; text?: boolean }[] }[] = [
    {
      title: 'Sequence diagram', note: 'Every step in order, with the records each one creates or updates as notes.',
      items: [
        { label: 'Mermaid (.md)', file: `${slug}-sequence.md`, make: () => md(`${s.name}: sequence`, sequenceMermaid(s)), text: true },
        { label: 'PlantUML (.puml)', file: `${slug}-sequence.puml`, make: () => sequencePlantUml(s), text: true },
      ],
    },
    {
      title: 'ERD', note: 'Every system\u2019s entities, fields and keys. Links between systems are drawn as dotted relationships.',
      items: [
        { label: 'Mermaid (.md)', file: `${slug}-erd.md`, make: () => md(`${s.name}: ERD`, erdMermaid(s)), text: true },
        { label: 'DBML (.dbml)', file: `${slug}-erd.dbml`, make: () => erdDbml(s), text: true },
        { label: 'SQL DDL (.sql)', file: `${slug}-erd.sql`, make: () => erdSql(s), text: true },
      ],
    },
    {
      title: 'Source-to-target mapping', note: `${s.mappings.length} field mappings in step order. The Excel file adds a data dictionary sheet.`,
      items: [
        { label: 'Excel (.xlsx)', file: `${slug}-mapping.xlsx`, make: () => mappingsXlsx(s) },
        { label: 'CSV (.csv)', file: `${slug}-mapping.csv`, make: () => toCsv(MAPPING_COLUMNS, mappingRows(s)) },
      ],
    },
  ]
  const download = async (file: string, make: () => string | Uint8Array) => {
    try {
      const data = make()
      await saveFile(new Blob([typeof data === 'string' ? data : data.slice()]), file)
      setMsg(`Saved ${file}.`)
    } catch (e) {
      setMsg((e as { code?: string }).code === 'declined' ? 'The download was declined.' : 'Could not save the file.')
    }
  }
  const copy = async (label: string, make: () => string | Uint8Array) => {
    try {
      await navigator.clipboard.writeText(make() as string)
      setMsg(`Copied ${label} to the clipboard.`)
    } catch {
      setMsg('Copying isn\u2019t allowed here. Use the download instead.')
    }
  }
  return (
    <>
      <p className="modal-sub">Exports reflect your current edits. Mermaid files render on GitHub, Notion and Confluence; DBML opens in dbdiagram.io.</p>
      {groups.map((g) => (
        <section key={g.title} className="docgrp">
          <h3>{g.title}</h3>
          <p className="modal-sub">{g.note}</p>
          <div className="btn-row">
            {g.items.map((it) => (
              <span key={it.file} className="docitem">
                <button type="button" className="btn small" onClick={() => download(it.file, it.make)}>{it.label}</button>
                {it.text && <button type="button" className="btn small ghost" aria-label={`Copy ${it.label}`} onClick={() => copy(it.label, it.make)}>Copy</button>}
              </span>
            ))}
          </div>
        </section>
      ))}
      {msg && <p className="note ok" role="status">{msg}</p>}
      <div className="modal-actions"><button type="button" className="btn" onClick={onClose}>Close</button></div>
    </>
  )
}

import { useRef, useState } from 'react'
import { exportAnimation, nextPaint, saveFile, type ExportFormat } from '../export/exporter'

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
export function ExportDialog({ open, onClose, n, secondsPerStep, seek, getNode, name }: {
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
        <h2 id="export-h">Export animation</h2>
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
      </div>
    </div>
  )
}

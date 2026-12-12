import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ICON_LIBRARY, Icon, iconDef } from '../Icon'

/** Text input that reports every keystroke. */
export function Text({ id, label, value, onChange, placeholder, multiline }: {
  id: string; label?: string; value: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean
}) {
  const input = multiline
    ? <textarea id={id} value={value} placeholder={placeholder} rows={3} onChange={(e) => onChange(e.target.value)} />
    : <input id={id} type="text" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
  return label ? <label className="fld" htmlFor={id}><span>{label}</span>{input}</label> : input
}

/**
 * Text input that only commits on blur or Enter. Used where each change ripples through the
 * scenario (such as renaming a field), so half-typed names never apply. Escape reverts.
 */
export function CommitText({ id, value, onCommit, label, ariaLabel }: {
  id: string; value: string; onCommit: (v: string) => void; label?: string; ariaLabel?: string
}) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  const commit = () => { if (draft.trim() && draft !== value) onCommit(draft.trim()); else setDraft(value) }
  const input = (
    <input id={id} type="text" value={draft} aria-label={ariaLabel}
      onChange={(e) => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') { setDraft(value); (e.target as HTMLInputElement).blur() }
      }} />
  )
  return label ? <label className="fld" htmlFor={id}><span>{label}</span>{input}</label> : input
}

export function Select<T extends string>({ id, label, value, options, onChange, ariaLabel }: {
  id: string; label?: string; value: T; ariaLabel?: string
  options: { value: T; label: string; group?: string }[]; onChange: (v: T) => void
}) {
  const groups = [...new Set(options.map((o) => o.group))]
  const opt = (o: { value: T; label: string }) => <option key={o.value} value={o.value}>{o.label}</option>
  const sel = (
    <select id={id} value={value} aria-label={ariaLabel} onChange={(e) => onChange(e.target.value as T)}>
      {groups.length > 1 || groups[0]
        ? groups.map((g) => g
          ? <optgroup key={g} label={g}>{options.filter((o) => o.group === g).map(opt)}</optgroup>
          : options.filter((o) => !o.group).map(opt))
        : options.map(opt)}
    </select>
  )
  return label ? <label className="fld" htmlFor={id}><span>{label}</span>{sel}</label> : sel
}

export function IconButton({ label, onClick, children, danger, disabled }: {
  label: string; onClick: () => void; children: ReactNode; danger?: boolean; disabled?: boolean
}) {
  return (
    <button type="button" className={`ibtn${danger ? ' danger' : ''}`} aria-label={label} title={label}
      onClick={onClick} disabled={disabled}>{children}</button>
  )
}

/** Small line glyphs for editor buttons. */
export const G = {
  up: <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg>,
  down: <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>,
  del: <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" /></svg>,
  copy: <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 8h11v11H8zM5 16V5h11" /></svg>,
  plus: <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>,
  swap: <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M7 7h12l-3-3M17 17H5l3 3" /></svg>,
}

/**
 * Picks an icon from the library, or the default. Shows the current icon; opens a searchable grid.
 */
export function IconPicker({ id, value, fallback, onChange, color }: {
  id: string; value?: string; fallback: string; onChange: (v: string | undefined) => void; color?: string
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  const shown = value ?? fallback
  const list = ICON_LIBRARY.filter((d) => !q || `${d.label} ${d.group} ${d.id}`.toLowerCase().includes(q.toLowerCase()))
  const groups = [...new Set(list.map((d) => d.group))]
  return (
    <div className="ipick" ref={ref}>
      <button type="button" id={id} className="ipick-btn" style={{ color }} aria-haspopup="dialog" aria-expanded={open}
        title={`Icon: ${iconDef(shown).label}${value ? '' : ' (default)'}`} onClick={() => setOpen(!open)}>
        <Icon name={shown} size={20} />
      </button>
      {open && (
        <div className="ipick-pop" role="dialog" aria-label="Choose an icon">
          <div className="ipick-top">
            <input type="search" id={`${id}-q`} placeholder="Search icons" value={q} autoFocus
              onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)} />
            <button type="button" className={`btn small${value ? '' : ' on'}`} onClick={() => { onChange(undefined); setOpen(false) }}>
              Default
            </button>
          </div>
          <div className="ipick-list">
            {groups.map((g) => (
              <div key={g}>
                <p className="ipick-g">{g}</p>
                <div className="ipick-grid">
                  {list.filter((d) => d.group === g).map((d) => (
                    <button key={d.id} type="button" title={d.label} aria-label={d.label}
                      className={`ipick-i${shown === d.id ? ' on' : ''}`}
                      onClick={() => { onChange(d.id); setOpen(false) }}>
                      <Icon name={d.id} size={20} />
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {list.length === 0 && <p className="ipick-g">No icons match.</p>}
          </div>
        </div>
      )}
    </div>
  )
}

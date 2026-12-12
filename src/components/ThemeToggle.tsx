import { useEffect, useState } from 'react'

type Theme = 'auto' | 'light' | 'dark'
const KEY = 'ifv-theme'

function stored(): Theme {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'auto'
  } catch {
    return 'auto'
  }
}

/** Light, dark, or follow the device. The choice is remembered in this browser. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(stored)
  useEffect(() => {
    const root = document.documentElement
    if (theme === 'auto') delete root.dataset.theme
    else root.dataset.theme = theme
    try { localStorage.setItem(KEY, theme) } catch { /* storage unavailable */ }
  }, [theme])

  const opts: [Theme, string][] = [['light', 'Light'], ['dark', 'Dark'], ['auto', 'Auto']]
  return (
    <div className="seg" role="radiogroup" aria-label="Theme">
      {opts.map(([v, label]) => (
        <button key={v} type="button" role="radio" aria-checked={theme === v} id={`theme-${v}`}
          className="seg-btn" onClick={() => setTheme(v)} title={v === 'auto' ? 'Match your device' : undefined}>
          {label}
        </button>
      ))}
    </div>
  )
}

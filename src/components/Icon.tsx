import type { IconName } from '../model/types'

/** Simple 24x24 line icons, drawn in currentColor. */
const paths: Record<IconName, string> = {
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0',
  user: 'M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6.5 9a6.5 6.5 0 0 1 13 0',
  company: 'M4 20V6l7-3v17M11 9h9v11M4 20h17M7 8h1M7 12h1M7 16h1M14 13h3M14 16h3',
  deal: 'M3 12l8.5-8.5H20v8.5L11.5 20.5Z M16 8h.01',
  agreement: 'M6 3h9l4 4v14H6Z M14 3v5h5 M9 13h6M9 17h4',
  order: 'M4 5h2l2 10h10l2-7H7 M9 20h.01M17 20h.01',
  app: 'M4 5h16v14H4Z M4 9h16',
  hub: 'M12 12m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0 M12 3v6.5M12 14.5V21M3 12h6.5M14.5 12H21',
}

export function Icon({ name, size = 18, strokeWidth = 1.8 }: { name: IconName; size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  )
}

/** The same icon for use inside an SVG scene, centered on (x, y). */
export function SvgIcon({ name, x, y, size = 18, color = 'currentColor', strokeWidth = 1.8 }: {
  name: IconName; x: number; y: number; size?: number; color?: string; strokeWidth?: number
}) {
  const s = size / 24
  return (
    <g transform={`translate(${x - size / 2} ${y - size / 2}) scale(${s})`} fill="none" stroke={color}
      strokeWidth={strokeWidth / s * s} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </g>
  )
}

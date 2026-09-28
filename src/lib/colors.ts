import type { ColorName } from '../types'

/**
 * Highlight colours. `mark` is drawn over a page with multiply, the way a
 * highlighter pen looks; `soft` is the tint used behind a quote in the notes
 * and in exports; `line` is the bar at the edge of a note.
 */
export const COLORS: Record<ColorName, { label: string; mark: string; soft: string; line: string; rgb: [number, number, number] }> = {
  yellow: { label: 'Yellow', mark: 'rgba(255, 212, 0, 0.45)', soft: '#fff6cc', line: '#e6b800', rgb: [1, 0.9, 0.35] },
  green: { label: 'Green', mark: 'rgba(95, 178, 54, 0.38)', soft: '#e3f3da', line: '#5fb236', rgb: [0.7, 0.9, 0.6] },
  blue: { label: 'Blue', mark: 'rgba(46, 168, 229, 0.36)', soft: '#dcf0fb', line: '#2ea8e5', rgb: [0.62, 0.84, 0.96] },
  pink: { label: 'Pink', mark: 'rgba(255, 102, 128, 0.36)', soft: '#ffe1e6', line: '#f0607a', rgb: [1, 0.72, 0.78] },
  purple: { label: 'Purple', mark: 'rgba(162, 138, 229, 0.4)', soft: '#ece6fb', line: '#8f74e0', rgb: [0.8, 0.74, 0.96] },
  orange: { label: 'Orange', mark: 'rgba(241, 152, 55, 0.42)', soft: '#fdebd6', line: '#ee8a2a', rgb: [0.98, 0.78, 0.55] },
}

export const COLOR_NAMES = Object.keys(COLORS) as ColorName[]

export function colorLabel(name: ColorName, labels?: Partial<Record<ColorName, string>>) {
  const custom = labels?.[name]?.trim()
  return custom ? `${COLORS[name].label}: ${custom}` : COLORS[name].label
}

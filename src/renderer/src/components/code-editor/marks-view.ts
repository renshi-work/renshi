import { RangeSet, type Extension, type Range } from '@codemirror/state'
import { Decoration, EditorView, GutterMarker, gutter } from '@codemirror/view'
import { cn } from '@/lib/utils'
import { markField, marksState, type PlacedMark } from './marks'

/*
 * The marks on screen: a tint behind the passage and a sign in the number column, a real button before the text, so
 * the keyboard and a screen reader reach it (Escape, then Shift+Tab from the text).
 */

/** The hue of a comment in documents too (editor/tiptap.css); stronger while its comment is written or open. */
const TINT = 'comment-highlight cursor-pointer'
const STRONG_TINT = cn(TINT, 'bg-warning/40')

// Lucide's message-square-text, drawn by hand: the gutter is not React's.
const SIGN = [
  'M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z',
  'M7 11h10',
  'M7 15h6',
  'M7 7h8'
]

function signIcon(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  for (const [name, value] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: cn('size-3') }))
    svg.setAttribute(name, value)
  for (const d of SIGN) svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path')).setAttribute('d', d)
  return svg
}

class Sign extends GutterMarker {
  constructor(
    readonly id: string,
    readonly label: string,
    private readonly onClick: (id: string) => void
  ) {
    super()
  }
  override eq(other: Sign) {
    return other.id === this.id && other.label === this.label
  }
  override toDOM() {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = cn('ml-1 flex h-5 w-3.5 items-center justify-center rounded-sm text-warning-text outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset')
    button.setAttribute('aria-label', this.label)
    button.append(signIcon())
    button.addEventListener('click', () => this.onClick(this.id))
    return button
  }
}

/** One sign a line, for the first of the marks that start there. */
function signs(view: EditorView, onClick: (id: string) => void): RangeSet<GutterMarker> {
  const { doc } = view.state
  const lines = new Map<number, PlacedMark[]>()
  for (const placed of view.state.field(markField)) {
    if (placed.mark.tone === 'draft') continue
    const { from } = doc.lineAt(placed.from)
    lines.set(from, [...(lines.get(from) ?? []), placed])
  }
  const ranges: Range<GutterMarker>[] = [...lines].map(([from, marks]) => {
    const label = `${marks.length > 1 ? `${marks.length} comments` : 'Comment'} on line ${doc.lineAt(from).number}`
    return new Sign(marks[0].mark.id, label, onClick).range(from)
  })
  return RangeSet.of(ranges, true)
}

const tints = EditorView.outerDecorations.compute([markField], (state) =>
  Decoration.set(
    state
      .field(markField)
      .filter((p) => p.from < p.to)
      .map((p) => Decoration.mark({ class: p.mark.tone ? STRONG_TINT : TINT, attributes: { 'data-mark': p.mark.id } }).range(p.from, p.to)),
    true
  )
)

/** A click on a passage opens its mark; dragging over it selects. */
const clicks = (onClick: (id: string) => void) =>
  EditorView.domEventHandlers({
    click(event, view) {
      const id = (event.target as Element).closest<HTMLElement>('[data-mark]')?.dataset.mark
      if (id === undefined || event.button !== 0 || !view.state.selection.main.empty) return false
      onClick(id)
      return false
    }
  })

/** The marks, their signs and their clicks; goes before the line numbers, which it shares the column with. */
export const marks = (onClick: (id: string) => void): Extension => [
  marksState,
  tints,
  gutter({ class: 'cm-marks', markers: (view) => signs(view, onClick) }),
  clicks(onClick)
]

/** The place of a mark, or null when there is no such mark. */
export const markRange = (view: EditorView, id: string) => view.state.field(markField).find((p) => p.mark.id === id) ?? null

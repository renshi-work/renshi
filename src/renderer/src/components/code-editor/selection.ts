import type { Extension } from '@codemirror/state'
import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view'
import { rangeRect } from './range-rect'

/** Selected text, with what a floating toolbar needs. Lines count from 1, as a mark's do. */
export interface CodeSelection {
  from: number
  to: number
  /** Where it starts in its first line, from 0. */
  column: number
  text: string
  /** In the window; it follows the scroll, also out of the pane. */
  rect: DOMRect
}

const sameRect = (a: DOMRect, b: DOMRect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

/** The text selected now, or null. A last line selected up to its very start is left out. */
export function readSelection(view: EditorView): CodeSelection | null {
  const { doc, selection } = view.state
  const { from } = selection.main
  let { to } = selection.main
  if (to > from && to === doc.lineAt(to).from) to--
  if (from >= to) return null
  const first = doc.lineAt(from)
  return { from: first.number, to: doc.lineAt(to).number, column: from - first.from, text: doc.sliceString(from, to), rect: rangeRect(view, from, to) }
}

/** Tells about the selection as it changes or moves on screen; a selection made with the mouse once it is let go. */
export const selectionReports = (report: (selection: CodeSelection | null) => void): Extension =>
  ViewPlugin.fromClass(
    class {
      /** What was reported last. */
      last: CodeSelection | null = null
      private pressed = false

      constructor(readonly view: EditorView) {}

      update(update: ViewUpdate) {
        if (update.selectionSet || update.docChanged || (this.last && (update.geometryChanged || update.viewportChanged))) this.measure()
      }

      measure() {
        this.view.requestMeasure({
          key: this,
          read: () => (this.pressed ? undefined : readSelection(this.view)),
          write: (next) => {
            if (next === undefined) return
            const { last } = this
            const same = last && next ? last.from === next.from && last.column === next.column && last.text === next.text && sameRect(last.rect, next.rect) : last === next
            if (same) return
            this.last = next
            report(next)
          }
        })
      }

      press() {
        this.pressed = true
        window.addEventListener('mouseup', this.release, { once: true })
      }

      private release = () => {
        this.pressed = false
        this.measure()
      }

      destroy() {
        window.removeEventListener('mouseup', this.release)
      }
    },
    {
      eventHandlers: {
        mousedown(event) {
          if (event.button === 0) this.press()
        },
        scroll() {
          if (this.last) this.measure()
        }
      }
    }
  )

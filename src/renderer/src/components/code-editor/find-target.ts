import { redo, undo } from '@codemirror/commands'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { NO_RESULT, coveredTop, reveal, type FindTarget } from '../../../../features/find/renderer'
import { changeFind, findField, replaceCurrent, replaceEvery } from './find-state'
import { rowAt } from './range-rect'

/** Puts a range in the middle of the open part of the pane unless it is in view there (features/find's `reveal`). */
export function revealRange(view: EditorView, from: number, to: number) {
  const measure = () => ({ top: rowAt(view, from).top, bottom: rowAt(view, to, -1).bottom })
  const drawn = () => from >= view.viewport.from && to <= view.viewport.to
  if (!drawn()) {
    // Its line's place is an estimate until it is drawn: go near, then look again.
    view.dispatch({ effects: EditorView.scrollIntoView(from, { y: 'center' }) })
  }
  view.requestMeasure({
    key: revealRange,
    read: measure,
    write: ({ top, bottom }) => reveal(view.scrollDOM, top, bottom)
  })
}

/** The find widget's hold on an editor (features/find `useFind`), and the extension it needs there. */
export function codeFindTarget(): { extension: Extension; target: (view: EditorView) => FindTarget } {
  const listeners = new Set<() => void>()
  const extension = [
    findField,
    EditorView.updateListener.of((update) => {
      if (update.startState.field(findField) !== update.state.field(findField)) for (const listener of listeners) listener()
    }),
    // The caret never goes behind the widget.
    EditorView.scrollMargins.of((view) => ({ top: coveredTop(view.scrollDOM) }))
  ]
  const target = (view: EditorView): FindTarget => {
    const state = () => view.state.field(findField)
    const revealCurrent = () => {
      const match = state().matches[state().current]
      if (match) revealRange(view, match.from, match.to)
    }
    /** The first position on screen, under the widget. */
    const topOnScreen = () => {
      const top = view.scrollDOM.getBoundingClientRect().top + coveredTop(view.scrollDOM) + 1
      return view.posAtCoords({ x: view.contentDOM.getBoundingClientRect().left + 1, y: top }, false)
    }
    const run = (command: typeof undo) => {
      const done = command(view)
      if (done) revealCurrent()
      return done
    }
    return {
      search(pattern) {
        view.dispatch({ effects: changeFind.of({ pattern, near: pattern ? topOnScreen() : 0 }) })
        revealCurrent()
      },
      step(offset) {
        const { matches, current } = state()
        if (matches.length === 0) return
        view.dispatch({ effects: changeFind.of({ current: current < 0 ? (offset > 0 ? 0 : matches.length - 1) : (current + offset + matches.length) % matches.length }) })
        revealCurrent()
      },
      setRange(on) {
        const { from, to } = view.state.selection.main
        if (on && from === to) return false
        view.dispatch({ effects: changeFind.of({ range: on ? { from, to } : null }) })
        return on
      },
      close() {
        const match = state().matches[state().current]
        view.dispatch({ effects: changeFind.of({ pattern: null, range: null }), ...(match && { selection: { anchor: match.from, head: match.to } }) })
        view.focus()
      },
      selectionText() {
        // Only a selection the user is looking at: the editor has the focus.
        const { from, to } = view.state.selection.main
        return view.hasFocus ? view.state.sliceDoc(from, to) : ''
      },
      result() {
        const { pattern, matches, current, capped } = state()
        return pattern ? { count: matches.length, index: current, capped } : NO_RESULT
      },
      marks() {
        const { matches, current } = state()
        const { scrollDOM } = view
        const content = scrollDOM.getBoundingClientRect().top - scrollDOM.scrollTop
        const height = scrollDOM.scrollHeight || 1
        return matches.map((m, i) => ({ at: (rowAt(view, m.from).top - content) / height, current: i === current }))
      },
      subscribe(listener) {
        listeners.add(listener)
        return () => void listeners.delete(listener)
      },
      replace(make) {
        const spec = replaceCurrent(view.state, make)
        if (!spec) return false
        view.dispatch(spec)
        revealCurrent()
        return true
      },
      replaceAll(make) {
        const spec = replaceEvery(view.state, make)
        if (!spec) return 0
        const { length } = state().matches
        view.dispatch(spec)
        return length
      },
      undo: () => run(undo),
      redo: () => run(redo)
    }
  }
  return { extension, target }
}

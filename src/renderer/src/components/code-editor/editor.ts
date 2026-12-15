import { Compartment, EditorState, type Extension } from '@codemirror/state'
import { EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view'
import { bracketMatching } from '@codemirror/language'
import { redo, undo } from '@codemirror/commands'
import type { FindTarget } from '../../../../features/find/renderer'
import { loadHighlighter } from '@/lib/highlighter'
import { languageFor } from '@/lib/workspace'
import { IS_MAC, IS_WINDOWS } from '../../../../shared/core/platform'
import { COMMENT_SELECTION_KEYS } from '../../../../shared/core/shortcuts'
import { documentText, lineEndings } from './eol'
import { codeFindTarget, revealRange } from './find-target'
import { registerHistory } from './focused-history'
import { highlighting } from './highlight'
import { indentation, tabIndentsOnFocus } from './indentation'
import { editorKeys } from './keys'
import { currentMarks, setMarks, type CodeMark } from './marks'
import { markRange, marks } from './marks-view'
import { fromOutside, outsideChange, undoHistory } from './outside-change'
import { rangeRect } from './range-rect'
import { readSelection, selectionReports, type CodeSelection } from './selection'
import { theme } from './theme'

/** What the view around an editor does with it: `useFind`'s target and scroller, the focus, and the marks' places. */
export interface CodeEditorHandle {
  find: FindTarget
  /** The element that scrolls the code. */
  scroller: HTMLElement
  focus(): void
  /** Where a mark is in the window now, for a popover beside it; null when there is no such mark. */
  markRect(id: string): DOMRect | null
  /** Scrolls to a mark, unless it is in view. */
  showMark(id: string): void
}

export interface EditorEvents {
  onChange(text: string): void
  onMarkClick(id: string): void
  onMarksMoved(marks: CodeMark[]): void
  onSelection(selection: CodeSelection | null): void
  /** The comment key, with a selection. False: nobody takes comments here. */
  onComment(selection: CodeSelection): boolean
}

/** Comments, for the key that turns lines into one and back. */
const COMMENTS: Record<string, object> = {
  bash: { line: '#' },
  css: { block: { open: '/*', close: '*/' } },
  html: { block: { open: '<!--', close: '-->' } },
  javascript: { line: '//', block: { open: '/*', close: '*/' } },
  markdown: { block: { open: '<!--', close: '-->' } },
  python: { line: '#' },
  sql: { line: '--', block: { open: '/*', close: '*/' } },
  yaml: { line: '#' }
}
for (const language of ['jsx', 'tsx', 'typescript']) COMMENTS[language] = COMMENTS.javascript

const commentKey = COMMENT_SELECTION_KEYS.split('+').map((key) => (key === 'mod' ? 'Mod' : key === 'alt' ? 'Alt' : key)).join('-')

const access = (path: string, readOnly: boolean): Extension => [
  EditorState.readOnly.of(readOnly),
  EditorView.contentAttributes.of({
    'aria-label': path,
    // Tab indents in a text that can be changed: say how to leave it.
    ...(!readOnly && { 'aria-description': 'Press Escape, then Tab to leave the editor.' })
  })
]

export interface Editor {
  handle: CodeEditorHandle
  setText(text: string): void
  setReadOnly(readOnly: boolean): void
  setMarks(marks: readonly CodeMark[]): void
  destroy(): void
}

/** A CodeMirror editor on one file, in `parent`. */
export function createEditor(parent: HTMLElement, { text, path, readOnly, events }: { text: string; path: string; readOnly: boolean; events: EditorEvents }): Editor {
  const language = languageFor(path)
  const accessSlot = new Compartment()
  const colours = new Compartment()
  const find = codeFindTarget()
  /** The text last given or reported: given again, it is not a change. */
  let known = text

  const reports = EditorView.updateListener.of((update) => {
    if (!update.docChanged) return
    if (!update.transactions.some((tr) => tr.annotation(fromOutside))) {
      known = documentText(update.state)
      events.onChange(known)
    }
    const moved = currentMarks(update.state)
    const before = currentMarks(update.startState)
    if (moved.some((m, i) => m.from !== before[i].from || m.to !== before[i].to || m.column !== before[i].column || m.text !== before[i].text)) events.onMarksMoved(moved)
  })

  const { doc } = EditorState.create({ doc: text })
  const view = new EditorView({
    parent,
    doc,
    extensions: [
      accessSlot.of(access(path, readOnly)),
      lineEndings(text),
      undoHistory,
      indentation(doc, language, path),
      tabIndentsOnFocus,
      EditorState.languageData.of(() => [{ commentTokens: COMMENTS[language] }]),
      keymap.of([
        {
          key: commentKey,
          run: (view) => {
            const selection = readSelection(view)
            return !!selection && events.onComment(selection)
          }
        },
        ...editorKeys(IS_MAC ? 'mac' : IS_WINDOWS ? 'win' : 'linux')
      ]),
      marks(events.onMarkClick),
      lineNumbers(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      bracketMatching(),
      find.extension,
      colours.of([]),
      EditorView.lineWrapping,
      selectionReports(events.onSelection),
      reports,
      theme
    ]
  })

  // CodeMirror hides all its gutters from screen readers; ours hold the signs, which are buttons. The numbers stay hidden.
  view.dom.querySelector('.cm-gutters')?.removeAttribute('aria-hidden')
  view.dom.querySelector('.cm-lineNumbers')?.setAttribute('aria-hidden', 'true')

  let destroyed = false
  loadHighlighter(language).then(
    (highlighter) => {
      if (highlighter && !destroyed) view.dispatch({ effects: colours.reconfigure(highlighting(highlighter)) })
    },
    // Without its colours the code still reads, as in CodeLines.
    () => {}
  )

  registerHistory(view.dom, {
    get isDestroyed() {
      return destroyed
    },
    get isEditable() {
      return !view.state.readOnly
    },
    undo: () => void undo(view),
    redo: () => void redo(view)
  })

  return {
    handle: {
      find: find.target(view),
      scroller: view.scrollDOM,
      focus: () => view.focus(),
      markRect(id) {
        const range = markRange(view, id)
        return range && rangeRect(view, range.from, range.to)
      },
      showMark(id) {
        const range = markRange(view, id)
        if (range) revealRange(view, range.from, range.to)
      }
    },
    setText(next) {
      if (next === known) return
      known = next
      for (const spec of outsideChange(view.state, next)) view.dispatch(spec)
      // Reading a position measures now. CodeMirror holds the text on screen in place at the next measure, and an update
      // before it (colours, marks) would make it forget what to hold.
      view.coordsAtPos(view.viewport.from)
    },
    setReadOnly: (next) => {
      if (next !== view.state.readOnly) view.dispatch({ effects: accessSlot.reconfigure(access(path, next)) })
    },
    setMarks: (next) => view.dispatch({ effects: setMarks.of(next) }),
    destroy() {
      destroyed = true
      view.destroy()
    }
  }
}

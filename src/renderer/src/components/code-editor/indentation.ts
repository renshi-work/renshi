import { EditorState, countColumn, type Extension, type StateCommand, type Text } from '@codemirror/state'
import { getIndentUnit, indentService, indentUnit } from '@codemirror/language'
import { indentLess, indentMore } from '@codemirror/commands'
import { EditorView, type KeyBinding } from '@codemirror/view'

/** Lines read to tell how a file is indented. */
const SAMPLE = 2000

/** One level of indentation where a file shows none. */
const usualFor = (language: string, path: string): string => {
  if (/(^|\/)makefile$|\.(mk|go)$/i.test(path)) return '\t'
  return language === 'python' ? '    ' : '  '
}

/** One level of the file's own indentation: a tab, or the step most of its lines go in by. */
export function detectIndent(doc: Text, language: string, path: string): string {
  let tabs = 0
  let spaces = 0
  let before = 0
  const steps = new Map<number, number>()
  for (let n = 1; n <= Math.min(doc.lines, SAMPLE); n++) {
    const { text } = doc.line(n)
    if (!text.trim()) continue
    if (text[0] === '\t') {
      tabs++
      continue
    }
    const width = text.search(/\S/)
    // One space is an aligned comment (" * …"), not a level.
    if (width === 1) continue
    if (width > 1) spaces++
    const step = Math.abs(width - before)
    if (step > 1 && step <= 8) steps.set(step, (steps.get(step) ?? 0) + 1)
    before = width
  }
  if (tabs > spaces) return '\t'
  const [step] = [...steps].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] ?? []
  return step ? ' '.repeat(step) : usualFor(language, path)
}

/** Tab: one level at the caret (to the next stop), or the selected lines one level in. */
export const insertIndent: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false
  const { main } = state.selection
  if (!main.empty) return indentMore({ state, dispatch })
  const unit = state.facet(indentUnit)
  const line = state.doc.lineAt(main.head)
  const width = getIndentUnit(state)
  const column = countColumn(line.text.slice(0, main.head - line.from), state.tabSize)
  const insert = unit === '\t' ? unit : ' '.repeat(width - (column % width))
  dispatch(state.update(state.replaceSelection(insert), { scrollIntoView: true, userEvent: 'input.indent' }))
  return true
}

/**
 * Escape, then Tab leaves the editor: CodeMirror's own, for two seconds after Escape. Coming back ends it, so Tab
 * indents again at once.
 */
export const tabIndentsOnFocus = EditorView.domEventHandlers({ focus: (_event, view) => view.setTabFocusMode(false) })

/** Read-only, Tab moves the focus as anywhere else. */
export const indentKeys: KeyBinding[] = [{ key: 'Tab', run: insertIndent, shift: indentLess }]

/** A new line starts where the one before did, a level further after an opening bracket (in Python and YAML, a colon). */
const newLineIndent = (language: string) => {
  const opens = language === 'python' || language === 'yaml' ? /[[({:]\s*$/ : /[[({]\s*$/
  return indentService.of((context, at) => {
    // Not the context's lineAt, which is empty between two brackets.
    const line = context.state.doc.lineAt(at)
    const text = line.text.slice(0, at - line.from)
    const own = countColumn(/^\s*/.exec(text)![0], context.state.tabSize)
    return opens.test(text) ? own + context.unit : own
  })
}

export const indentation = (doc: Text, language: string, path: string): Extension => [
  // The width of a tab is the page's (Tailwind's reset), as in CodeLines.
  EditorState.tabSize.of(4),
  indentUnit.of(detectIndent(doc, language, path)),
  newLineIndent(language)
]

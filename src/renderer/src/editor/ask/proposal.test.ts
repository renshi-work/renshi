import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/react'
import { Fragment, Node, type Schema } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { history, undo, undoDepth } from '@tiptap/pm/history'
import { noteBlocks } from '../note-schema'
import { answerText, fitAnswer, safeAnswer, wordCount } from './answer-html'
import { acceptProposal, discardProposal, isUserEdit, proposalOf, proposalPlugin, proposeTr } from './proposal'

const schema: Schema = getSchema(noteBlocks('html', undefined, 'mail'))

// Builders, as JSON reads (the tests run in Node: no DOM to parse HTML with).
type J = Record<string, unknown>
const t = (text: string, ...marks: string[]): J => ({ type: 'text', text, ...(marks.length && { marks: marks.map((type) => ({ type })) }) })
const p = (...content: J[]): J => ({ type: 'paragraph', content })
const li = (...content: J[]): J => ({ type: 'listItem', content: [p(...content)] })
const ul = (...items: J[]): J => ({ type: 'bulletList', content: items })
const doc = (...content: J[]) => Node.fromJSON(schema, { type: 'doc', content })
const frag = (...content: J[]) => Fragment.fromJSON(schema, content)

/** Where `text` starts (`end`: ends) in the document. */
function at(d: Node, text: string, end = false): number {
  let found = -1
  d.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text!.includes(text)) found = pos + node.text!.indexOf(text) + (end ? text.length : 0)
  })
  if (found < 0) throw new Error(`no ${text}`)
  return found
}

function editorOf(d: Node, from: number, to: number) {
  const keys: string[] = []
  let state = EditorState.create({ doc: d, schema, plugins: [history(), proposalPlugin((key) => (keys.push(key), true))] })
  state = state.apply(state.tr.setSelection(TextSelection.create(d, from, to)))
  const view = {
    edits: 0,
    get state() {
      return state
    },
    dispatch(tr: ReturnType<EditorState['tr']['setMeta']>) {
      const applied = state.applyTransaction(tr)
      view.edits += applied.transactions.filter(isUserEdit).length
      state = applied.state
    }
  }
  return view
}

const MAIL = doc(
  p(t('Hi Rui,')),
  p(t('I just wanted to let you know that Friday at '), t('10:00', 'bold'), t(' would work perfectly well for me. I have attached the things you asked for:')),
  ul(li(t('the delivery note for the fenders, which I found in our files')), li(t('the signed copy of it, which I have scanned for you'))),
  p(t('Best, Sam'))
)

describe('the proposed rewrite', () => {
  it('marks the words changed, keeps the bold the answer left out, and the list a list', () => {
    const from = at(MAIL, 'I just')
    const to = at(MAIL, 'scanned for you', true)
    const answer = frag(p(t('Friday at 10:00 works for me. Attached:')), ul(li(t('the delivery note for the fenders')), li(t('the signed copy, scanned'))))
    const view = editorOf(MAIL, from, to)
    const tr = proposeTr(view.state, from, to, fitAnswer(MAIL, from, to, answer))!
    view.dispatch(tr)
    const after = view.state.doc
    expect(after.childCount).toBe(4)
    expect(after.child(1).textContent).toBe('Friday at 10:00 works for me. Attached:')
    expect(after.child(2).type.name).toBe('bulletList')
    expect(after.child(2).childCount).toBe(2)
    expect(after.child(2).textContent).toBe('the delivery note for the fendersthe signed copy, scanned')
    // carryMarks: 10:00 stays bold; nothing else is.
    const bold: string[] = []
    after.descendants((node) => void (node.isText && node.marks.some((m) => m.type.name === 'bold') && bold.push(node.text!)))
    expect(bold).toEqual(['10:00'])
    const { marks } = proposalOf(view.state)!
    const inserted = marks.inserted.map(({ from: a, to: b }) => after.textBetween(a, b, ' '))
    expect(inserted.join('|')).toContain('works')
    expect(inserted.join('|')).not.toContain('10:00')
    const deleted = marks.deleted.map((d) => d.text).join('|')
    expect(deleted).toContain('I just wanted to let you know that')
    expect(deleted).toContain('which I found in our files')
    expect(view.edits).toBe(0)
  })

  it('accepts as one step of undo, and says so once (onChange)', () => {
    const from = at(MAIL, 'would')
    const to = at(MAIL, 'well', true)
    const view = editorOf(MAIL, from, to)
    view.dispatch(view.state.tr.insertText('!', at(MAIL, 'Sam', true)))
    const typed = view.state.doc
    const depth = undoDepth(view.state)
    view.dispatch(proposeTr(view.state, from, to, fitAnswer(typed, from, to, frag(p(t('works')))))!)
    const proposed = view.state.doc
    expect(undoDepth(view.state)).toBe(depth)
    expect(acceptProposal(view)).toBe(true)
    expect(proposalOf(view.state)).toBeNull()
    expect(view.state.doc.eq(proposed)).toBe(true)
    expect(view.state.doc.child(1).textContent).toBe('I just wanted to let you know that Friday at 10:00 works for me. I have attached the things you asked for:')
    expect(view.edits).toBe(2)
    expect(undoDepth(view.state)).toBe(depth + 1)
    undo(view.state, (tr) => view.dispatch(tr))
    expect(view.state.doc.eq(typed)).toBe(true)
  })

  it('discards exactly: the text, the selection, the history as before', () => {
    const from = at(MAIL, 'I just')
    const to = at(MAIL, 'asked for:', true)
    const view = editorOf(MAIL, from, to)
    const before = view.state
    view.dispatch(proposeTr(view.state, from, to, fitAnswer(MAIL, from, to, frag(p(t('Friday at 10:00 works.'), t(' See you', 'italic')))))!)
    expect(view.state.doc.eq(MAIL)).toBe(false)
    expect(discardProposal(view)).toBe(true)
    expect(view.state.doc.eq(MAIL)).toBe(true)
    expect(view.state.selection.eq(before.selection)).toBe(true)
    expect(undoDepth(view.state)).toBe(undoDepth(before))
    expect(view.edits).toBe(0)
  })

  it('lets no other edit in while it shows', () => {
    const from = at(MAIL, 'would')
    const view = editorOf(MAIL, from, from + 5)
    view.dispatch(proposeTr(view.state, from, from + 5, fitAnswer(MAIL, from, from + 5, frag(p(t('will')))))!)
    const shown = view.state.doc
    view.dispatch(view.state.tr.insertText('x', 1))
    expect(view.state.doc.eq(shown)).toBe(true)
    expect(view.edits).toBe(0)
    // Nor a second proposal over it.
    expect(proposeTr(view.state, 1, 2, fitAnswer(shown, 1, 2, frag(p(t('Hey')))))).toBeNull()
  })

  it('writes at the caret: a paragraph and an empty one put the line after it', () => {
    const caret = at(MAIL, 'Best')
    const view = editorOf(MAIL, caret, caret)
    view.dispatch(proposeTr(view.state, caret, caret, fitAnswer(MAIL, caret, caret, frag(p(t('See you Friday.')), p())))!)
    expect(view.state.doc.child(3).textContent).toBe('See you Friday.')
    expect(view.state.doc.child(4).textContent).toBe('Best, Sam')
  })
})

describe('fitAnswer', () => {
  it('opens a paragraph into the sentence it replaces, a list only into a list item', () => {
    const inText = at(MAIL, 'would')
    expect(fitAnswer(MAIL, inText, inText + 5, frag(p(t('will')))).openStart).toBe(1)
    expect(fitAnswer(MAIL, inText, inText + 5, frag(ul(li(t('a'))))).openStart).toBe(0)
    const inItem = at(MAIL, 'the signed')
    expect(fitAnswer(MAIL, inItem, inItem + 3, frag(ul(li(t('a'))))).openStart).toBe(3)
  })
})

describe('safeAnswer', () => {
  it('keeps the formatting an email holds', () => {
    expect(safeAnswer('<p>Friday at <strong>10:00</strong>, <em>see</em> <a href="https://acme.test/plan">the plan</a></p><ul><li>one</li></ul>')).toBe(
      '<p>Friday at <strong>10:00</strong>, <em>see</em> <a href="https://acme.test/plan">the plan</a></p><ul><li>one</li></ul>'
    )
    expect(safeAnswer('<span style="color: #dc2626; position: fixed; font-size: 18px">x</span>')).toBe('<span style="color: #dc2626; font-size: 18px">x</span>')
  })

  it('drops scripts, handlers, pictures and links that run code', () => {
    const out = safeAnswer(
      '<p onclick="steal()">Hi<script>steal()</script><img src="https://t.test/p.gif" onerror="x()"><style>p{}</style></p>' +
        '<a href="javascript:steal()">a</a><a href="&#106;avascript:x()">b</a><a href=" JaVa\nscript:x()">c</a><iframe src="https://e.test">x</iframe>'
    )
    expect(out).toBe('<p>Hi</p><a>a</a><a>b</a><a>c</a>')
  })

  it('makes look-alike and unclosed tags text', () => {
    expect(safeAnswer('a < b and <scr<script>ipt>alert(1)</script>')).toBe('a &lt; b and &lt;scr')
    expect(safeAnswer('<p>1 <2</p><!-- <script>x</script> -->')).toBe('<p>1 &lt;2</p>')
    expect(safeAnswer('<a href="https://x.test" title="&quot;><script>">x</a>')).toBe('<a href="https://x.test">x</a>')
  })

  it('reads the text of an answer so far, and counts its words', () => {
    expect(answerText('<p>Friday at <b>10:00</b> works &amp; fine</p><p>Bye')).toBe('Friday at 10:00 works & fine\nBye')
    expect(wordCount('Friday at 10:00 works — for me.')).toBe(6)
  })
})

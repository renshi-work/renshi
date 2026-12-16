import '@/test-window-api'
import { describe, expect, it } from 'vitest'
import { getSchema, type Editor, type JSONContent } from '@tiptap/react'
import { history, undo } from '@tiptap/pm/history'
import { Fragment, Slice, type Node as PmNode } from '@tiptap/pm/model'
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import {
  ATTACHMENT_NODE,
  AttachmentNode,
  PILL_CHAR,
  docToParts,
  trimMessageParts,
  bubbleParts,
  foldPastedText,
  hasText,
  jsonPillIds,
  messageStarterKit,
  partsToDoc,
  pastePills,
  pillBeforeCaret,
  pillIds,
  pillsToText,
  prependText,
  plainText,
  settleFolded,
  settlePasted,
  textDoc,
  textOffset,
  unfoldPill
} from './message-editor'

// The composer's own schema (MessageEditor's extensions, minus the decoration-only ones).
const schema = getSchema([messageStarterKit(), AttachmentNode])
const titles: Record<string, string> = { a: 'login.png', b: 'mock.png', c: 'trace.zip' }
const title = (id: string) => titles[id] ?? id
const node = (json: JSONContent) => schema.nodeFromJSON(json)
const pill = (id: string | null, extra: Record<string, unknown> = {}) => schema.nodes[ATTACHMENT_NODE].create({ id, pending: null, title: id ? title(id) : '', ...extra })
const para = (...inline: Array<string | PmNode>) => schema.nodes.paragraph.create(null, inline.filter((i) => i !== '').map((i) => (typeof i === 'string' ? schema.text(i) : i)))
/** A paste's slice: inline content of one paragraph, open on both sides. */
const inlineSlice = (...inline: Array<string | PmNode>) => new Slice(Fragment.from(para(...inline)), 1, 1)
/** The slice's text, pills as `<id>` (or `<…pending>`). */
const sliceText = (slice: Slice) => {
  let out = ''
  slice.content.descendants((n) => {
    if (n.isText) out += n.text
    else if (n.type.name === ATTACHMENT_NODE) out += `<${n.attrs.id ?? `${n.attrs.pending}…pending`}>`
  })
  return out
}

describe('the message as parts (chats:send) and back (a queued message edited)', () => {
  it('round-trips words, lines and pills where they were put', () => {
    const parts = [{ text: 'this ' }, { artifactId: 'a' }, { text: ' should look like ' }, { artifactId: 'b' }, { text: '\n\nthanks' }]
    const doc = partsToDoc(parts, title)
    expect(doc.content).toHaveLength(3)
    expect(doc.content![1]).toEqual({ type: 'paragraph' })
    expect(docToParts(doc)).toEqual(parts)
    // And the schema accepts it as a document.
    expect(plainText(node(doc))).toBe(`this ${PILL_CHAR} should look like ${PILL_CHAR}\n\nthanks`)
  })

  it('reads \\r\\n and \\r as line breaks', () => {
    expect(docToParts(partsToDoc([{ text: 'one\r\ntwo\rthree' }], title))).toEqual([{ text: 'one\ntwo\nthree' }])
    expect(docToParts(textDoc('a\r\n\r\nb'))).toEqual([{ text: 'a\n\nb' }])
  })

  it('titles each pill by its attachment', () => {
    const doc = partsToDoc([{ artifactId: 'c' }], title)
    expect(doc.content![0].content![0]).toEqual({ type: ATTACHMENT_NODE, attrs: { id: 'c', pending: null, title: 'trace.zip' } })
  })

  it('leaves out pending pills (an upload still copying) and empty text', () => {
    const doc = node({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'see ' }, { type: ATTACHMENT_NODE, attrs: { id: null, pending: 'k1', title: 'big.mov' } }] }] }).toJSON()
    expect(docToParts(doc)).toEqual([{ text: 'see' }])
    expect(docToParts(textDoc(''))).toEqual([])
  })

  it('drops the blank lines at the start and end of a message, not those inside nor indentation', () => {
    const pillThenEmpty = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: ATTACHMENT_NODE, attrs: { id: 'a', pending: null, title: 'x' } }] }, { type: 'paragraph' }] }
    expect(docToParts(pillThenEmpty)).toEqual([{ artifactId: 'a' }])
    expect(docToParts(textDoc('\n\nhello\n\n'))).toEqual([{ text: 'hello' }])
    expect(docToParts(textDoc('a\n\nb'))).toEqual([{ text: 'a\n\nb' }])
    expect(docToParts(textDoc('\n  indented'))).toEqual([{ text: '  indented' }])
    expect(docToParts(partsToDoc([{ text: 'look ' }, { artifactId: 'a' }, { text: ' here' }], title))).toEqual([{ text: 'look ' }, { artifactId: 'a' }, { text: ' here' }])
  })

  it('trims a message saved with its trailing empty line', () => {
    expect(trimMessageParts([{ artifactId: 'a' }, { text: '\n' }])).toEqual([{ artifactId: 'a' }])
    expect(trimMessageParts([{ text: '\n \n' }, { artifactId: 'a' }, { text: ' and\n\n' }])).toEqual([{ artifactId: 'a' }, { text: ' and' }])
    expect(trimMessageParts([])).toEqual([])
  })

  it('leaves the pills that have a card out of a bubble without words', () => {
    const a = { artifactId: 'a' }
    const b = { artifactId: 'b' }
    const carded = new Set(['a'])
    expect(bubbleParts([a, { text: '\n' }], carded)).toEqual([])
    expect(bubbleParts([a, { text: ' ' }, b], carded)).toEqual([b])
    expect(bubbleParts([b], carded)).toEqual([b])
    expect(bubbleParts([{ text: 'see ' }, a], carded)).toEqual([{ text: 'see ' }, a])
  })

  it('an empty draft is one empty paragraph', () => {
    expect(partsToDoc([], title)).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] })
    expect(textDoc()).toEqual({ type: 'doc', content: [{ type: 'paragraph', content: undefined }] })
  })
})

describe('reading the document', () => {
  const doc = schema.nodes.doc.create(null, [para('hi ', pill('a'), ' there'), para(pill('b'), pill('a'), pill(null, { pending: 'p' }))])

  it('plainText: a pill is one character, lines joined by \\n', () => {
    expect(plainText(doc)).toBe(`hi ${PILL_CHAR} there\n${PILL_CHAR}${PILL_CHAR}${PILL_CHAR}`)
  })

  it('textOffset: where a position falls in that text', () => {
    // Position 1 is the start of the first paragraph; after "hi " and the pill comes 5.
    expect(textOffset(doc, 1)).toBe(0)
    expect(textOffset(doc, 5)).toBe(4)
  })

  it('hasText: words, pills aside', () => {
    expect(hasText(doc)).toBe(true)
    expect(hasText(schema.nodes.doc.create(null, [para(' ', pill('a'), ' ')]))).toBe(false)
  })

  it('pillIds and jsonPillIds: in document order, duplicates included, pending ones left out', () => {
    expect(pillIds(doc)).toEqual(['a', 'b', 'a'])
    expect(jsonPillIds(doc.toJSON())).toEqual(['a', 'b', 'a'])
    expect(jsonPillIds(undefined)).toEqual([])
  })
})

describe('settlePasted: a paste from elsewhere made fit for this field', () => {
  const keep = (id: string) => id !== 'c'

  it('leaves a slice without pills alone', () => {
    const slice = inlineSlice('plain')
    expect(settlePasted(slice, schema, keep)).toBe(slice)
  })

  it('keeps a pill the field takes, and turns one it does not into its [title]', () => {
    expect(sliceText(settlePasted(inlineSlice('see ', pill('a'), ' and ', pill('c')), schema, keep))).toBe('see <a> and [trace.zip]')
  })

  it('turns a pending pill into its title: its upload belongs to the field it came from', () => {
    expect(sliceText(settlePasted(inlineSlice(pill(null, { pending: 'k', title: 'big.mov' })), schema, keep))).toBe('[big.mov]')
  })

  it('drops a duplicate with one of the spaces around it', () => {
    expect(sliceText(settlePasted(inlineSlice('b ', pill('a'), ' c ', pill('a'), ' d'), schema, keep))).toBe('b <a> c d')
    // No space before it: the one after goes.
    expect(sliceText(settlePasted(inlineSlice(pill('a'), ' x', pill('a'), ' y'), schema, keep))).toBe('<a> xy')
  })
})

describe('pastePills: an attachment goes once in a message', () => {
  /** A view without a DOM: the state, and dispatch applying the transaction. */
  function fakeView(doc: PmNode, from: number, to = from) {
    let state = EditorState.create({ doc, selection: TextSelection.create(doc, from, to) })
    const view = {
      get state() {
        return state
      },
      dispatch(tr: Transaction) {
        state = state.apply(tr)
      }
    }
    return view as unknown as EditorView & { state: EditorState }
  }

  it('moves a pasted pill already elsewhere in the message, with the space before it', () => {
    // "see [a] now|" + paste "[a]" → "see now[a]"
    const doc = schema.nodes.doc.create(null, [para('see ', pill('a'), ' now')])
    const view = fakeView(doc, doc.content.size - 1)
    pastePills(view, inlineSlice(pill('a')))
    expect(plainText(view.state.doc)).toBe(`see now${PILL_CHAR}`)
    expect(pillIds(view.state.doc)).toEqual(['a'])
  })

  it('keeps pills of other ids, and replaces the selection', () => {
    const doc = schema.nodes.doc.create(null, [para(pill('b'), ' old')])
    // Select "old".
    const view = fakeView(doc, 3, 6)
    pastePills(view, inlineSlice(pill('a')))
    expect(pillIds(view.state.doc)).toEqual(['b', 'a'])
    expect(plainText(view.state.doc)).toBe(`${PILL_CHAR} ${PILL_CHAR}`)
  })

  it('a pill inside the selection is just replaced', () => {
    const doc = schema.nodes.doc.create(null, [para('x ', pill('a'), ' y')])
    const view = fakeView(doc, 1, doc.content.size - 1)
    pastePills(view, inlineSlice(pill('a')))
    expect(plainText(view.state.doc)).toBe(PILL_CHAR)
  })
})

describe('a long paste folds into a pill (design 6f9yMfDJ: paste again or undo unfolds it)', () => {
  const LONG = 'Error: locator.click: Timeout\n  at login.spec.ts:12\n  at run'
  /** A composer with the history on, as the editor the fold helpers take. */
  const fakeEditor = (text = 'Look: ') => {
    const doc = schema.nodes.doc.create(null, para(text))
    let state = EditorState.create({ doc, plugins: [history()], selection: TextSelection.create(doc, 1 + text.length) })
    const view = { get state() { return state }, dispatch: (tr: Transaction) => { state = state.apply(tr) } }
    const editor = { isDestroyed: false, view, get state() { return state } } as unknown as Editor
    const run = (command: (s: EditorState, d: (tr: Transaction) => void) => boolean) => command(state, view.dispatch)
    return { editor, run, text: () => plainText(state.doc), doc: () => state.doc }
  }

  it('folds into a pending pill (a space before it), then settles in place: one undo unfolds, a second takes the paste out', () => {
    const e = fakeEditor()
    foldPastedText(e.editor, LONG, { pending: 'p1', title: 'Error…' })
    expect(e.text()).toBe(`Look: ${PILL_CHAR}`)
    expect(settleFolded(e.editor, 'p1', { id: 'u1', title: 'Error: locator.click · 3 lines' }, LONG)).toBe(true)
    expect(pillIds(e.doc())).toEqual(['u1'])
    e.run(undo)
    expect(e.text()).toBe(`Look: ${LONG}`)
    e.run(undo)
    expect(e.text()).toBe('Look: ')
  })

  it('a skill an app calls goes before what is typed, once, as one undo step', () => {
    const e = fakeEditor('the basket')
    prependText(e.editor, '/renshi:testing:set-up ')
    expect(e.text()).toBe('/renshi:testing:set-up the basket')
    prependText(e.editor, '/renshi:testing:set-up ')
    expect(e.text()).toBe('/renshi:testing:set-up the basket')
    undo(e.editor.state, e.editor.view.dispatch)
    expect(e.text()).toBe('the basket')
    const empty = fakeEditor('')
    prependText(empty.editor, '$testing:set-up ')
    expect(empty.text()).toBe('$testing:set-up ')
  })

  it('pills become words where they are, as one edit, the caret in its place', () => {
    const doc = schema.nodes.doc.create(null, [para(pill('a'), ' and ', pill('b'), ' then'), para(pill('a'), '!')])
    let state = EditorState.create({ doc, plugins: [history()], selection: TextSelection.create(doc, 12) })
    const at = plainText(doc).length - textOffset(doc, 12)
    const view = { get state() { return state }, dispatch: (tr: Transaction) => { state = state.apply(tr) } }
    const editor = { isDestroyed: false, view, get state() { return state } } as unknown as Editor
    pillsToText(editor, new Map([['a', 'src/login.ts']]))
    expect(plainText(state.doc)).toBe(`src/login.ts and ${PILL_CHAR} then\nsrc/login.ts!`)
    expect(pillIds(state.doc)).toEqual(['b'])
    expect(plainText(state.doc).length - textOffset(state.doc, state.selection.head)).toBe(at + 'src/login.ts'.length - 1)
    undo(state, view.dispatch)
    expect(pillIds(state.doc)).toEqual(['a', 'b', 'a'])
  })

  it('a failed upload gives the text back', () => {
    const e = fakeEditor()
    foldPastedText(e.editor, LONG, { pending: 'p1', title: 'Error…' })
    expect(settleFolded(e.editor, 'p1', null, LONG)).toBe(true)
    expect(pillIds(e.doc())).toEqual([])
    expect(e.text()).toContain('at run')
  })

  it('a pill already undone has nothing to settle', () => {
    const e = fakeEditor()
    foldPastedText(e.editor, LONG, { pending: 'p1', title: 'Error…' })
    e.run(undo)
    expect(settleFolded(e.editor, 'p1', { id: 'u1', title: 't' }, LONG)).toBe(false)
  })

  it('pasting the same text again finds the pill before the caret and unfolds it as one undo step', () => {
    const e = fakeEditor()
    foldPastedText(e.editor, LONG, { pending: 'p1', title: 'Error…' })
    settleFolded(e.editor, 'p1', { id: 'u1', title: 't' }, LONG)
    const at = pillBeforeCaret(e.editor, (a) => a.id === 'u1')
    expect(at).toBeGreaterThan(0)
    expect(pillBeforeCaret(e.editor, (a) => a.id === 'other')).toBe(-1)
    unfoldPill(e.editor, at, LONG)
    expect(pillIds(e.doc())).toEqual([])
    expect(e.text()).toContain('at run')
    e.run(undo)
    expect(pillIds(e.doc())).toEqual(['u1'])
  })

  it('words typed after the pill: the next paste is a new one', () => {
    const e = fakeEditor()
    foldPastedText(e.editor, LONG, { pending: 'p1', title: 'Error…' })
    settleFolded(e.editor, 'p1', { id: 'u1', title: 't' }, LONG)
    e.editor.view.dispatch(e.editor.state.tr.insertText('and '))
    expect(pillBeforeCaret(e.editor, (a) => a.id === 'u1')).toBe(-1)
  })
})

describe('a part only a newer Renshi knows', () => {
  it('is left out of the editor (main keeps it with the message)', () => {
    expect(docToParts(partsToDoc([{ text: 'look' }, { hologramId: 'x' } as never], () => ''))).toEqual([{ text: 'look' }])
  })
})

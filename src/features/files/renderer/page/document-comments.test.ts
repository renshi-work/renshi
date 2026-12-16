import { describe, expect, it, vi } from 'vitest'
import { Schema } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import { CommentHighlights, commentAfter, followPassages, resolveTextAnchor, setCommentHighlights, type TextAnchor } from './document-comments'

// The editor's links take window.api as they load.
vi.hoisted(() => {
  const anything: unknown = new Proxy(() => undefined, { get: () => anything })
  vi.stubGlobal('window', { api: anything, addEventListener: () => undefined })
})

/** A document's text with one position per character, as `docText` gives it (positions start at 1, inside the first block). */
const doc = (text: string) => ({ text, pos: [...text].map((_, i) => i + 1) })
const anchor = (quote: string, prefix: string, suffix: string): TextAnchor => ({ type: 'text', quote, prefix, suffix })

describe('resolveTextAnchor (where a commented passage is now; null = outdated)', () => {
  const before = 'Given a signed-in customer and a cart with two items'
  const and = anchor('and', 'Given a signed-in customer ', ' a cart with two items')

  it('finds the passage where it was, positions spanning the quote', () => {
    const at = before.indexOf('and')
    expect(resolveTextAnchor(doc(before), and)).toEqual({ from: at + 1, to: at + 4 })
  })

  it('follows a short quote that moved with its surroundings', () => {
    const text = `# Checkout\n\n${before}`
    const at = text.indexOf('and')
    expect(resolveTextAnchor(doc(text), and)).toEqual({ from: at + 1, to: at + 4 })
  })

  it('detaches a short quote whose passage was deleted rather than moving it to the same word elsewhere', () => {
    expect(resolveTextAnchor(doc('Search and filter the orders list'), and)).toBeNull()
  })

  it('keeps a short quote while at least 8 characters of one side still match', () => {
    const text = 'Given a signed-in customer and an empty cart'
    expect(resolveTextAnchor(doc(text), and)).not.toBeNull()
  })

  it('finds a distinctive quote (24 characters or more) even when its surroundings changed', () => {
    const long = anchor('the refund reaches the original card', 'Then ', '.')
    expect(resolveTextAnchor(doc('After a week, the refund reaches the original card in full'), long)).not.toBeNull()
  })

  it('picks, among several matches, the one whose surroundings fit best', () => {
    const text = 'Pay and confirm. Given a signed-in customer and a cart with two items'
    const at = text.lastIndexOf('and')
    expect(resolveTextAnchor(doc(text), and)).toEqual({ from: at + 1, to: at + 4 })
  })

  it('has nothing to find for an empty quote, or a quote no longer in the text', () => {
    expect(resolveTextAnchor(doc(before), anchor('', '', ''))).toBeNull()
    expect(resolveTextAnchor(doc(before), anchor('three items', 'with ', ''))).toBeNull()
  })
})

describe('followPassages', () => {
  const schema = new Schema({
    nodes: { doc: { content: 'table' }, table: { content: 'row+' }, row: { content: 'p+' }, p: { content: 'text*' }, text: {} }
  })
  const row = (...cells: string[]) => schema.node('row', null, cells.map((c) => schema.node('p', null, [schema.text(c)])))
  const page = (...rows: ReturnType<typeof row>[]) => schema.node('doc', null, [schema.node('table', null, rows)])
  const before = page(row('one', 'see the site'), row('two', 'other'))
  // "the" of "see the site".
  const range = { from: 12, to: 15 }

  it('widens a passage to the words replaced across its edge', () => {
    expect(before.textBetween(range.from, range.to)).toBe('the')
    const tr = EditorState.create({ doc: before }).tr.insertText('a place', range.from + 1, range.to + 5)
    expect(followPassages(tr, new Map([['c1', range]])).get('c1')?.quote).toBe('ta place')
  })

  it('never stretches one over the table when its rows move', () => {
    const tr = EditorState.create({ doc: before }).tr
    tr.replaceWith(0, before.content.size, page(row('two', 'other'), row('one', 'see the site')).firstChild!)
    expect(followPassages(tr, new Map([['c1', range]])).size).toBe(0)
  })
})

describe('commentAfter (a link icon belongs to the comment on the link\'s first character)', () => {
  it('finds the comment whose passage holds the next character only', () => {
    const schema = new Schema({ nodes: { doc: { content: 'p' }, p: { content: 'text*' }, text: {} } })
    const plugins = CommentHighlights.config.addProseMirrorPlugins!.call({} as never)
    let state = EditorState.create({ schema, plugins, doc: schema.node('doc', null, [schema.node('p', null, [schema.text('see the site')])]) })
    const editor = { view: { get state() { return state }, dispatch: (tr: typeof state.tr) => (state = state.apply(tr)) } }
    Object.defineProperty(editor, 'state', { get: () => state })
    setCommentHighlights(editor as never, [{ id: 'c1', from: 5, to: 8, tone: 'comment' }])
    expect([4, 5, 7, 8].map((pos) => commentAfter(state, pos))).toEqual([null, 'c1', 'c1', null])
  })
})

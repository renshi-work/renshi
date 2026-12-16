import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/react'
import { MarkdownManager } from '@tiptap/markdown'
import { history, redo, undo, undoDepth } from '@tiptap/pm/history'
import { Node } from '@tiptap/pm/model'
import { AllSelection, EditorState, NodeSelection, Plugin, TextSelection, type Command, type Transaction } from '@tiptap/pm/state'
import { addingKey, followAdding, insertMediaTr, landingOf, selectedOver, spotAt, type Adding } from './media-insert'
import { liftMediaMarks } from './markdown-image'
import { markdownSource } from './markdown-source'
import { noteBlocks } from './note-schema'

const extensions = noteBlocks('markdown')
const schema = getSchema(extensions)
const manager = new MarkdownManager({ extensions, markedOptions: { gfm: true } })
const serialize = manager.serialize.bind(manager)
// As the editor's own (MarkdownImage).
manager.serialize = (content) => serialize(liftMediaMarks(content))

const parse = (text: string) => Node.fromJSON(schema, manager.parse(text))
const plugins = [history(), new Plugin<readonly Adding[]>({ key: addingKey, state: { init: () => [], apply: (tr, adding) => followAdding(adding, tr) } })]

/** A document whose text has the caret at `|`, or a selection between two. */
function page(marked: string) {
  const text = marked.replaceAll('¦', '')
  const doc = parse(text)
  const source = markdownSource(manager, text, doc)
  const places: number[] = []
  parse(marked).descendants((node, pos) => {
    if (node.isText) [...node.text!].forEach((c, i) => c === '¦' && places.push(pos + i - places.length))
  })
  let state = EditorState.create({ doc, plugins })
  if (places.length) state = state.apply(state.tr.setSelection(TextSelection.create(doc, places[0], places[1] ?? places[0])))
  return { state, save: (edited: EditorState) => source.save(edited.doc) }
}

let id = 0
const PNG = { src: 'media/a.png', alt: 'a' }
const start = (state: EditorState, spot = spotAt(state.doc, state.selection.from), over = selectedOver(state)) =>
  state.apply(state.tr.setMeta(addingKey, { start: { ...spot, id: ++id, over, label: 'Adding a.png…', here: true } }))
const finish = (state: EditorState, media = [PNG], which = id) => state.apply(insertMediaTr(state, addingKey.getState(state)!.find((a) => a.id === which)!, media))
const run = (state: EditorState, command: Command) => {
  let next = state
  command(state, (tr: Transaction) => void (next = state.apply(tr)))
  return next
}

/** What the file says after a paste, checked to read back as the document it was saved from. */
function pasted(marked: string, media = [PNG]) {
  const { state, save } = page(marked)
  const after = finish(start(state), media)
  after.doc.check()
  const saved = save(after)
  const shown = (doc: Node) => {
    const all: string[] = []
    doc.descendants((n) => void all.push(n.isText ? n.text!.trim() : n.type.name === 'image' ? `${n.attrs.src} ${n.attrs.alt}` : n.type.name))
    return all.filter((said) => said !== 'paragraph' && said)
  }
  expect(shown(parse(saved))).toEqual(shown(after.doc))
  // Opened again and left as it is, the file does not change.
  const reopened = parse(saved)
  expect(markdownSource(manager, saved, reopened).save(reopened)).toBe(saved)
  return saved
}

const IMAGE = '![a](media/a.png)'
const B = { src: 'media/b c.mp4', alt: 'b' }

describe('where pasted media goes, as the file says it', () => {
  it.each([
    ['at the end of a paragraph: a line of its own after it', '*One*¦\n\nTwo', `*One*\n\n${IMAGE}\n\nTwo`],
    ['at the start of one: before it', 'One\n\n¦Two', `One\n\n${IMAGE}\n\nTwo`],
    ['in the middle of a text: right there', 'One ¦two', `One ${IMAGE}two`],
    ['at the end of a heading', '# One¦\n\nTwo', `# One\n\n${IMAGE}\n\nTwo`],
    ['in the middle of a heading', '# One ¦two', `# One ${IMAGE}two`],
    ['at the end of an item: in the item', '* one¦\n* two', `* one\n\n  ${IMAGE}\n* two`],
    ['at the start of an item', '- one\n- ¦two', `- one\n- ${IMAGE}\n\n  two`],
    ['in a numbered item', '1. one¦\n2. two', `1. one\n\n   ${IMAGE}\n2. two`],
    ['in an item with a list of its own', '- one¦\n  - two', `- one\n\n  ${IMAGE}\n  - two`],
    ['in a quote', '> one¦', `> one\n>\n> ${IMAGE}`],
    ['in a table cell: in the cell', '| A | B |\n| --- | --- |\n| one¦ | two |', `| A | B |\n| --- | --- |\n| one${IMAGE} | two |`],
    ['in a code block: after it', '```js\nlet ¦a\n```\n\nTwo', `\`\`\`js\nlet a\n\`\`\`\n\n${IMAGE}\n\nTwo`]
  ])('%s', (_, text, saved) => expect(pasted(text)).toBe(saved))

  it('in a task: in the task', () => {
    const saved = pasted('- [ ] one¦\n- [x] two')
    expect(saved).toContain('- [ ] one\n')
    expect(saved).toContain(`  ${IMAGE}`)
    expect(saved).toContain('- [x] two')
  })

  it('only the block touched is written anew', () => {
    const text = 'Setext\n===\n\n* star   one\n* two\n\n<!-- kept -->\n\nOne¦\n\n| a|b |\n|-|:-:|\n| 1|2 |\n'
    expect(pasted(text)).toBe(text.replace('One¦', `One\n\n${IMAGE}`))
  })

  it('several keep their order, each on a line of its own, side by side in a text and in a cell', () => {
    expect(pasted('One¦\n\nTwo', [PNG, B])).toBe(`One\n\n${IMAGE}\n\n![b](<media/b c.mp4>)\n\nTwo`)
    expect(pasted('a ¦b', [PNG, B])).toBe(`a ${IMAGE} ![b](<media/b c.mp4>)b`)
    expect(pasted('| A |\n| --- |\n| ¦x |', [PNG, PNG])).toContain(`| ${IMAGE} ${IMAGE}x |`)
  })

  it('names and descriptions markdown gives a meaning are read back', () => {
    for (const alt of ['a [b] c', 'a | b', 'x *y* _z_', '`c`', '1. a', '<b>']) {
      const media = [{ src: 'media/a%20b.png', alt }]
      pasted('One¦', media)
      pasted('| A |\n| --- |\n| x ¦y |', media)
      pasted('- a ¦b', media)
    }
  })

  it('an empty document, and an empty line, are filled', () => {
    const empty = EditorState.create({ doc: schema.node('doc', null, [schema.node('paragraph')]), plugins })
    const filled = finish(start(empty), [PNG, B])
    expect(filled.doc.childCount).toBe(2)
    expect(filled.doc.firstChild!.firstChild!.attrs.src).toBe(PNG.src)
    expect(filled.selection.$head.parent).toBe(filled.doc.lastChild)
    expect(filled.selection.$head.parentOffset).toBe(1)

    const item = EditorState.create({ doc: schema.node('doc', null, [schema.node('bulletList', null, [schema.node('listItem', null, [schema.node('paragraph')])])]), plugins })
    expect(manager.serialize(finish(start(item.apply(item.tr.setSelection(TextSelection.create(item.doc, 3))))).doc.toJSON()).trim()).toBe(`- ${IMAGE}`)
  })
})

describe('what is selected', () => {
  it('is replaced: words, a whole line, several, everything', () => {
    expect(pasted('One ¦two¦ three')).toBe(`One ${IMAGE} three`)
    expect(pasted('One\n\n¦two¦\n\nthree')).toBe(`One\n\n${IMAGE}\n\nthree`)
    expect(pasted('One ¦two\n\nthree¦ four')).toBe(`One ${IMAGE} four`)
    const { state, save } = page('One\n\n- two\n')
    const all = state.apply(state.tr.setSelection(new AllSelection(state.doc)))
    expect(save(finish(start(all))).trim()).toBe(IMAGE)
  })

  it('is replaced when it is a block or an image', () => {
    const { state, save } = page('One\n\n---\n\n![x](x.png)\n\nTwo')
    const rule = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, 5)))
    expect(save(finish(start(rule)))).toBe(`One\n\n${IMAGE}\n\n![x](x.png)\n\nTwo`)
    const image = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, 7)))
    expect(save(finish(start(image)))).toBe(`One\n\n---\n\n${IMAGE}\n\nTwo`)
  })

  it('stays when it was typed in or over meanwhile', () => {
    const { state, save } = page('One ¦two¦ three')
    const inside = start(state)
    expect(save(finish(inside.apply(inside.tr.insertText('X', 6))))).toContain('tXwo three')
    const over = start(state)
    expect(save(finish(over.apply(over.tr.insertText('new'))))).toContain('new')
  })
})

describe('while the file is copied', () => {
  it('what is typed on goes after it, and the caret stays with what is typed', () => {
    const { state, save } = page('One¦')
    let now = start(state)
    now = now.apply(now.tr.split(now.selection.from))
    now = now.apply(now.tr.insertText('typed'))
    const after = finish(now)
    expect(save(after)).toBe(`One\n\n${IMAGE}\n\ntyped`)
    expect(after.selection.$head.parent.textContent).toBe('typed')

    const same = start(state)
    expect(save(finish(same.apply(same.tr.insertText(' more'))))).toBe(`One more\n\n${IMAGE}`)
  })

  it('an empty line typed in stays after it', () => {
    const empty = EditorState.create({ doc: schema.node('doc', null, [schema.node('paragraph')]), plugins })
    const now = start(empty)
    expect(manager.serialize(finish(now.apply(now.tr.insertText('typed'))).doc.toJSON()).trim()).toBe(`${IMAGE}\n\ntyped`)
  })

  it('its place moves with the text before it', () => {
    const { state, save } = page('One\n\nTwo¦')
    const now = start(state)
    expect(save(finish(now.apply(now.tr.insertText('Zero ', 1))))).toBe(`Zero One\n\nTwo\n\n${IMAGE}`)
  })

  it('its paragraph taken out, it goes where that was', () => {
    const { state, save } = page('One\n\nTwo¦\n\nThree')
    const now = start(state)
    expect(save(finish(now.apply(now.tr.delete(5, 10))))).toBe(`One\n\n${IMAGE}\n\nThree`)
  })

  it.each([
    ['changed elsewhere: in the same place', 'Zero\n\nOne\n\nTwo\n\nThree!', `Zero\n\nOne\n\nTwo\n\n${IMAGE}\n\nThree!`],
    ['changed after it', 'One\n\nTwo\n\nOther', `One\n\nTwo\n\n${IMAGE}\n\nOther`],
    ['changed all around it: at the end', 'Nothing of it', `Nothing of it\n\n${IMAGE}`]
  ])('the text replaced from outside, %s', (_, text, saved) => {
    const { state } = page('One\n\nTwo¦\n\nThree')
    const now = start(state)
    const after = finish(now.apply(now.tr.replaceWith(0, now.doc.content.size, parse(text).content)))
    after.doc.check()
    expect(manager.serialize(after.doc.toJSON()).trim()).toBe(saved)
  })

  it.each([[[1, 2]], [[2, 1]]])('two pastes at one place keep their order, copied in the order %s', (order) => {
    for (const text of ['One¦\n\nTwo', 'One ¦two', '| A |\n| --- |\n| x¦y |']) {
      const { state, save } = page(text)
      const first = id + 1
      let now = start(start(state))
      for (const n of order) now = finish(now, [n === 1 ? PNG : { src: 'media/b.png', alt: 'b' }], first + n - 1)
      const saved = save(now)
      expect(saved.indexOf('a.png'), saved).toBeLessThan(saved.indexOf('b.png'))
      expect(addingKey.getState(now)).toEqual([])
    }
  })
})

describe('undo', () => {
  it('takes the media out alone, and redo puts it back', () => {
    const { state, save } = page('One¦')
    let now = state.apply(state.tr.insertText(' typed'))
    now = finish(start(now), [PNG, B])
    expect(undoDepth(now)).toBe(2)
    const undone = run(now, undo)
    expect(save(undone)).toBe('One typed')
    expect(save(run(undone, redo))).toBe(`One typed\n\n${IMAGE}\n\n![b](<media/b c.mp4>)`)
    expect(save(run(undone, undo))).toBe('One')
  })
})

describe('landingOf', () => {
  it('between two items or two rows, the text nearby', () => {
    const list = parse('- one\n- two')
    // After the first item.
    expect(landingOf(list, { pos: 1 + list.firstChild!.firstChild!.nodeSize, as: 'before' })).toEqual({ in: 'block', at: 7 })
    const table = parse('| A |\n| --- |\n| b |')
    expect(landingOf(table, { pos: 1, as: 'before' }).in).toBe('text')
  })

  it('every place of a document has one that takes the media', () => {
    const { state } = page('# T\n\nOne *two*\n\n- a\n  - b\n- [ ] c\n\n> q\n\n```\ncode\n```\n\n| A | B |\n| --- | --- |\n| 1 | ![x](x.png) |\n\n---\n\nend')
    for (let pos = 0; pos <= state.doc.content.size; pos++) {
      const after = finish(start(state, spotAt(state.doc, pos), null), [PNG, B])
      after.doc.check()
      let images = 0
      after.doc.descendants((n) => void (n.type.name === 'image' && images++))
      expect(images, `at ${pos}`).toBe(3)
      expect(after.doc.textContent.replace(/ /g, ''), `at ${pos}`).toBe(state.doc.textContent.replace(/ /g, ''))
    }
  })
})

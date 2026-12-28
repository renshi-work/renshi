import { describe, expect, it } from 'vitest'
import { getSchema, type JSONContent } from '@tiptap/react'
import { MarkdownManager } from '@tiptap/markdown'
import { Node } from '@tiptap/pm/model'
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state'
import { liftMediaMarks } from './markdown-image'
import { mergeEdit } from './markdown-merge'
import { joinFrontMatter, markdownSource, splitFrontMatter } from './markdown-source'
import { indentListItem } from './note-editor'
import { noteBlocks } from './note-schema'

const extensions = noteBlocks('markdown')
const schema = getSchema(extensions)

function createManager() {
  const manager = new MarkdownManager({ extensions, markedOptions: { gfm: true } })
  // As the editor's own (MarkdownImage).
  const serialize = manager.serialize.bind(manager)
  manager.serialize = (content) => serialize(liftMediaMarks(content))
  return manager
}
const plain = createManager()
/** In the app the DOM reads HTML: a comment is an empty line there, its text here, `<br>` a line break in both. */
const app = createManager()
Object.assign(app, {
  parseHTMLToken: ({ raw = '', block }: { raw?: string; block?: boolean }): JSONContent[] | null => {
    if (/^<br\s*\/?>$/.test(raw.trim())) return [{ type: 'hardBreak' }]
    const text = raw.replace(/<!--[^]*?-->|<[^>]*>/g, '').trim()
    if (!block) return text ? [{ type: 'text', text }] : null
    return [{ type: 'paragraph', ...(text && { content: [{ type: 'text', text }] }) }]
  }
})

const open = (text: string, manager = plain) => {
  const read = () => Node.fromJSON(schema, manager.parse(text))
  const doc = read()
  const source = markdownSource(manager, text, doc)
  return { doc, read, source, state: EditorState.create({ doc }) }
}

/** The position of `words` in the document, and after them. */
function find(doc: Node, words: string): { from: number; to: number } {
  let from = -1
  doc.descendants((node, pos) => {
    const at = node.isTextblock && from < 0 ? node.textBetween(0, node.content.size, '', '\n').indexOf(words) : -1
    if (at >= 0) from = pos + 1 + at
  })
  if (from < 0) throw new Error(`No "${words}"`)
  return { from, to: from + words.length }
}

/** The block `words` are in, at the top of the document. */
function blockOf(doc: Node, words: string) {
  const $pos = doc.resolve(find(doc, words).from)
  return { from: $pos.before(1), to: $pos.after(1), node: $pos.node(1) }
}

/** The text saved after an edit. */
function edit(text: string, change: (tr: Transaction, doc: Node) => unknown, manager = plain): string {
  const { doc, source, state } = open(text, manager)
  const tr = state.tr
  change(tr, doc)
  return source.save(tr.doc)
}
/** `words` replaced, through the document. */
const replace = (text: string, words: string, by: string, manager = plain) =>
  edit(text, (tr, doc) => tr.insertText(by, find(doc, words).from, find(doc, words).to), manager)
const paragraph = (text: string) => schema.nodes.paragraph.create(null, text ? schema.text(text) : null)

const MIXED = `<!-- licence: kept -->
Setext title
============

First   paragraph, R&D with *one* and __two__,
wrapped on a line.



#### Level four ####
* star one
  continued here
* star two
    1) nested & numbered
    2) second

[ref]: https://example.com/a?b=1&c=2 "The title"
See [the reference][ref] and <https://auto.link>.
<!-- between -->

| Left|Right |
|:--|--:|
| cell | 1 |
| b & c | 2 |

~~~js title=x
const a = 1   // two  spaces
~~~

- [ ] todo one
- [x] todo two

> quoted
continued lazily

***
Last words\\
after a break  `

describe('saving a markdown file', () => {
  for (const [ending, text] of [
    ['LF', MIXED],
    ['CRLF', MIXED.replaceAll('\n', '\r\n')],
    ['a final newline', `${MIXED}\n`],
    ['blank lines around it', `\n\n\n${MIXED}\n\n\n`]
  ] as const) {
    describe(`with ${ending}`, () => {
      it('changes nothing without an edit', () => {
        const { read, source, doc } = open(text)
        expect(source.save(doc)).toBe(text)
        expect(source.save(read())).toBe(text)
      })

      it.each(['title', 'two', 'wrapped', 'Level', 'continued here', 'star two', 'numbered', 'the reference', 'cell', 'const', 'todo two', 'lazily', 'after'])(
        'changes the word "%s" and no other byte, and nothing once undone',
        (words) => {
          const { doc, source, state } = open(text)
          const { from, to } = find(doc, words)
          const edited = state.tr.insertText('NEW', from, to).doc
          const place = text.indexOf(words)
          expect(source.save(edited)).toBe(`${text.slice(0, place)}NEW${text.slice(place + words.length)}`)
          const undone = EditorState.create({ doc: edited }).tr.insertText(words, from, from + 3).doc
          expect(source.save(undone)).toBe(text)
        }
      )
    })
  }

  it('edits in two places, the second after a save', () => {
    const { doc, source, state } = open(MIXED)
    const first = state.tr.insertText('NEW', find(doc, 'title').from, find(doc, 'title').to).doc
    expect(source.save(first)).toBe(MIXED.replace('Setext title', 'Setext NEW'))
    const second = EditorState.create({ doc: first }).tr.insertText('!', find(first, 'todo one').to).doc
    expect(source.save(second)).toBe(MIXED.replace('Setext title', 'Setext NEW').replace('todo one', 'todo one!'))
  })
})

describe('blocks added, removed and moved', () => {
  const TEXT = '# One\n* a & b\n* c\n\nTwo __x__\n\n\n\n### Three ###\n\n~~~\ncode\n~~~\n\nLast\n'
  const remove = (words: string) => (tr: Transaction, doc: Node) => tr.delete(blockOf(doc, words).from, blockOf(doc, words).to)

  it.each<[string, string, (tr: Transaction, doc: Node) => unknown, string]>([
    ['a new paragraph', TEXT, (tr, doc) => tr.insert(blockOf(doc, 'Two').from, paragraph('New & *new*')), TEXT.replace('* c\n\n', '* c\n\nNew &amp; \\*new\\*\n\n')],
    ['one at the top', TEXT, (tr) => tr.insert(0, paragraph('New')), `New\n\n${TEXT}`],
    ['one at the end', TEXT, (tr) => tr.insert(tr.doc.content.size, paragraph('New')), `${TEXT.trimEnd()}\n\nNew\n`],
    ['one at the end of a file without a final newline', 'One', (tr) => tr.insert(tr.doc.content.size, paragraph('New')), 'One\n\nNew'],
    ['one after a heading with no blank line under it', TEXT, (tr, doc) => tr.insert(blockOf(doc, 'One').to, paragraph('New')), TEXT.replace('# One\n', '# One\n\nNew\n')],
    ['a level 5 heading', TEXT, (tr, doc) => tr.insert(blockOf(doc, 'Last').from, schema.nodes.heading.create({ level: 5 }, schema.text('New'))), TEXT.replace('Last', '##### New\n\nLast')],
    ['a removed block', TEXT, remove('Two'), TEXT.replace('Two __x__\n\n', '')],
    ['the first block removed', TEXT, remove('One'), TEXT.replace('# One\n', '')],
    ['the last block removed', TEXT, remove('Last'), TEXT.replace('\n\nLast', '')],
    ['a block between two paragraphs removed', 'One\n# Two\nThree', remove('Two'), 'One\n\nThree'],
    ['a heading made a paragraph, above a line of text', '# One\ntext\n', (tr) => tr.setNodeMarkup(0, schema.nodes.paragraph), 'One\n\ntext\n'],
    ['a paragraph of two lines made a heading', 'One\ntwo\n\ntext\n', (tr) => tr.setNodeMarkup(0, schema.nodes.heading, { level: 4 }), '#### One two\n\ntext\n'],
    ['a paragraph split', 'One R&D two\n\nx', (tr, doc) => tr.delete(find(doc, 'two').from - 1, find(doc, 'two').from).split(find(doc, 'two').from - 1), 'One R&D\n\ntwo\n\nx'],
    ['everything removed', TEXT, (tr, doc) => tr.delete(0, doc.content.size), '\n'],
    ['an empty line added between blocks', 'One\n\nTwo\n', (tr, doc) => tr.insert(blockOf(doc, 'Two').from, paragraph('')), 'One\n\n\n\nTwo\n'],
    ['an empty line removed', 'One\n\n\n\nTwo\n', (tr, doc) => tr.delete(doc.child(0).nodeSize, doc.child(0).nodeSize + 2), 'One\n\nTwo\n'],
    ['empty lines at the end', TEXT, (tr) => tr.insert(tr.doc.content.size, [paragraph(''), paragraph('')]), TEXT]
  ])('%s', (_, text, change, expected) => {
    expect(edit(text, change)).toBe(expected)
  })

  it('a moved block keeps its text', () => {
    const moved = edit(TEXT, (tr, doc) => {
      const { from, to, node } = blockOf(doc, 'a & b')
      tr.delete(from, to).insert(tr.doc.content.size, node)
    })
    expect(moved).toBe('# One\n\nTwo __x__\n\n\n\n### Three ###\n\n~~~\ncode\n~~~\n\nLast\n\n* a & b\n* c\n')
  })

  it('text typed into an empty file', () => {
    expect(edit('', (tr) => tr.insert(0, paragraph('New')))).toBe('New')
  })
})

describe('a change inside a list, a table or code', () => {
  const LIST = '1. one `a`\n   continued __here__\n\n   more\n2. two\n   ```js\n   x()\n   ```\n3. three\n    - nested\n      on two lines\n'
  const item = (words: string) => schema.nodes.listItem.create(null, paragraph(words))
  const itemOf = (doc: Node, words: string) => {
    const $pos = doc.resolve(find(doc, words).from)
    return { from: $pos.before(2), to: $pos.after(2) }
  }

  it.each<[string, string, (tr: Transaction, doc: Node) => unknown, string]>([
    ['one item', LIST, (tr, doc) => tr.insertText('NEW', find(doc, 'more').from, find(doc, 'more').to), LIST.replace('more', 'NEW')],
    ['a nested item', LIST, (tr, doc) => tr.insertText('NEW', find(doc, 'nested').from, find(doc, 'nested').to), LIST.replace('nested', 'NEW')],
    ['an item added', '- a\n  b\n- c & d\n', (tr, doc) => tr.insert(itemOf(doc, 'c & d').to, item('new')), '- a\n  b\n- c & d\n- new\n'],
    ['an item added to a list with another marker', '* a\n  b\n\n* c & d\n', (tr, doc) => tr.insert(itemOf(doc, 'c & d').to, item('new')), '* a\n  b\n\n* c & d\n* new\n'],
    ['an item split at a line break', '* a\n  b\n* c & d\n', (tr, doc) => tr.split(find(doc, 'a').to, 2), '* a\n*   b\n* c & d\n'],
    ['an item removed', '* a\n  b\n* c & d\n* e\n', (tr, doc) => tr.delete(itemOf(doc, 'c & d').from, itemOf(doc, 'c & d').to), '* a\n  b\n* e\n'],
    ['a checked box', '* [ ] a & b\n* [ ] c\n', (tr) => tr.setNodeMarkup(1, null, { checked: true }), '* [x] a & b\n* [ ] c\n'],
    ['a wider cell', '|a|b|\n|-|:-:|\n|1 & 2|3|\n|4|5|\n', (tr, doc) => tr.insertText(' and much more', find(doc, '4').to), '|a|b|\n|-|:-:|\n|1 & 2|3|\n|4 and much more|5|\n'],
    ['a line of code', '~~~~js {1}\na  =  1\n```\nb\n~~~~\n', (tr, doc) => tr.insertText('c', find(doc, 'b').from, find(doc, 'b').to), '~~~~js {1}\na  =  1\n```\nc\n~~~~\n']
  ])('%s', (_, text, change, expected) => {
    expect(edit(text, change)).toBe(expected)
  })

  it('a link that says its address', () => {
    const saved = edit('see [a.md](a.md) & b\n', (tr, doc) => tr.insertText('X', find(doc, 'a.md').to))
    expect(saved).toBe('see [a.mdX](a.md) & b\n')
  })

  it('code keeps the bold and the link around it', () => {
    const { doc } = open('**`a`** [`b`](c.md)\n')
    expect(() => doc.check()).not.toThrow()
  })

  it('shows code in a numbered list, which TipTap dropped', () => {
    expect(open('1. a\n\n   b\n\n   ```js\n   x\n   ```\n').doc.textContent).toContain('x')
  })

  it('writes code holding a fence between longer ones', () => {
    const code = schema.nodes.codeBlock.create(null, schema.text('```\nx\n```'))
    expect(edit('a', (tr) => tr.insert(tr.doc.content.size, code))).toBe('a\n\n````\n```\nx\n```\n````')
  })
})

describe('a first item nested by Tab, under an empty item', () => {
  const NB = '\u00a0'
  /** The text saved after Tab at the start of the item starting with `words`, and that text read again. */
  function tab(text: string, words: string) {
    const { doc, source, state } = open(text)
    let edited = state.apply(state.tr.setSelection(TextSelection.create(doc, find(doc, words).from)))
    expect(indentListItem(edited, (tr) => (edited = edited.apply(tr)))).toBe(true)
    const saved = source.save(edited.doc)
    return { saved, edited: edited.doc, read: Node.fromJSON(schema, plain.parse(saved)) }
  }

  it.each([
    ['at the top', 'Intro & more\n\n- **Request:** one\n- two\n\nEnd\n', 'Request', `Intro & more\n\n- ${NB}\n  - **Request:** one\n- two\n\nEnd\n`],
    ['in a sub-list', 'Intro & more\n\n- a\n- b\n  - nested\n  - n2\n', 'nested', `Intro & more\n\n- a\n- b\n  - ${NB}\n    - nested\n  - n2\n`],
    ['in a numbered list', 'Intro & more\n\n1. one\n2. two\n', 'one', `Intro & more\n\n1. ${NB}\n   1. one\n2. two\n`],
    ['in a numbered sub-list', '1. a\n   1. one\n   2. two\n', 'one', `1. a\n   1. ${NB}\n      1. one\n   2. two\n`],
    ['in a to-do list', 'Intro & more\n\n- [ ] t1\n- [ ] t2\n', 't1', 'Intro & more\n\n- [ ] \n  - [ ] t1\n- [ ] t2\n']
  ])('%s: the empty line is kept and reads back', (_, text, words, expected) => {
    const { saved, edited, read } = tab(text, words)
    expect(saved).toBe(expected)
    expect(read.eq(edited)).toBe(true)
  })

  it.each([
    ['at the top', '- \n\nEnd\n', `- ${NB}\n  - &nbsp;\n\nEnd\n`],
    ['after a paragraph', 'Intro & more\n\n- \n', `Intro & more\n\n- ${NB}\n  - &nbsp;\n`],
    ['in a sub-list', '- a\n- b\n  - \n', `- a\n- b\n  - ${NB}\n    - &nbsp;\n`]
  ])('an empty first item just typed, %s: its empty lines read back', (_, text, expected) => {
    const { doc, source, state } = open(text.replace(/- \n/, '- x\n'))
    // As typed: the item's text removed, then Tab.
    const x = find(doc, 'x')
    let edited = state.apply(state.tr.delete(x.from, x.to))
    edited = edited.apply(edited.tr.setSelection(TextSelection.create(edited.doc, x.from)))
    expect(indentListItem(edited, (tr) => (edited = edited.apply(tr)))).toBe(true)
    const saved = source.save(edited.doc)
    expect(saved).toBe(expected)
    expect(Node.fromJSON(schema, plain.parse(saved)).eq(edited.doc)).toBe(true)
  })

  it.each([
    ['in a sub-list', '- a\n  - &nbsp;\n'],
    ['alone at the top', '- &nbsp;\n'],
    ['last at the top', '- a\n- &nbsp;\n\nEnd\n'],
    ['numbered', '1. a\n   1. &nbsp;\n']
  ])('an empty item with nothing under it, %s, reads back as one', (_, text) => {
    const { doc } = open(text)
    let empty = 0
    doc.descendants((node) => {
      if (node.type.name === 'listItem' && node.firstChild!.content.size === 0) empty++
    })
    expect(empty).toBe(1)
    expect(doc.textContent).not.toContain('&nbsp;')
    expect(plain.serialize(doc.toJSON())).toBe(text.trimEnd())
  })

  it.each([
    ['at the top, escaped as HTML', '- a\n- &amp;nbsp;\n'],
    ['at the top, escaped with a backslash', '- a\n- \\&nbsp;\n'],
    ['in a sub-list', '- a\n  - &amp;nbsp;\n'],
    ['numbered, escaped as HTML', '1. a\n2. &amp;nbsp;\n'],
    ['numbered, escaped with a backslash', '1. a\n2. \\&nbsp;\n']
  ])('an item whose words are "&nbsp;", %s, keeps them', (_, text) => {
    const { doc } = open(text)
    expect(find(doc, '&nbsp;').from).toBeGreaterThan(0)
    expect(doc.textContent).toBe('a&nbsp;')
  })

  it.each(['bulletList', 'orderedList'])('an item whose words are "&nbsp;" in a %s is written so that it reads back with them', (list) => {
    const item = (words: string) => schema.nodes.listItem.create(null, paragraph(words))
    const doc = schema.nodes.doc.create(null, schema.nodes[list].create(null, [item('a'), item('&nbsp;')]))
    const written = plain.serialize(doc.toJSON())
    expect(written).toContain('&amp;nbsp;')
    expect(Node.fromJSON(schema, plain.parse(written)).eq(doc)).toBe(true)
  })

  it('an empty item with a sub-list, as the serializer writes it, reads back', () => {
    const item = (...content: Node[]) => schema.nodes.listItem.create(null, content)
    const list = (...items: Node[]) => schema.nodes.bulletList.create(null, items)
    const doc = schema.nodes.doc.create(null, list(item(paragraph('a'), list(item(paragraph(''), list(item(paragraph('n'))))))))
    const written = plain.serialize(doc.toJSON())
    expect(written).not.toContain('&nbsp;')
    expect(Node.fromJSON(schema, plain.parse(written)).eq(doc)).toBe(true)
  })
})

describe('what the editor does not show', () => {
  it.each<[string, string, string, string]>([
    ['a comment beside the edited block', '<!-- a -->\n# One\n<!-- b -->\ntext\n<!-- c -->\n', 'One', '<!-- a -->\n# NEW\n<!-- b -->\ntext\n<!-- c -->\n'],
    ['a comment in the edited paragraph', 'some <!-- why --> text & more\n', 'text', 'some <!-- why --> NEW & more\n'],
    ['a comment against the edited word', 'some text<!-- why --> & more\n', 'text', 'some NEW<!-- why --> & more\n'],
    ['tags around the edited words', '<p align="center">\n  some text\n</p>\n\nafter\n', 'text', '<p align="center">\n  some NEW\n</p>\n\nafter\n'],
    ['tags around a link that says its address', '<p>\n  <a href="https://a.work">https://a.work</a> & more\n</p>\n', 'more', '<p>\n  <a href="https://a.work">https://a.work</a> & NEW\n</p>\n'],
    ['definitions, one of them given twice', '[a]: x.md\n[a]: y.md\n[b]: <z z.md>\n\nsee [a] & [c][b]\n\n[d]: w.md\n', 'see', '[a]: x.md\n[a]: y.md\n[b]: <z z.md>\n\nNEW [a] & [c][b]\n\n[d]: w.md\n'],
    ['a numbered list whose reference is defined under it', '1. see [a][b] & c\n\n[b]: x.md\n', 'c', '1. see [a][b] & NEW\n\n[b]: x.md\n']
  ])('%s', (_, text, words, expected) => {
    expect(replace(text, words, 'NEW', app)).toBe(expected)
  })

  const TEXT = 'One\n\n<!-- kept -->\n\nTwo\n\n[ref]: x.md\n\nThree\n'
  it.each<[string, (tr: Transaction, doc: Node) => unknown, string]>([
    ['the blocks around it removed', (tr, doc) => tr.delete(0, doc.content.size), '<!-- kept -->\n\n[ref]: x.md\n'],
    ['one written over the three', (tr, doc) => tr.replaceWith(0, doc.content.size, paragraph('New')), 'New\n\n<!-- kept -->\n\n[ref]: x.md\n'],
    ['a block added', (tr, doc) => tr.insert(blockOf(doc, 'Three').from, paragraph('New')), TEXT.replace('Two', 'Two\n\nNew')]
  ])('stays with %s', (_, change, expected) => {
    expect(edit(TEXT, change, app)).toBe(expected)
  })

  it('a comment in a paragraph the editor has to write stays, after it', () => {
    const saved = edit('a & b <!-- why -->\n', (tr, doc) => tr.insertText('c', find(doc, 'a').from, find(doc, 'b').to), app)
    expect(saved).toContain('<!-- why -->')
    expect(saved).toMatch(/^c/)
  })
})

describe('a paragraph the editor would write another way', () => {
  it('keeps its tags and entities when text is typed on the line after a <br> at its end', () => {
    const text = 'Press <kbd>S</kbd> &amp; go &nbsp; now.<br>\n\nNext\n'
    expect(edit(text, (tr) => tr.insertText('Then wait', tr.doc.child(0).nodeSize - 1), app)).toBe('Press <kbd>S</kbd> &amp; go &nbsp; now.<br>\nThen wait\n\nNext\n')
  })

  it('keeps them too on the empty line the editor shows between a <br> and the next line', () => {
    const text = 'With <kbd>S</kbd> <!-- why --> &nbsp; here.<br>\nSecond <a name="x"></a> after.\n'
    const typed = (words: string) => edit(text, (tr) => tr.insertText(words, find(tr.doc, 'here.').to + 1), app)
    expect(typed('New')).toBe('With <kbd>S</kbd> <!-- why --> &nbsp; here.<br>New\nSecond <a name="x"></a> after.\n')
    expect(edit('A <kbd>B</kbd> c.<br>\nSecond <a name="x"></a> after.\n', (tr) => tr.insertText('New', find(tr.doc, 'c.').to + 1), app)).toBe('A <kbd>B</kbd> c.<br>New\nSecond <a name="x"></a> after.\n')
  })

  it('keeps the entities of a paragraph it has to write', () => {
    // Every word changed: nothing is left to merge with.
    const all = (text: string, now: string) => edit(text, (tr) => tr.insertText(now, 1, tr.doc.child(0).nodeSize - 1), app)
    expect(all('a &nbsp; *b*\n', 'c &nbsp; d &copy; e')).toBe('c &nbsp; d &amp;copy; e\n')
    // Written as text in the file, it stays text.
    expect(all('a &amp;nbsp; *b*\n', 'c &nbsp; d')).toBe('c &amp;nbsp; d\n')
  })
})

describe('mergeEdit', () => {
  it('finds the edited place when the words are also in an address', () => {
    const tag = '<p>\n  <a href="https://a.work">a.work</a> & b\n</p>'
    expect(mergeEdit('[a.work](https://a.work) &amp; b', tag, '[a.workX](https://a.work) &amp; b')).toContain(tag.replace('>a.work', '>a.workX'))
  })

  it('tries the whole lines last', () => {
    expect(mergeEdit('a b\nc', 'a *b*\nc  ', 'a x\nc').at(-1)).toBe('a x\nc  ')
  })
})

describe('front matter', () => {
  it.each(['---\na: 1\n---\n# T\n', '﻿# T\n', '﻿---\r\na: 1\r\n---\r\n\r\n# T', '---\na: 1\n---', '# T\n\n---\n', ''])('is put back as it was: %j', (text) => {
    const { frontMatter, body } = splitFrontMatter(text)
    expect(joinFrontMatter(frontMatter, body)).toBe(text)
    expect(body.startsWith('---\n')).toBe(false)
    expect(body).not.toContain('﻿')
  })
})

describe("the repository's own markdown files", () => {
  const files = Object.entries(import.meta.glob<string>('/**/*.md', { eager: true, query: '?raw', import: 'default' }))

  it('are there', () => expect(files.length).toBeGreaterThan(50))

  it.each(files)('%s', (_, file) => {
    for (const text of [file, file.replaceAll('\n', '\r\n')]) {
      const { body } = splitFrontMatter(text)
      const { doc, read, source, state } = open(body)
      expect(source.save(read())).toBe(body)

      // One word typed at the end of a paragraph, a list item, a cell…, a few per file.
      const ends: number[] = []
      doc.descendants((node, pos) => void (node.isTextblock && node.content.size && ends.push(pos + 1 + node.content.size)))
      for (const at of ends.filter((_end, i) => i % Math.ceil(ends.length / 6) === 0)) {
        const edited = state.tr.insertText(' EDITED', at).doc
        const saved = source.save(edited)
        // That word is all that differs.
        expect(saved.length - body.length).toBe(' EDITED'.length)
        expect(saved.replace(' EDITED', '')).toBe(body)
        expect(source.save(EditorState.create({ doc: edited }).tr.delete(at, at + ' EDITED'.length).doc)).toBe(body)
      }
    }
  })
})

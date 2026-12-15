import { describe, expect, it, vi } from 'vitest'
import { getSchema } from '@tiptap/react'
import { Node } from '@tiptap/pm/model'
import { StarterKit } from '@tiptap/starter-kit'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { MarkdownManager } from '@tiptap/markdown'
import { linkAt, linkFrom, linkDecorations, webLinks } from './note-links'
import { MarkdownImage, MarkdownParagraph } from './markdown-image'

// The links feature's client takes window.api as it loads.
vi.hoisted(() => {
  const anything: unknown = new Proxy(() => undefined, { get: () => anything })
  vi.stubGlobal('window', { api: anything, addEventListener: () => undefined })
})

const extensions = [StarterKit.configure({ paragraph: false }), MarkdownParagraph, Table, TableRow, TableHeader, TableCell, MarkdownImage]
const schema = getSchema(extensions)
const markdown = new MarkdownManager({ extensions, markedOptions: { gfm: true } })
const parse = (text: string) => Node.fromJSON(schema, markdown.parse(text))
const links = (text: string) => webLinks(parse(text)).map((l) => [l.words, l.href])

describe('webLinks', () => {
  it.each([
    ['a bare address', 'See https://a.example.com/x here', [['https://a.example.com/x', 'https://a.example.com/x']]],
    ['a labelled one', 'See [the site](https://a.example.com/) here', [['the site', 'https://a.example.com/']]],
    ['bold words inside: one link', '[the **whole** site](https://a.example.com/)', [['the whole site', 'https://a.example.com/']]],
    ['two side by side', '[a](https://a.example.com/)[b](https://b.example.com/)', [['a', 'https://a.example.com/'], ['b', 'https://b.example.com/']]],
    ['in a heading', '# [a](https://a.example.com/)', [['a', 'https://a.example.com/']]],
    ['in a list', '- one\n- [a](https://a.example.com/)', [['a', 'https://a.example.com/']]],
    ['in a table', '| h |\n| --- |\n| [a](https://a.example.com/) |', [['a', 'https://a.example.com/']]]
  ])('finds %s', (_, text, expected) => expect(links(text)).toEqual(expected))

  it.each(['[a](other.md)', '[a](#section)', '[a](mailto:qa@example.com)', '[a](file:///etc/hosts)', '[a](renshi://settings/general)', '[a](//a.example.com/)', '`https://a.example.com/`'])(
    'leaves %s alone',
    (text) => expect(links(text)).toEqual([])
  )
})

describe('linkAt', () => {
  const doc = parse('go [site](https://a.example.com/) on')
  const at = (pos: number) => linkAt({ doc }, pos)?.words ?? null

  it('holds both edges and nothing beyond', () => {
    expect([3, 4, 6, 8, 9].map(at)).toEqual([null, 'site', 'site', 'site', null])
  })

  it('between two links, the one that starts there', () => {
    const two = parse('[a](https://a.example.com/)[b](https://b.example.com/)')
    expect(linkAt({ doc: two }, 2)?.words).toBe('b')
  })
})

describe('linkFrom', () => {
  it('is the link that starts there, never the one that ends there', () => {
    const doc = parse('[Spec](https://a.example.com/)[notes](notes.md) [run](https://b.example.com/)')
    expect(linkFrom({ doc }, 1)?.words).toBe('Spec')
    expect(linkFrom({ doc }, 5)).toBeNull()
    expect(linkFrom({ doc }, 11)?.href).toBe('https://b.example.com/')
  })
})

describe('linkDecorations', () => {
  it('draws one icon a link and changes nothing in the document', () => {
    const text = '[the **whole** site](https://a.example.com/) and [plan](plan.md)'
    const doc = parse(text)
    const before = JSON.stringify(doc.toJSON())
    const all = linkDecorations(doc, 'agent').find()
    expect(all.filter((d) => d.from === d.to)).toHaveLength(1)
    expect(JSON.stringify(doc.toJSON())).toBe(before)
    expect(markdown.serialize(doc.toJSON()).trim()).toBe(text)
  })
})

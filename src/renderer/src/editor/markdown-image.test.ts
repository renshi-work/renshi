import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/react'
import { Node } from '@tiptap/pm/model'
import { StarterKit } from '@tiptap/starter-kit'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { MarkdownManager } from '@tiptap/markdown'
import { MarkdownImage, MarkdownParagraph } from './markdown-image'

// NoteEditor's markdown-mode schema, as far as images are concerned.
const extensions = [StarterKit.configure({ paragraph: false }), MarkdownParagraph, Table, TableRow, TableHeader, TableCell, MarkdownImage]
const schema = getSchema(extensions)
const markdown = new MarkdownManager({ extensions, markedOptions: { gfm: true } })

/** The document the editor would hold, checked the way ProseMirror checks a transaction's (node content). */
function parse(text: string) {
  const doc = Node.fromJSON(schema, markdown.parse(text))
  const check = (node: Node) => {
    if (!node.type.validContent(node.content)) throw new Error(`Invalid content for ${node.type.name}: ${node.content.toString()}`)
    node.content.forEach(check)
  }
  check(doc)
  return doc
}

describe('markdown images', () => {
  it.each([
    ['alone on its line', '![Login page](images/01-login.png)'],
    ['in a sentence', 'See ![x](a.png) here'],
    ['two in a paragraph', '![a](a.png) ![b](b.png)'],
    ['with a title', '![a](a.png "Title")'],
    ['in a list', '- ![a](a.png)\n- text'],
    ['in a table', '| Empty | One course |\n| --- | --- |\n| ![a](a.png) | ![b](b.png) |']
  ])('%s: a valid document that keeps the image', (_, text) => {
    const doc = parse(text)
    const images: string[] = []
    doc.descendants((node) => {
      if (node.type.name === 'image') images.push(node.attrs.src as string)
    })
    expect(images.length).toBeGreaterThan(0)
    expect(markdown.serialize(doc.toJSON()).replace(/\s+/g, ' ')).toContain(`](${images[0]}`)
  })

  it('writes an image alone on its line back as it was', () => {
    expect(markdown.serialize(parse('# Tour\n\n![Login page](images/01-login.png)\n\nText').toJSON()).trim()).toBe('# Tour\n\n![Login page](images/01-login.png)\n\nText')
  })
})

describe('what the editor writes as HTML (a copy, a drag)', () => {
  it('never holds an address the gate refused', () => {
    const gated = [StarterKit.configure({ paragraph: false }), MarkdownParagraph, MarkdownImage.configure({ resolveSrc: (src) => (src.startsWith('https:') ? '' : `app://${src}`) })]
    const image = getSchema(gated).nodes.image
    const written = (src: string) => JSON.stringify(image.spec.toDOM!(image.create({ src })))
    expect(written('a.png')).toContain('"src":"app://a.png"')
    expect(written('https://example.com/a.png')).toContain('"src":null')
  })
})

import { describe, expect, it } from 'vitest'
import { getSchema, type JSONContent } from '@tiptap/react'
import { Fragment, Node } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import { StarterKit } from '@tiptap/starter-kit'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { MarkdownManager } from '@tiptap/markdown'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { MarkdownImage, MarkdownParagraph, liftMediaMarks, writtenHtml } from './markdown-image'
import { MarkdownLink } from './markdown-link'
import { mediaFromHtml, mediaToHtml } from './markdown-media'
import { insertColumn, moveColumn, moveRow, setColumnAlign } from './note-table'

// NoteEditor's markdown-mode schema, as far as images are concerned.
const extensions = [StarterKit.configure({ paragraph: false, link: false }), MarkdownLink, MarkdownParagraph, TaskList, TaskItem.configure({ nested: true }), Table, TableRow, TableHeader, TableCell, MarkdownImage]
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

/** What the editor saves. */
const save = (doc: Node) => markdown.serialize(liftMediaMarks(doc.toJSON())).trim()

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
    const gated = [StarterKit.configure({ paragraph: false, link: false }), MarkdownLink, MarkdownParagraph, MarkdownImage.configure({ resolveSrc: (src) => (src.startsWith('https:') ? '' : `app://${src}`) })]
    const image = getSchema(gated).nodes.image
    const written = (src: string) => JSON.stringify(image.spec.toDOM!(image.create({ src })))
    expect(written('a.png')).toContain('"src":"app://a.png"')
    expect(written('https://example.com/a.png')).toContain('"src":null')
  })
})

describe("an app's HTML, saved", () => {
  const image = getSchema([StarterKit.configure({ paragraph: false, link: false }), MarkdownLink, MarkdownParagraph, MarkdownImage.configure({ resolveSrc: (src) => (src.includes('attachments') ? 'data:image/png;base64,AAAA' : src) })]).nodes.image
  const encode = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  /** The node's tag, as the page writes it. */
  const html = (attrs: Record<string, unknown>) => {
    const [, written] = image.spec.toDOM!(image.create(attrs)) as unknown as [string, Record<string, unknown>]
    return `<p>a <img${Object.entries(written).flatMap(([k, v]) => (v == null ? [] : [` ${k}="${encode(String(v))}"`])).join('')}> b</p>`
  }

  it('keeps the address of a picture the app fetched, not its bytes', () => {
    const src = 'https://dev.azure.com/acme/_apis/wit/attachments/1?fileName=a.png&x="1"'
    const shown = html({ src, alt: 'Login > page' })
    expect(shown).toContain('data:image/png')
    expect(writtenHtml(shown)).toBe('<p>a <img src="https://dev.azure.com/acme/_apis/wit/attachments/1?fileName=a.png&amp;x=&quot;1&quot;" alt="Login &gt; page"> b</p>')
  })

  it('leaves a picture shown from its own address as it is', () => {
    const shown = html({ src: 'https://example.com/a.png', alt: 'A' })
    expect(writtenHtml(shown)).toBe(shown)
  })
})

describe('saving keeps media as written', () => {
  it.each([
    ['a video tag', '<video src="v.webm" controls></video>'],
    ['an audio tag in a sentence', 'a <audio src="x.mp3"></audio> b'],
    ['over several lines', '<video controls>\n<source src="v.webm">\n</video>'],
    ['with blank lines in it', '<video>\n\n<source src="v.webm">\n\n</video>'],
    ['between paragraphs', 'One\n\n<video controls>\n<source src="v.webm">\n</video>\n\nTwo'],
    ['with text on the next line', '<video src="a.webm"></video>\nmore'],
    ['with text around it', 'text\n<video src="a.webm"></video>\nmore'],
    ['two on a line', '<video src="a.webm"></video> <video src="b.webm"></video>'],
    ['in a list', '- a\n\n  <video controls>\n  <source src="v.webm">\n  </video>\n- b'],
    ['in a quote', '> <video controls>\n> <source src="v.webm">\n> </video>'],
    ['unclosed', 'x\n\n<video src="a.webm">\n\n# T\n\n<video src="b.webm"></video>\n\nend'],
    ['unclosed in a sentence', 'a <video src="b.webm"> unclosed'],
    ['in capitals', '<VIDEO SRC=a.webm CONTROLS></VIDEO>'],
    ['with what is never applied', '<video src="a.webm" autoplay onplay="x()" style="width:9px" data-x=\'a > b\'></video>'],
    ['a picture', '<picture><source srcset="z.webp"><img src="a.png"></picture>'],
    ['an image with a size', '<img src="a.png" width="200" alt="x">'],
    ['a linked image', '[![a](b.png)](https://u.v)'],
    ['a linked image with titles', '[![b](a.png "t")](u.md "to \\"it\\"")'],
    ['a linked video tag', '[<video src="a.webm"></video>](https://u.v)'],
    ['a name with spaces', '![a](<a b.png>)'],
    ['a name with parentheses', '![a](a(1).png)'],
    ['a quoted title', '![a "q" [x]](a.png "T \\"q\\"")'],
    ['a link to a name with spaces', '[x](<a b.md>)'],
    ['an image in a heading', '# H ![x](a.png)'],
    ['a tag in code', '`<video src=x></video>` z'],
    ['a tag in a code block', '```\n<video src=x></video>\n```']
  ])('%s', (_, text) => {
    expect(save(parse(text))).toBe(text)
  })

  it('in a table, whose cells it aligns', () => {
    const once = save(parse('| a |\n| - |\n| <img src="a.png" width="2"> ![p\\|q](a.png) <video src="v.webm"></video> |'))
    expect(once).toContain('<img src="a.png" width="2"> ![p\\|q](a.png) <video src="v.webm"></video> |')
    expect(save(parse(once))).toBe(once)
  })

  it('an image in a linked sentence: links side by side to the same address, the same at the next save', () => {
    const once = save(parse('[pre ![b](a.png) post](https://u.v) x'))
    expect(once).toContain('[![b](a.png)](https://u.v)')
    expect(once.match(/\]\(https:\/\/u\.v\)/g)).toHaveLength(3)
    expect(save(parse(once))).toBe(once)
  })

  it('writes the address of a reference image, whose definition the editor drops', () => {
    expect(save(parse('![a][1]\n\n[1]: p.png'))).toBe('![a](p.png)')
  })

  it.each(['link', 'bold'])('a %s put over text and an image leaves nothing behind', (name) => {
    const doc = parse('pre ![b](a.png) post')
    const mark = schema.marks[name].create(name === 'link' ? { href: 'https://u.v' } : null)
    const paragraph = doc.firstChild!
    const marked = doc.copy(doc.content.replaceChild(0, paragraph.copy(Fragment.fromArray(paragraph.children.map((n) => n.mark(mark.addToSet(n.marks)))))))
    const text = save(marked)
    expect(text).toContain(name === 'link' ? '[![b](a.png)](https://u.v)' : ' ![b](a.png) ')
    expect(save(parse(text))).toBe(text)
    const shown: string[] = []
    parse(text).descendants((n) => void (n.isText && shown.push(n.text!)))
    expect(shown.join('')).toBe('pre  post')
  })
})

describe('media moved where markdown cannot hold its line breaks', () => {
  const sources = [
    '<video controls>\n<source src="v.webm">\n</video>',
    '<video src="v.webm"\n  title="a\n\nb">\n\n<track src="c.vtt">\n- no player\n</video>',
    '<picture>\n<source srcset="z.webp">\n<img src="a.png">\n</picture>',
    '![a\nb](a.png "x\ny")'
  ]
  const text = { type: 'text', text: 'words' }
  const paragraph = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content })
  const heading = (...content: JSONContent[]): JSONContent => ({ type: 'heading', attrs: { level: 2 }, content })
  const list = (...content: JSONContent[]): JSONContent => ({ type: 'bulletList', content: [{ type: 'listItem', content }] })
  const task = (...content: JSONContent[]): JSONContent => ({ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content }] })
  const row = (type: string, content: JSONContent): JSONContent => ({ type: 'tableRow', content: [{ type, content: [content] }] })
  const places: [string, (media: JSONContent) => JSONContent][] = [
    ['a heading', (media) => heading(media)],
    ['a heading with words', (media) => heading(text, media)],
    ['after words', (media) => paragraph(text, media)],
    ['before words', (media) => paragraph(media, text)],
    ['beside another', (media) => paragraph(media, media)],
    ['a list', (media) => list(paragraph(media))],
    ['a heading in a list', (media) => list(paragraph(text), heading(media))],
    ['under a list item', (media) => list(paragraph(text), paragraph(media))],
    ['a task', (media) => task(paragraph(media))],
    ['a quote', (media) => ({ type: 'blockquote', content: [paragraph(media)] })],
    ['a list in a quote', (media) => ({ type: 'blockquote', content: [list(paragraph(media))] })],
    ['a table', (media) => ({ type: 'table', content: [row('tableHeader', paragraph(media)), row('tableCell', paragraph(media))] })],
    ['a link', (media) => paragraph({ ...media, marks: [{ type: 'link', attrs: { href: 'https://u.v', title: 'p\n\nq' } }] })]
  ]
  /** The text and the media of a document, in order. */
  const contents = (doc: Node) => {
    const found: string[] = []
    doc.descendants((n) => void (n.isText ? found.push(n.text!.trim()) : n.type.name === 'image' && found.push(`${n.attrs.kind ?? 'image'} ${n.attrs.src ?? n.attrs.sources}`)))
    return found
  }

  it.each(places)('%s', (_, place) => {
    for (const source of sources) {
      const media = parse(source).firstChild!.firstChild!.toJSON() as JSONContent
      const doc = Node.fromJSON(schema, { type: 'doc', content: [place(media), paragraph(text)] })
      const saved = save(doc)
      expect(contents(parse(saved)), saved).toEqual(contents(doc))
      expect(save(parse(saved))).toBe(saved)
    }
  })

  it('a link whose title has a line break, in a heading', () => {
    const mark = { type: 'link', attrs: { href: 'https://u.v', title: 'p\nq' } }
    expect(save(Node.fromJSON(schema, { type: 'doc', content: [heading({ ...text, marks: [mark] })] }))).toBe('## [words](https://u.v "p q")')
  })
})

describe('links and media in a table cell', () => {
  const cells = [
    ['a link', '[a\\|b](https://u.v/?q=a\\|b "x\\|y")'],
    ['an address between brackets', '[a](<a b\\|c.md>)'],
    ['an image', '![a\\|b](a\\|b.png "t\\|u")'],
    ['a video tag', '<video src="a\\|b.webm" title="x\\|y" controls></video>'],
    ['a linked image', '[![a\\|b](a.png)](https://u.v/?a\\|b)'],
    ['two links side by side, one leading nowhere', '[a](b.md)[c](https://u.v)'],
    ['a sound beside words', 'before <audio src="a.mp3" controls></audio> after']
  ]
  /** What each text and media of a document says, with its links. */
  const said = (doc: Node) => {
    const found: unknown[] = []
    doc.descendants((n) => {
      const links = n.marks.filter((m) => m.type.name === 'link').map((m) => [m.attrs.href, m.attrs.title])
      if (n.isText) found.push([n.text, links])
      else if (n.type.name === 'image') found.push([n.attrs.kind, n.attrs.src, n.attrs.alt, n.attrs.title, links])
    })
    return found
  }
  const table = (cell: string) => parse(`| ${cell} | B |\n| --- | --- |\n| ${cell} | b |\n| c | d |`)

  it.each(cells)('%s: saved as written, `|` included', (_, cell) => {
    const saved = save(table(cell))
    expect(saved.split(cell)).toHaveLength(3)
    expect(said(parse(saved))).toEqual(said(table(cell)))
    expect(save(parse(saved))).toBe(saved)
  })

  it.each(cells)('%s: whole after its row, its column and the header move', (_, cell) => {
    const state = EditorState.create({ doc: table(cell), schema })
    for (const op of [moveRow(0, 1, 2), moveRow(0, 0, 1), moveColumn(0, 0, 1), setColumnAlign(0, 0, 'center'), insertColumn({ table: 0, row: 0, col: 0 }, 'left')]) {
      const tr = state.tr
      expect(op(tr)).toBe(true)
      expect(said(parse(save(tr.doc)))).toEqual(said(tr.doc))
    }
  })

  it.each(['![a](<a  b.png>)', '[a](<a  b.md>)', '<video src="a  b.webm" poster=\'p  q.png\'></video>'])('%s: two spaces in a name stay two', (cell) => {
    const saved = save(table(cell))
    expect(saved).toContain('a%20%20b')
    expect(save(parse(saved))).toBe(saved)
  })

  it.each([
    ['![a](  <a.png>)', 'a.png', '<a.png>)'],
    ['![a](  <a  b.png>  "t")', 'a  b.png', '<a%20%20b.png>'],
    ['<img src  =  "a.png">', 'a.png', '"a.png"'],
    ['<video poster  =  "p.png" src = "  a  b.webm "></video>', 'a  b.webm', 'a%20%20b.webm'],
    ['<img alt="src=\'a  b\'" src="a.png">', 'a.png', "src='a b'"]
  ])('%s: only the spaces inside the address are encoded', (cell, address, written) => {
    const saved = save(table(cell))
    expect(saved).toContain(written)
    const sources: string[] = []
    parse(saved).descendants((n) => void (n.type.name === 'image' && sources.push(decodeURIComponent(n.attrs.src as string).trim())))
    expect(sources).toEqual([address, address])
    expect(save(parse(saved))).toBe(saved)
  })

  it.each([
    ['![a](<a%20b/100%  x.png>)', 'a%20b/100%25%20%20x.png'],
    ['<img src="100%  x.png">', '100%25%20%20x.png'],
    ['[a](<100%  x.md>)', '100%25%20%20x.md'],
    ['![a](<a%20b  c.png>)', 'a%20b%20%20c.png']
  ])('%s: a name with a lone % still names its file', (cell, address) => {
    const saved = save(table(cell))
    expect(saved).toContain(address)
    expect(decodeURIComponent(address)).toMatch(/ {2}/)
    expect(save(parse(saved))).toBe(saved)
  })
})

describe('media under a link', () => {
  it.each([
    '![a\\]b](a.png)',
    '![a [b] c](a.png "t")',
    '![a](a.png "x ] y")',
    '<img src="a.png" alt="Step 1] done">',
    '<img src="a.png" alt="a `` b">',
    '<video src="v.webm" controls>a `` b</video>',
    '![b\\\\](a.png)',
    '<img src="a.png" alt="[1">',
    '<video src="v.webm" title="a`b" controls></video>'
  ])('%s: both read back, whatever its description holds', (source) => {
    const media = parse(source).firstChild!.firstChild!
    const linked = media.mark([schema.marks.link.create({ href: 'https://u.v' })])
    const saved = save(schema.node('doc', null, [schema.node('paragraph', null, [linked])]))
    const back = parse(saved).firstChild!.firstChild!
    const shown = ({ attrs }: Node) => [attrs.kind ?? 'image', attrs.src, attrs.alt, attrs.title]
    expect(shown(back), saved).toEqual(shown(media))
    expect(back.marks.map((m) => m.attrs.href)).toEqual(['https://u.v'])
    expect(save(parse(saved))).toBe(saved)
  })

  it.each(['[![build\\_status](a.png)](https://u.v)', '[![a\\\\b](a.png)](https://u.v)', '[![a `b` c](a.png)](https://u.v)', '[<img src="a.png" alt="[1]">](https://u.v)'])('%s: written as it was when it reads back', (text) => {
    expect(save(parse(text))).toBe(text)
  })
})

describe('mediaFromHtml', () => {
  it('reads what shows, entities decoded', () => {
    expect(mediaFromHtml('<img SRC="a.png?x=1&amp;y=2" alt=\'it&#39;s\' width=20>')).toMatchObject({ kind: 'image', src: 'a.png?x=1&y=2', alt: "it's", width: '20' })
    expect(mediaFromHtml('<video poster="p.png" loop>\n<source src="a.webm"><source src="a.mp4">\n</video>')).toMatchObject({ kind: 'video', src: null, sources: ['a.webm', 'a.mp4'], poster: 'p.png', loop: true, muted: false })
    expect(mediaFromHtml('<picture><source srcset="b.webp"><img src="a.png" alt="A"></picture>')).toMatchObject({ kind: 'image', src: 'a.png', alt: 'A' })
  })

  it('takes exactly one media element, and nothing beside it', () => {
    for (const html of ['', 'text', '<p>x</p>', '<img src="a.png"><img src="b.png">', '<img src="a.png"><script>x</script>', 'x <video src="a.webm"></video>', '<iframe src="a"></iframe>']) {
      expect(mediaFromHtml(html)).toBeNull()
    }
  })

  it('a copy is written from the attributes that show, and nothing else', () => {
    const read = mediaFromHtml('<video src="a.webm" autoplay onerror="x()" style="a" data-secret="s" muted title=\'a "b"\'></video>')!
    expect(mediaToHtml(read)).toBe('<video src="a.webm" title="a &quot;b&quot;" controls muted></video>')
    expect(mediaFromHtml(mediaToHtml(read))).toEqual(read)
  })
})

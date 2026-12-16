import { describe, expect, it, vi } from 'vitest'
import { getSchema } from '@tiptap/react'
import { Node } from '@tiptap/pm/model'
import { StarterKit } from '@tiptap/starter-kit'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { MarkdownManager } from '@tiptap/markdown'
import { EditorState } from '@tiptap/pm/state'
import type { AppLinks } from '@/lib/app-links'
import { linkAt, linkFrom, linkDecorations, NoteLinks, setLinkApps, webLinks } from './note-links'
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

describe('links to files', () => {
  it('are links only where they are opened', () => {
    const doc = parse('[a](other.md) [b](../src/b.ts:14) [c](#here) [d](mailto:qa@example.com) [e](file:///etc/hosts) [f](https://a.example.com/)')
    expect(webLinks(doc).map((l) => l.words)).toEqual(['f'])
    expect(webLinks(doc, true).map((l) => [l.words, !!l.file])).toEqual([['a', true], ['b', true], ['f', false]])
  })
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

describe('links an installed app opens', () => {
  const ISSUE = 'https://linear.app/acme/issue/ENG-12'
  const linear: AppLinks = { targets: (href) => (href === ISSUE ? [{ id: 'l1', app: 'Linear', icon: 'logo', open: () => undefined }] : []) }
  const text = `[ENG-12](${ISSUE}) and [inbox](https://linear.app/acme/inbox)`
  const icons = (set: ReturnType<typeof linkDecorations> | null | undefined) =>
    (set?.find() ?? []).filter((d) => d.from === d.to).map((d) => (d.spec as { key: string }).key.replace('note-link-icon:', ''))

  it("have the app's icon, the others their site's", () => {
    expect(icons(linkDecorations(parse(text), 'agent', linear))).toEqual(['logo', 'https://linear.app'])
    expect(icons(linkDecorations(parse(text), 'agent', null))).toEqual(['https://linear.app', 'https://linear.app'])
  })

  it('follow the apps, the document untouched', () => {
    const [plugin] = NoteLinks.config.addProseMirrorPlugins!.call({ options: { author: 'agent' } } as never)
    const view = { state: EditorState.create({ doc: parse(text), plugins: [plugin] }), dispatched: 0, dispatch(tr: EditorState['tr']) {
      expect(tr.docChanged).toBe(false)
      this.state = this.state.apply(tr)
      this.dispatched++
    } }
    const shown = () => icons(plugin.props.decorations!.call(plugin, view.state) as ReturnType<typeof linkDecorations>)
    expect(shown()).toEqual(['https://linear.app', 'https://linear.app'])
    setLinkApps(view as never, linear)
    expect(shown()).toEqual(['logo', 'https://linear.app'])
    // Kept while the user types, and nothing to do for the same apps.
    view.state = view.state.apply(view.state.tr.insertText('x', 1))
    expect(shown()).toEqual(['logo', 'https://linear.app'])
    setLinkApps(view as never, linear)
    expect(view.dispatched).toBe(1)
    // An update of the same app with a new logo.
    setLinkApps(view as never, { targets: (href) => linear.targets(href).map((app) => ({ ...app, icon: 'new logo' })) })
    expect(shown()).toEqual(['new logo', 'https://linear.app'])
    setLinkApps(view as never, null)
    expect(shown()).toEqual(['https://linear.app', 'https://linear.app'])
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

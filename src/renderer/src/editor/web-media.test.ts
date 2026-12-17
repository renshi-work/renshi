import '@/test-window-api'
import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/react'
import { MarkdownManager } from '@tiptap/markdown'
import { history, undo, undoDepth } from '@tiptap/pm/history'
import { Node } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import { liftMediaMarks } from './markdown-image'
import { markdownSource } from './markdown-source'
import { noteBlocks } from './note-schema'
import { broughtMedia, nameWithoutExtension, showSavedTr, webMedia } from './web-media'

const extensions = noteBlocks('markdown')
const schema = getSchema(extensions)
const manager = new MarkdownManager({ extensions, markedOptions: { gfm: true } })
const serialize = manager.serialize.bind(manager)
manager.serialize = (content) => serialize(liftMediaMarks(content))
const parse = (text: string) => Node.fromJSON(schema, manager.parse(text))
/** A document's gate: nothing of the web. */
const gate = (src: string) => (/^https?:/i.test(src) ? '' : `app://${src}`)
const found = (text: string) => webMedia(parse(text), gate).map((m) => `${m.kind} ${m.href}`)

const A = 'https://x.io/a.png'

describe('webMedia', () => {
  it.each([
    ['a picture', `![a](${A})`, [`image ${A}`]],
    ['one whose address says nothing of its type', '![a](https://x.io/photo?id=3)', ['image https://x.io/photo?id=3']],
    ['players, by tag and by address', `<video controls><source src="https://x.io/v.webm"></video>\n\n![s](https://x.io/s.mp3)`, ['video https://x.io/v.webm', 'audio https://x.io/s.mp3']],
    ['a link that is the address of one', `See <${A}?w=2> and https://x.io/v.mp4`, [`image ${A}?w=2`, 'video https://x.io/v.mp4']],
    ['one in a link', `[![a](${A})](https://x.io)`, [`image ${A}`]]
  ])('%s', (_, text, media) => expect(found(text)).toEqual(media))

  it.each([
    ['a local one', '![a](a.png)'],
    ['a format that would not show', '![badge](https://x.io/b.svg) https://x.io/b.svg https://x.io/v.mov'],
    ['a link in words', `[the photo](${A})`],
    ['a page', 'https://x.io/page https://x.io'],
    ['an address in code', `\`${A}\``]
  ])('not %s', (_, text) => expect(found(text)).toEqual([]))

  it('within a stretch alone', () => {
    const doc = parse(`![a](${A})\n\n![b](https://x.io/b.png)`)
    expect(webMedia(doc, gate, { from: 3, to: 6 }).map((m) => m.href)).toEqual(['https://x.io/b.png'])
  })
})

describe('broughtMedia', () => {
  it('counts what is new, each address once', () => {
    const before = webMedia(parse(`![a](${A})`), gate)
    const now = webMedia(parse(`![a](${A})\n\n![b](https://x.io/b.png) ![b](https://x.io/b.png)\n\nx`), gate)
    expect(broughtMedia(before, now).map((m) => m.href)).toEqual(['https://x.io/b.png'])
    // The same picture pasted once more.
    expect(broughtMedia(before, webMedia(parse(`![a](${A}) ![a](${A})`), gate)).map((m) => m.href)).toEqual([A])
    expect(broughtMedia(now, before)).toEqual([])
  })
})

describe('showSavedTr', () => {
  const COPY = 'media/a.png'
  const saved = (text: string, copies: Record<string, string> = { [A]: COPY }) => {
    const doc = parse(text)
    const source = markdownSource(manager, text, doc)
    const state = EditorState.create({ doc, plugins: [history()] })
    const tr = showSavedTr(state, new Map(Object.entries(copies)), gate)
    if (!tr) return null
    tr.doc.check()
    const next = state.apply(tr)
    expect(undoDepth(next)).toBe(1)
    undo(next, (back) => expect(source.save(back.doc)).toBe(text))
    const written = source.save(next.doc)
    expect(webMedia(parse(written), gate).filter((m) => m.href in copies)).toEqual([])
    return written
  }

  it.each([
    ['a picture with its description and title', `![The *a*](${A} "T")`, `![The *a*](${COPY} "T")`],
    ['its size', `<img src="${A}" alt="x" width="200">`, `<img src="${COPY}" alt="x" width="200">`],
    ['the link around it', `[![a](${A})](${A})`, `[![a](${COPY})](${A})`],
    ['a reference, with its address now', `![a][1]\n\n[1]: ${A}`, `![a](${COPY})\n\n[1]: ${A}`],
    ['a link that was its address', `See ${A} here`, `See ![a](${COPY}) here`],
    ['the same in an item and a cell', `- <${A}>\n\n| A |\n| --- |\n| ![a](${A}) |`, `- ![a](${COPY})\n\n| A |\n| --- |\n| ![a](${COPY}) |`],
    ['every place it stands, and nothing else', `# T\n\n* star   one ![a](${A})\n\n![b](https://x.io/b.png)\n\n[words](${A})\n\n![a](${A})\n`, `# T\n\n* star   one ![a](${COPY})\n\n![b](https://x.io/b.png)\n\n[words](${A})\n\n![a](${COPY})\n`]
  ])('%s', (_, text, written) => expect(saved(text)).toBe(written))

  it('a player keeps its loop and its other files', () => {
    const written = saved('<video controls loop><source src="https://x.io/v.webm"><source src="v.mp4"></video>\n\n<video src="https://x.io/v.webm" muted></video>', { 'https://x.io/v.webm': 'media/v.webm' })!
    expect(written).toContain('<source src="v.mp4">')
    expect(written).toContain('loop')
    expect(written).toContain('<video src="media/v.webm" controls muted></video>')
  })

  it('nothing when the address is gone', () => expect(saved('One')).toBeNull())
})

it('nameWithoutExtension', () => {
  expect(nameWithoutExtension('https://x.io/a/my%20photo.final.jpg?w=2#x')).toBe('my photo.final')
  expect(nameWithoutExtension('100%.png')).toBe('100%')
  expect(nameWithoutExtension('https://x.io/photo')).toBe('photo')
})

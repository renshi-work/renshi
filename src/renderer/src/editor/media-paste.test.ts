import '@/test-window-api'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSchema, type Editor } from '@tiptap/react'
import { MarkdownManager } from '@tiptap/markdown'
import { history, redo, undo, undoDepth } from '@tiptap/pm/history'
import { Node } from '@tiptap/pm/model'
import { EditorState, TextSelection, type Plugin } from '@tiptap/pm/state'
import { addingKey } from './media-insert'
import { addingDecorations, addingMedia, addMediaAtCaret, lostPictures, MediaPaste, pastingGate, saveWebMedia, settleMedia, withoutLost, type GivenMedia, type NoteMedia } from './media-paste'
import { ADDING_SRC } from './media-view'
import { noteBlocks } from './note-schema'

const extensions = noteBlocks('markdown')
const schema = getSchema(extensions)
const manager = new MarkdownManager({ extensions, markedOptions: { gfm: true } })
const parse = (text: string) => Node.fromJSON(schema, manager.parse(text))
const gate = (src: string) => (/^https?:/i.test(src) ? '' : `app://${src}`)

const refused = vi.fn()
const brought = vi.fn()
/** Main's answers, given by the test. */
let answers: { name: string; give: (src: string) => void; refuse: (why: string) => void }[]
let owner: NoteMedia | undefined
let given: GivenMedia[] | null

/** An editor without its page: the plugin as TipTap makes it, and a view that keeps the state. */
function open(text: string) {
  const pasting = new Set<string>()
  const [plugin] = MediaPaste.config.addProseMirrorPlugins!.call({ options: { media: () => owner, resolveSrc: pastingGate(pasting, gate), pasting }, editor: {} } as never) as Plugin[]
  const changes: string[] = []
  const view = {
    state: EditorState.create({ doc: parse(text), plugins: [history(), plugin] }),
    editable: true,
    isDestroyed: false,
    dragging: null as object | null,
    dispatch(tr: EditorState['tr']) {
      if (tr.docChanged && !this.editable) throw new Error('Written while read-only')
      this.state = this.state.apply(tr)
      if (tr.docChanged) changes.push(this.state.doc.textContent)
    },
    nodeDOM: () => null,
    focus: vi.fn(),
    posAtCoords: () => ({ pos: 1 })
  }
  view.state = view.state.apply(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)))
  const props = plugin.props as unknown as Record<'handlePaste' | 'handleDrop', (view: unknown, event: unknown, slice?: unknown, moved?: boolean) => boolean> & {
    handleDOMEvents: Record<string, (view: unknown, e: object) => boolean>
    transformPastedHTML: (html: string) => string
  }
  const clipboard = (html = '') => ({ getData: (type: string) => (type === 'text/html' ? html : '') })
  return {
    view: view as never,
    at: view,
    changes,
    paste: (html?: string) => props.handlePaste(view, { clipboardData: clipboard(html) }),
    /** A paste of markup as ProseMirror makes it: the markup read, the paste handled, then its pictures put in the text. */
    pasteHtml: (html: string) => {
      const read = props.transformPastedHTML(html)
      const handled = props.handlePaste(view, { clipboardData: clipboard(html) })
      for (const [, src] of read.matchAll(/<img\b[^>]*\ssrc="([^"]*)"/g)) {
        const node = view.state.schema.nodes.image.create({ src: src.replace(/&amp;/g, '&') })
        view.dispatch(view.state.tr.insert(view.state.doc.content.size - 1, node))
      }
      return { read, handled }
    },
    /** What the gate shows for each picture. */
    shown: () => {
      const all: string[] = []
      view.state.doc.descendants((n) => void (n.type.name === 'image' && all.push(pastingGate(pasting, gate)(n.attrs.src as string))))
      return all
    },
    pasting,
    drop: (moved = false) => props.handleDrop(view, { dataTransfer: clipboard(), clientX: 0, clientY: 0 }, null, moved),
    key: (type: 'keydown' | 'keyup', e: object) => props.handleDOMEvents[type](view, e),
    images: () => {
      const all: string[] = []
      view.state.doc.descendants((n) => void (n.type.name === 'image' && all.push(n.attrs.src as string)))
      return all
    },
    placeholders: () => addingKey.getState(view.state)!.map((a) => a.label)
  }
}

const file = (name: string): GivenMedia => ({ media: { path: `/${name}` }, name, alt: name })
const settled = () => new Promise((done) => setTimeout(done))

beforeEach(() => {
  vi.clearAllMocks()
  answers = []
  given = [file('a.png')]
  owner = {
    read: () => given && Promise.resolve(given),
    add: (media) =>
      new Promise((resolve, reject) => answers.push({ name: 'path' in media ? media.path : 'url' in media ? media.url : '', give: (src) => resolve({ src }), refuse: (why) => reject(new Error(why)) })),
    onRefused: refused,
    onBrought: brought,
    onSave: vi.fn()
  }
})

describe('files picked (an owner\'s file picker)', () => {
  it('are added at the caret, as pasted', async () => {
    const page = open('One')
    addMediaAtCaret(page.view, owner!, Promise.resolve([file('b.png')]))
    await settled()
    expect(page.placeholders()).toEqual(['Adding b.png…'])
    answers[0].give('media/b.png')
    await settled()
    expect(page.images()).toEqual(['media/b.png'])
    expect(page.at.state.doc.textContent).toBe('One')
  })
})

describe('a file pasted', () => {
  it('holds its place with a placeholder, then is an edit of its own', async () => {
    const page = open('One')
    expect(page.paste()).toBe(true)
    await settled()
    expect(page.placeholders()).toEqual(['Adding a.png…'])
    expect(addingDecorations(page.at.state).find()).toHaveLength(1)
    expect(page.changes).toEqual([])
    answers[0].give('media/a.png')
    await settled()
    expect(page.images()).toEqual(['media/a.png'])
    expect(page.placeholders()).toEqual([])
    expect(page.changes).toHaveLength(1)
    // What is typed right after it is not undone with it.
    page.at.dispatch(page.at.state.tr.insertText('x'))
    expect(undoDepth(page.at.state)).toBe(2)
    undo(page.at.state, (tr) => page.at.dispatch(tr))
    expect(page.images()).toHaveLength(1)
  })

  it('several are added one after the other; those refused are told, the others stay', async () => {
    given = [file('a.png'), file('b.txt'), file('c.mp4')]
    const page = open('One')
    page.paste()
    await settled()
    expect(page.placeholders()).toEqual(['Adding 3 files…'])
    expect(answers.map((a) => a.name)).toEqual(['/a.png'])
    answers[0].give('a.png')
    await settled()
    answers[1].refuse("Error invoking remote method 'projectFiles:addMedia': Error: b.txt is not a picture.")
    await settled()
    answers[2].give('c.mp4')
    await settled()
    expect(page.images()).toEqual(['a.png', 'c.mp4'])
    expect(refused).toHaveBeenCalledExactlyOnceWith(['b.txt is not a picture.'])
  })

  it('is being added from the paste until it is in the text, or refused (`addingMedia`: what a Send waits for)', async () => {
    const page = open('One')
    expect(addingMedia(page.at.state)).toBe(false)
    page.paste()
    expect(addingMedia(page.at.state)).toBe(true)
    await settled()
    answers[0].give('media/a.png')
    await settled()
    expect([addingMedia(page.at.state), page.images()]).toEqual([false, ['media/a.png']])
    page.paste()
    await settled()
    answers[1].refuse('No.')
    await settled()
    expect(addingMedia(page.at.state)).toBe(false)
  })

  it('refused, nothing is left in the document', async () => {
    const page = open('One')
    page.paste()
    await settled()
    answers[0].refuse('No.')
    await settled()
    expect([page.placeholders(), page.changes, refused.mock.calls]).toEqual([[], [], [[['No.']]]])
  })

  it('that turns out to be nothing leaves no trace', async () => {
    given = []
    const page = open('One')
    expect(page.paste()).toBe(true)
    await settled()
    expect([page.placeholders(), page.changes, refused.mock.calls]).toEqual([[], [], []])
  })

  it('waits for a page that became read-only, and goes in where its place is by then', async () => {
    const page = open('One\n\nTwo')
    page.paste()
    await settled()
    page.at.editable = false
    answers[0].give('a.png')
    await settled()
    expect(page.images()).toEqual([])
    expect(page.placeholders()).toEqual(['Adding a.png…'])
    page.at.editable = true
    page.at.dispatch(page.at.state.tr.replaceWith(0, page.at.state.doc.content.size, parse('Zero\n\nOne\n\nTwo').content))
    settleMedia(page.view)
    expect(page.images()).toEqual(['a.png'])
    expect(page.at.state.doc.lastChild!.firstChild!.type.name).toBe('image')
    settleMedia(page.view)
    expect(page.images()).toHaveLength(1)
  })

  it('is dropped without a word once the editor is gone', async () => {
    given = [file('a.png'), file('b.png')]
    const page = open('One')
    page.paste()
    await settled()
    page.at.isDestroyed = true
    page.at.dispatch = () => expect.unreachable()
    answers[0].refuse('No.')
    await settled()
    expect(answers).toHaveLength(1)
    expect(refused).not.toHaveBeenCalled()
  })
})

describe('what is left to ProseMirror', () => {
  it('everything, without an owner', () => {
    owner = undefined
    const page = open('One')
    expect([page.paste(), page.drop()]).toEqual([false, false])
  })

  it('a paste as plain text, for that paste alone', async () => {
    const page = open('One')
    page.key('keydown', { key: 'V', shiftKey: true })
    expect(page.paste()).toBe(false)
    expect(page.paste()).toBe(true)
    page.key('keydown', { key: 'v', shiftKey: true })
    page.key('keyup', { key: 'Shift' })
    expect(page.paste()).toBe(true)
    await settled()
  })

  it('a drag of this text, or of one of its blocks by the handle', async () => {
    const page = open('One')
    expect(page.drop(true)).toBe(false)
    page.at.dragging = {}
    expect(page.drop()).toBe(false)
    page.at.dragging = null
    expect(page.drop()).toBe(true)
    await settled()
    answers[0].give('a.png')
    await settled()
    // Dropped at the start of the line: before it.
    expect(page.at.state.doc.firstChild!.firstChild!.type.name).toBe('image')
  })
})

describe("the pictures of a paste's markup, kept by the owner (`keepsPasted`: documents)", () => {
  const PNG = btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, ...Array.from({ length: 300 }, () => 0)))
  const EMAIL = `<p>Hello<img src="data:image/png;base64,${PNG}"><img src="file:///tmp/clip_image001.png"><img src="https://x.io/a.png"><img src="https://x.io/b.png"><img src="cid:image002.png"><img src="blob:https://outlook.office.com/9"><img src="https://t.io/open.gif" width="1" height="1"></p>`

  beforeEach(() => {
    given = null
    owner!.keepsPasted = true
  })

  it('show "Adding…" while each is copied, then the copy; those that never come are counted', async () => {
    const page = open('One')
    const { read, handled } = page.pasteHtml(EMAIL)
    expect(handled).toBe(false)
    expect(read).not.toMatch(/cid:|blob:|t\.io/)
    expect(page.shown()).toEqual([ADDING_SRC, ADDING_SRC, ADDING_SRC, ADDING_SRC])
    // Meanwhile the document writes each at its own address: what is saved then names no placeholder.
    expect(page.images()).toEqual([`data:image/png;base64,${PNG}`, 'file:///tmp/clip_image001.png', 'https://x.io/a.png', 'https://x.io/b.png'])
    await settled()
    expect(brought).toHaveBeenLastCalledWith({ web: [], lost: 2, adding: 4 })
    expect(answers.map((a) => a.name)).toEqual(['', '/tmp/clip_image001.png', 'https://x.io/a.png', 'https://x.io/b.png'])
    answers[0].give('media/Screenshot.png')
    answers[1].give('media/clip_image001.png')
    answers[2].give('media/a.png')
    answers[3].give('media/b.png')
    await settled()
    expect(page.images()).toEqual(['media/Screenshot.png', 'media/clip_image001.png', 'media/a.png', 'media/b.png'])
    expect(page.pasting.size).toBe(0)
    expect(brought).toHaveBeenLastCalledWith({ web: [], lost: 2, refused: [] })
    // The copies are not steps of undo of their own: undoing the paste takes them out.
    expect(undoDepth(page.at.state)).toBe(1)
  })

  it('one of the web that fails stays a link, offered again; any other is taken out; both say why', async () => {
    const page = open('One')
    page.pasteHtml(EMAIL)
    await settled()
    answers[0].refuse('The pasted file is not a picture, video or sound.')
    answers[1].refuse('clip_image001.png is no longer there.')
    answers[2].refuse('x.io answered 403.')
    answers[3].give('media/b.png')
    await settled()
    expect(page.images()).toEqual(['https://x.io/a.png', 'media/b.png'])
    expect(page.shown()).toEqual(['', 'app://media/b.png'])
    expect(brought).toHaveBeenLastCalledWith({
      web: [expect.objectContaining({ href: 'https://x.io/a.png' })],
      lost: 2,
      refused: ['The pasted file is not a picture, video or sound.', 'clip_image001.png is no longer there.', 'x.io answered 403.']
    })
  })

  it('undone then redone, show their copies again', async () => {
    const page = open('One')
    page.pasteHtml(`<img src="data:image/png;base64,${PNG}"><img src="file:///tmp/a.png">`)
    await settled()
    answers[0].give('media/Screenshot.png')
    answers[1].give('media/a.png')
    await settled()
    expect(page.images()).toEqual(['media/Screenshot.png', 'media/a.png'])
    undo(page.at.state, (tr) => page.at.dispatch(tr))
    expect(page.images()).toEqual([])
    redo(page.at.state, (tr) => page.at.dispatch(tr))
    expect(page.images()).toEqual(['media/Screenshot.png', 'media/a.png'])
  })

  it('an http picture is not downloaded by itself: it stays a link, offered to be saved', async () => {
    const page = open('One')
    page.pasteHtml('<img src="http://x.io/a.png">')
    expect(page.shown()).toEqual([''])
    await settled()
    expect(answers).toEqual([])
    expect(brought).toHaveBeenCalledExactlyOnceWith({ web: [expect.objectContaining({ href: 'http://x.io/a.png' })], lost: 0 })
  })

  it('wait for a page that became read-only', async () => {
    const page = open('One')
    page.pasteHtml('<img src="https://x.io/a.png">')
    await settled()
    page.at.editable = false
    answers[0].give('media/a.png')
    await settled()
    expect(page.shown()).toEqual([ADDING_SRC])
    page.at.editable = true
    settleMedia(page.view)
    expect(page.images()).toEqual(['media/a.png'])
  })

  it('a paste that turns out to be of files forgets them', async () => {
    given = [file('a.png')]
    const page = open('One')
    page.pasteHtml('<img src="https://x.io/a.png">')
    expect(page.pasting.size).toBe(0)
    await settled()
    expect(answers.map((a) => a.name)).toEqual(['/a.png'])
  })

  it('a paste of words only says nothing', async () => {
    const page = open('One')
    page.pasteHtml('<b>words</b>')
    await settled()
    expect(brought).not.toHaveBeenCalled()
  })
})

describe('pictures of the web', () => {
  it('are told of once they are in, with those that can never show', async () => {
    given = null
    const page = open('![a](https://x.io/a.png)')
    expect(page.paste('<p>x <img src="cid:1"><img src="https://x.io/b.png"></p>')).toBe(false)
    page.at.dispatch(page.at.state.tr.insert(0, parse('![b](https://x.io/b.png)').firstChild!))
    await settled()
    expect(brought).toHaveBeenCalledExactlyOnceWith({ web: [expect.objectContaining({ href: 'https://x.io/b.png', kind: 'image' })], lost: 1 })
  })

  it('a paste of words says nothing', async () => {
    given = null
    const page = open('One')
    page.paste('<b>words</b>')
    await settled()
    expect(brought).not.toHaveBeenCalled()
  })

  it('without `keepsPasted` (an app\'s editor), pictures without an address of their own are left out, except ours and spacers in the count', () => {
    const big = `data:image/png;base64,${'A'.repeat(400)}`
    const html = `<p><img src="${big}"><img alt="a > b" src='blob:https://x.io/1'><img src="file:///C:/image001.png"><IMG SRC=cid:2><img src="data:image/gif;base64,R0lGODlh"><img src="https://x.io/a.png"><img src="${big}" data-renshi-media="<img src=a.png>"></p>`
    expect(withoutLost(html)).toBe(`<p><img src="https://x.io/a.png"><img src="${big}" data-renshi-media="<img src=a.png>"></p>`)
    expect(lostPictures(html)).toBe(4)
  })

  it('saved, the copies show in one step; the others stay links and say why', async () => {
    const page = open('![a](https://x.io/a.png)\n\n![b](https://x.io/b.png)\n\n![c](https://x.io/c.png)')
    const saving = saveWebMedia({ view: page.view } as unknown as Editor, ['https://x.io/a.png', 'https://x.io/b.png', 'https://x.io/c.png'], owner!.add, gate)
    await settled()
    answers[2].give('media/c.png')
    answers[1].refuse('x.io answered 404.')
    await settled()
    expect(page.changes).toHaveLength(0)
    answers[0].give('media/a.png')
    expect(await saving).toEqual(['x.io answered 404.'])
    expect(page.images()).toEqual(['media/a.png', 'https://x.io/b.png', 'media/c.png'])
    expect(page.changes).toHaveLength(1)
    expect(undoDepth(page.at.state)).toBe(1)
  })
})

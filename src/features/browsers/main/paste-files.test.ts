import { mkdirSync, mkdtempSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { MAX_PASTED_BYTES, MAX_PASTED_FILES, markScript, markedPage, mimeType, pasteFiles, pasteInPage, pastedFiles, type PasteHost, type PasteOutcome } from './paste-files'

const folder = () => mkdtempSync(join(tmpdir(), 'renshi-paste-'))
const file = (dir: string, name: string, content = 'x') => {
  const path = join(dir, name)
  writeFileSync(path, content)
  return path
}
const text = (t: string): CallToolResult => ({ content: [{ type: 'text', text: t }] })

function host(outcome: PasteOutcome | Error, click: CallToolResult = text('clicked'), mark: CallToolResult = text('marked')) {
  return {
    click: vi.fn(async () => click),
    mark: vi.fn(async (_script: string) => mark),
    paste: vi.fn(async (_token: string, _files: unknown[]) => {
      if (outcome instanceof Error) throw outcome
      return outcome
    }),
    snapshot: vi.fn(async () => text('- textbox "Comment"'))
  } satisfies PasteHost
}

describe('the files a paste takes', () => {
  it('are read with their names and types', () => {
    const dir = folder()
    const shot = file(dir, 'shot.PNG', 'png')
    expect(pastedFiles([shot])).toEqual({ files: [{ name: 'shot.PNG', mimeType: 'image/png', base64: Buffer.from('png').toString('base64') }] })
  })

  it.each([
    ['a.jpg', 'image/jpeg'],
    ['a.pdf', 'application/pdf'],
    ['a.webm', 'video/webm'],
    ['a.csv', 'text/csv'],
    ['a.json', 'application/json'],
    ['a.zip', 'application/zip'],
    ['a.bin', 'application/octet-stream'],
    ['noextension', 'application/octet-stream']
  ])('give %s the type %s', (name, type) => {
    expect(mimeType(name)).toBe(type)
  })

  it('are one at least', () => {
    expect(pastedFiles([])).toEqual({ error: 'Give at least one file to paste.' })
  })

  it(`are ${MAX_PASTED_FILES} at most`, () => {
    const dir = folder()
    const paths = Array.from({ length: MAX_PASTED_FILES + 1 }, (_, i) => file(dir, `${i}.png`))
    expect(pastedFiles(paths)).toEqual({ error: `Paste at most ${MAX_PASTED_FILES} files at once.` })
    expect(pastedFiles(paths.slice(1))).toHaveProperty('files')
  })

  it('are 50 MB at most together', () => {
    const dir = folder()
    const big = file(dir, 'big.mp4')
    truncateSync(big, MAX_PASTED_BYTES)
    expect(pastedFiles([big])).toHaveProperty('files')
    expect(pastedFiles([big, file(dir, 'more.png')])).toEqual({ error: expect.stringContaining('more than 50 MB') })
  })

  it('are files, not folders or missing ones', () => {
    const dir = folder()
    mkdirSync(join(dir, 'sub'))
    expect(pastedFiles([join(dir, 'sub')])).toEqual({ error: `${join(dir, 'sub')} is not a file.` })
    expect(pastedFiles([join(dir, 'gone.png')])).toEqual({ error: expect.stringContaining('cannot be read') })
  })
})

describe('a paste', () => {
  const args = (paths: string[]) => ({ element: 'Comment editor', target: 'e7', paths })

  it('clicks the element, pastes the files, then answers with the page', async () => {
    const shot = file(folder(), 'shot.png')
    const h = host({ target: 'Comment editor', handled: true })
    const result = await pasteFiles(h, args([shot]))
    expect(h.click).toHaveBeenCalledWith({ element: 'Comment editor', target: 'e7' })
    expect(h.paste).toHaveBeenCalledWith(expect.any(String), [{ name: 'shot.png', mimeType: 'image/png', base64: expect.any(String) }])
    expect(result).toEqual({
      content: [
        { type: 'text', text: 'Pasted 1 file into Comment editor.' },
        { type: 'text', text: '- textbox "Comment"' }
      ]
    })
  })

  it('says when the page ignored it, pointing to browser_drop', async () => {
    const dir = folder()
    const result = await pasteFiles(host({ target: 'div', handled: false }), args([file(dir, 'a.png'), file(dir, 'b.png')]))
    expect(result.isError).toBeUndefined()
    expect(result.content?.[0]).toEqual({ type: 'text', text: 'The page did not take the paste on div: try browser_drop on Comment editor.' })
  })

  it('passes a failed click on, without pasting', async () => {
    const failed: CallToolResult = { content: [{ type: 'text', text: 'Ref e7 not found' }], isError: true }
    const h = host({ target: 'x', handled: true }, failed)
    expect(await pasteFiles(h, args([file(folder(), 'a.png')]))).toBe(failed)
    expect(h.paste).not.toHaveBeenCalled()
  })

  it.each([
    ['no-focus', 'Nothing took focus after clicking Comment editor'],
    ['cross-origin', 'The focus is in a frame from another site']
  ] as const)('fails when the focus is %s', async (error, message) => {
    const h = host({ error })
    const result = await pasteFiles(h, args([file(folder(), 'a.png')]))
    expect(result).toEqual({ isError: true, content: [{ type: 'text', text: expect.stringContaining(message) }] })
    expect(h.snapshot).not.toHaveBeenCalled()
  })

  it('marks the page Playwright MCP acts on, then pastes into the page with that mark', async () => {
    const h = host({ target: 'x', handled: true })
    await pasteFiles(h, args([file(folder(), 'a.png')]))
    const token = h.paste.mock.calls[0][0]
    expect(h.mark).toHaveBeenCalledWith(markScript(token))
    expect(h.click.mock.invocationCallOrder[0]).toBeLessThan(h.mark.mock.invocationCallOrder[0])
  })

  it('fails when the page cannot be marked', async () => {
    const h = host({ target: 'x', handled: true }, text('clicked'), { content: [{ type: 'text', text: 'Target closed' }], isError: true })
    const result = await pasteFiles(h, args([file(folder(), 'a.png')]))
    expect(result).toEqual({ isError: true, content: [{ type: 'text', text: 'The paste failed: could not tell which tab Comment editor is in.' }] })
    expect(h.paste).not.toHaveBeenCalled()
  })

  it('fails when the page throws', async () => {
    const result = await pasteFiles(host(new Error('Target closed')), args([file(folder(), 'a.png')]))
    expect(result).toEqual({ isError: true, content: [{ type: 'text', text: 'The paste failed: Target closed' }] })
  })

  it('checks its arguments before clicking', async () => {
    const h = host({ target: 'x', handled: true })
    expect((await pasteFiles(h, { paths: ['/a.png'] })).isError).toBe(true)
    expect((await pasteFiles(h, { target: 'e1', paths: 'a.png' })).isError).toBe(true)
    expect((await pasteFiles(h, { target: 'e1', paths: [] })).content).toEqual([{ type: 'text', text: 'Give at least one file to paste.' }])
    expect(h.click).not.toHaveBeenCalled()
  })
})

describe('the page a paste goes to', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** A page with its own main world, run by markedPage's evaluate as the browser would. */
  function page(name: string, broken = false) {
    const world: Record<symbol, unknown> = {}
    return {
      name,
      world,
      evaluate: async <R, A>(fn: (arg: A) => R, arg: A): Promise<R> => {
        if (broken) throw new Error('Target closed')
        vi.stubGlobal('window', world)
        try {
          return fn(arg)
        } finally {
          vi.unstubAllGlobals()
        }
      }
    }
  }
  /** What browser_evaluate does with markScript in that page. */
  const mark = (p: ReturnType<typeof page>, token: string) => {
    vi.stubGlobal('window', p.world)
    new Function(`return (${markScript(token)})()`)()
    vi.unstubAllGlobals()
  }

  // The strip is [A (no page yet), B, C] and the agent is on C: an index from Playwright MCP's list would pick B.
  it('is the one Playwright MCP marked, whatever the order of the tabs', async () => {
    const b = page('B')
    const c = page('C')
    mark(c, 'tok-1')
    expect((await markedPage([page('broken', true), b, c], 'tok-1'))?.name).toBe('C')
    expect(await markedPage([b, c], 'tok-1')).toBeUndefined()
  })

  it('is none when no page carries this paste\'s mark', async () => {
    const b = page('B')
    mark(b, 'tok-old')
    expect(await markedPage([b], 'tok-2')).toBeUndefined()
  })
})

describe('the paste in the page', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** A frame's document whose focus is its body, and the window it builds the event with. */
  function frame(body: { isContentEditable: boolean }, designMode = 'off') {
    const dispatched: { type: string; init: { clipboardData: { files: unknown[] } } }[] = []
    const win = {
      DataTransfer: class {
        files: unknown[] = []
        items = { add: (f: unknown) => this.files.push(f) }
      },
      File: class {
        constructor(
          public parts: unknown[],
          public name: string
        ) {}
      },
      ClipboardEvent: class {
        constructor(
          public type: string,
          public init: { clipboardData: { files: unknown[] } }
        ) {}
      }
    }
    const el = { tagName: 'BODY', ...body, getAttribute: () => null, dispatchEvent: (e: (typeof dispatched)[number]) => (dispatched.push(e), false) }
    const inner = { activeElement: el, body: el, documentElement: {}, designMode, defaultView: win }
    const iframe = { tagName: 'IFRAME', contentDocument: inner }
    vi.stubGlobal('document', { activeElement: iframe, body: {}, documentElement: {}, designMode: 'off', defaultView: win })
    return dispatched
  }
  const png = [{ name: 'shot.png', mimeType: 'image/png', base64: Buffer.from('png').toString('base64') }]

  it('goes into an editor whose text area is a frame\'s editable body', () => {
    const dispatched = frame({ isContentEditable: true })
    expect(pasteInPage(png)).toEqual({ target: 'body', handled: true })
    expect(dispatched.map((e) => e.type)).toEqual(['paste'])
    expect(dispatched[0].init.clipboardData.files).toHaveLength(1)
  })

  it('goes into a frame in design mode', () => {
    frame({ isContentEditable: false }, 'on')
    expect(pasteInPage(png)).toEqual({ target: 'body', handled: true })
  })

  it('finds no focus on a plain body', () => {
    const dispatched = frame({ isContentEditable: false })
    expect(pasteInPage(png)).toEqual({ error: 'no-focus' })
    expect(dispatched).toEqual([])
  })
})

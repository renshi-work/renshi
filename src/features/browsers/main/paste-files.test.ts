import { mkdirSync, mkdtempSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { MAX_PASTED_BYTES, MAX_PASTED_FILES, currentTabIndex, mimeType, pasteFiles, pasteInPage, pastedFiles, type PasteHost, type PasteOutcome } from './paste-files'

const folder = () => mkdtempSync(join(tmpdir(), 'renshi-paste-'))
const file = (dir: string, name: string, content = 'x') => {
  const path = join(dir, name)
  writeFileSync(path, content)
  return path
}
const text = (t: string): CallToolResult => ({ content: [{ type: 'text', text: t }] })

// Playwright MCP acts on the second tab; the user shows the first.
const TABS = text('### Open tabs\n- 0: [Board](https://jira.example/board)\n- 1: (current) [PROJ-1](https://jira.example/browse/PROJ-1)')

function host(outcome: PasteOutcome | Error, click: CallToolResult = text('clicked'), tabs: CallToolResult = TABS) {
  return {
    click: vi.fn(async () => click),
    tabs: vi.fn(async () => tabs),
    paste: vi.fn(async () => {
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
    expect(h.paste).toHaveBeenCalledWith(1, [{ name: 'shot.png', mimeType: 'image/png', base64: expect.any(String) }])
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

  it('goes to the tab Playwright MCP acts on, whichever the user shows', async () => {
    const h = host({ target: 'x', handled: true }, text('clicked'), text('- 0: (current) [A](https://a.example)\n- 1: [B](https://b.example)'))
    await pasteFiles(h, args([file(folder(), 'a.png')]))
    expect(h.paste).toHaveBeenCalledWith(0, expect.any(Array))
  })

  it('fails when no tab is current', async () => {
    const h = host({ target: 'x', handled: true }, text('clicked'), text('No open tabs. Navigate to a URL to create one.'))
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

describe('the tab a paste goes to', () => {
  it('is the one Playwright MCP marks current', () => {
    expect(currentTabIndex(TABS)).toBe(1)
    expect(currentTabIndex(text('- 0: [A (current)](https://a.example)'))).toBeUndefined()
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

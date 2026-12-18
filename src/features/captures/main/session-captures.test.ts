import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { Capture, PageContext, Recording, RecordingPointer, ScreenshotSave } from '../shared'
import { SessionCaptures, type CaptureChat, type CapturesHost, type CaptureSource } from './session-captures'
import type { TabCaptures } from './tab-captures'
import type { PngCodec } from './write'

const B1 = 'b1' as BrowserId
const C1 = 'c1' as ChatId
const C2 = 'c2' as ChatId
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
const page: PageContext = { url: 'https://shop.test/cart', title: 'Cart', viewport: { width: 800, height: 600, dpr: 2, preset: 'fit' }, scroll: { x: 0, y: 0 } }

/** Pictures 40 × 30, whatever the bytes past the PNG header. */
const images: PngCodec = { decode: () => ({ width: 40, height: 30, thumbnail: () => Buffer.from('jpeg'), png: () => Buffer.from('png') }) }

const shot = (marks: ScreenshotSave['edit']['marks'] = []): ScreenshotSave => ({
  png: PNG,
  scope: 'area',
  rect: { x: 1.4, y: 2, width: 40, height: 30 },
  edit: { source: PNG, of: 'view', crop: { x: 0, y: 0, w: 40, h: 30 }, marks, cssPerPx: 0.5 }
})

let root: string
let list: Capture[]
let sent: Set<string>
let chats: Map<ChatId, CaptureChat>
let browser: { capture: { name: string; kind: 'private' }; driver?: ChatId; tab: Partial<TabCaptures> & { recording?: boolean } } | undefined
let host: CapturesHost

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'renshi-captures-'))
  list = []
  sent = new Set()
  chats = new Map([
    [C1, { slot: 1, running: false, hasBrowser: true }],
    [C2, { slot: 2, running: false, hasBrowser: true }]
  ])
  browser = { capture: { name: 'Private', kind: 'private' }, tab: {} }
  const source = (): CaptureSource | undefined =>
    browser && {
      capture: browser.capture,
      clip: { id: B1, name: browser.capture.name },
      driver: browser.driver,
      current: () => browser!.tab as TabCaptures,
      openTabs: () => [browser!.tab as TabCaptures]
    }
  host = {
    attachables: {
      list: () => list,
      add: vi.fn((a: Capture) => void list.push(a)),
      changed: vi.fn(),
      require: (id) => {
        const found = list.find((a) => a.id === id)
        if (!found) throw new Error('gone')
        return found
      },
      wasSent: (a) => sent.has(a.id),
      replace: (current, next) => void (list = list.map((a) => (a === current ? next : a))),
      folder: (kind, id) => {
        const dir = join(root, kind, id)
        mkdirSync(dir, { recursive: true })
        return dir
      }
    },
    browser: () => source(),
    chat: (id) => chats.get(id),
    chatOnScreen: () => C1,
    images,
    frame: vi.fn(),
    pointer: vi.fn(),
    giveBrowser: vi.fn(),
    clipAdded: vi.fn(),
    clipFailed: vi.fn(),
    focusWindow: vi.fn(),
    track: vi.fn()
  }
})

afterEach(() => {
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})

describe('SessionCaptures', () => {
  it('keeps a screenshot with its page and browser, attached to the chat it goes to', async () => {
    browser!.tab.captureView = async () => ({ png: Buffer.from(PNG), page })
    const captures = new SessionCaptures(host)
    const frame = await captures.startScreenshot(B1)
    expect(frame.image.startsWith('data:image/png;base64,')).toBe(true)
    const s = captures.saveScreenshot(B1, C2, shot([{ id: 'n1', kind: 'number', color: 'red', x: 3, y: 4 }]))
    expect(s).toMatchObject({ kind: 'screenshot', page, browser: { name: 'Private' }, capturedIn: C2, rect: { x: 1, y: 2 }, size: { width: 40, height: 30 } })
    expect(s.marks.numbers).toBe(1)
    expect(host.attachables.add).toHaveBeenCalledWith(s, C2)
    expect(readdirSync(s.dir).sort()).toEqual([s.edit!.source, 'screenshot.json', s.image, s.thumbnail!].sort())
    // The frozen page is used once.
    expect(() => captures.saveScreenshot(B1, C2, shot())).toThrow('Take the screenshot again.')
  })

  it('keeps a capture for a new chat (no chat yet) without naming one', async () => {
    browser!.tab.captureView = async () => ({ png: Buffer.from(PNG), page })
    const captures = new SessionCaptures(host)
    await captures.startScreenshot(B1)
    const s = captures.saveScreenshot(B1, null, shot())
    expect(s.capturedIn).toBeUndefined()
    expect(host.attachables.add).toHaveBeenCalledWith(s, null)
  })

  it('refuses a chat of another session', async () => {
    browser!.tab.captureView = async () => ({ png: Buffer.from(PNG), page })
    const captures = new SessionCaptures(host)
    await captures.startScreenshot(B1)
    expect(() => captures.saveScreenshot(B1, 'elsewhere' as ChatId, shot())).toThrow('That chat is in another session.')
  })

  it('saves an unsent screenshot over itself under new file names, removing the old ones', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000_000)
    browser!.tab.captureView = async () => ({ png: Buffer.from(PNG), page })
    const captures = new SessionCaptures(host)
    await captures.startScreenshot(B1)
    const first = captures.saveScreenshot(B1, C1, shot())
    vi.setSystemTime(2_000_000)
    const updated = captures.updateScreenshot(C1, first.id, shot([{ id: 'b', kind: 'box', color: 'blue', x: 1, y: 1, w: 5, h: 5 }]))
    expect(updated.id).toBe(first.id)
    expect(updated.image).not.toBe(first.image)
    expect(list).toEqual([updated])
    expect(readdirSync(first.dir).sort()).toEqual([updated.edit!.source, 'screenshot.json', updated.image, updated.thumbnail!].sort())
    expect(updated.marks.boxes).toBe(1)
  })

  it('keeps a sent screenshot as it was and saves the edit as a new one, carrying its source picture', async () => {
    browser!.tab.captureView = async () => ({ png: Buffer.from(PNG), page })
    const captures = new SessionCaptures(host)
    await captures.startScreenshot(B1)
    const first = captures.saveScreenshot(B1, C1, shot())
    sent.add(first.id)
    const before = readdirSync(first.dir).sort()
    const { edit, ...rest } = shot()
    const copy = captures.updateScreenshot(C2, first.id, { ...rest, edit: { ...edit, source: undefined as unknown as Uint8Array } })
    expect(copy.id).not.toBe(first.id)
    expect(copy).toMatchObject({ page, browser: { name: 'Private' }, capturedIn: C2 })
    expect(copy.edit?.source).toMatch(/^source-.+\.png$/)
    expect(readdirSync(first.dir).sort()).toEqual(before)
    expect(list.map((a) => a.id)).toEqual([first.id, copy.id])
  })

  it('turns a pasted image into a screenshot without a page', () => {
    const captures = new SessionCaptures(host)
    const s = captures.importScreenshot(C1, PNG, 'cart.png')
    expect(s).toMatchObject({ scope: 'image', name: 'cart.png', rect: { width: 40, height: 30 }, capturedIn: C1 })
    expect(s.page).toBeUndefined()
    expect(() => captures.importScreenshot(C1, new Uint8Array([1, 2, 3]))).toThrow('That screenshot could not be read.')
  })

  it("saves the browser's last pick as a comment, once", async () => {
    browser!.tab.pickElement = async () => ({ page, element: { tag: 'button', selector: '#pay', locator: "getByRole('button')", text: 'Pay' } as never, screenshot: Buffer.from('jpeg') })
    const captures = new SessionCaptures(host)
    const pick = await captures.pickElement(B1)
    expect(pick?.screenshot).toBe(`data:image/jpeg;base64,${Buffer.from('jpeg').toString('base64')}`)
    expect(() => captures.saveAnnotation(B1, C1, '   ')).toThrow('Write what should change.')
    const comment = captures.saveAnnotation(B1, C1, ' Too small ')
    expect(comment).toMatchObject({ feedback: 'Too small', screenshot: 'screenshot.jpg', capturedIn: C1, browser: { name: 'Private' } })
    expect(() => captures.saveAnnotation(B1, C1, 'again')).toThrow('Pick an element first.')
  })

  it('refuses to comment or record while the driving agent works, but takes screenshots', async () => {
    browser!.driver = C2
    chats.set(C2, { slot: 2, running: true, hasBrowser: true })
    browser!.tab.captureView = async () => ({ png: Buffer.from(PNG), page })
    const captures = new SessionCaptures(host)
    await expect(captures.pickElement(B1)).rejects.toThrow("Stop chat 2's agent before commenting on the page in Private.")
    await expect(captures.startRecording(B1, C1)).rejects.toThrow("Stop chat 2's agent before recording in Private.")
    await expect(captures.startScreenshot(B1)).resolves.toBeTruthy()
  })

  it('gives a recording to the chat it was started for, another one picked at stop, or none for a new chat', async () => {
    const recording = (): Recording => ({ kind: 'recording', id: crypto.randomUUID(), dir: root, createdAt: 0 } as Recording)
    let onFrame: ((jpeg: Buffer) => void) | undefined
    let onPointer: ((at: RecordingPointer) => void) | undefined
    browser!.tab.startRecording = async (_folder, frame, pointer) => {
      onFrame = frame
      onPointer = pointer
      browser!.tab.recording = true
    }
    browser!.tab.stopRecording = async () => {
      browser!.tab.recording = false
      return recording()
    }
    const captures = new SessionCaptures(host)
    await captures.startRecording(B1, C2)
    expect(captures.recordingFor(B1)).toBe(C2)
    onFrame!(Buffer.from('frame'))
    expect(host.frame).toHaveBeenCalledWith(B1, Buffer.from('frame'))
    onPointer!({ x: 0.5, y: 0.25, size: 0.02 })
    expect(host.pointer).toHaveBeenCalledWith(B1, { x: 0.5, y: 0.25, size: 0.02 })
    expect((await captures.stopRecording(B1, null))?.capturedIn).toBe(C2)
    expect(captures.recordingFor(B1)).toBeUndefined()

    await captures.startRecording(B1, C2)
    expect((await captures.stopRecording(B1, null, C1))?.capturedIn).toBe(C1)

    await captures.startRecording(B1, C2)
    const forNew = await captures.stopRecording(B1, null, null)
    expect(forNew?.capturedIn).toBeUndefined()
    expect(host.attachables.add).toHaveBeenLastCalledWith(forNew, null)

    // The chat it was started for closed meanwhile: the chat on screen takes it.
    await captures.startRecording(B1, C2)
    chats.delete(C2)
    expect((await captures.stopRecording(B1, null))?.capturedIn).toBe(C1)
  })

  it('says a closed browser is closed, and forgets what it froze', async () => {
    browser!.tab.captureView = async () => ({ png: Buffer.from(PNG), page })
    const captures = new SessionCaptures(host)
    await captures.startScreenshot(B1)
    captures.browserClosed(B1)
    expect(() => captures.saveScreenshot(B1, C1, shot())).toThrow('Take the screenshot again.')
    browser = undefined
    await expect(captures.startScreenshot(B1)).rejects.toThrow('That browser is closed.')
  })
})


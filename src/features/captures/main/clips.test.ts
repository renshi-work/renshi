import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { Track } from '../../../shared/core/telemetry-events'
import type { Capture, Clip, ClipBrowser } from '../shared'
import type { PictureBytes } from './clip-read'
import { SessionCaptures, type CaptureChat, type CapturesHost, type CaptureSource } from './session-captures'
import type { TabCaptures } from './tab-captures'
import type { PngCodec } from './write'

const B1 = 'b1' as BrowserId
const B2 = 'b2' as BrowserId
const C1 = 'c1' as ChatId
const C2 = 'c2' as ChatId

/** A PNG header for a `width` × `height` picture. */
function png(width: number, height: number): Buffer {
  const b = Buffer.alloc(33)
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(b)
  b.writeUInt32BE(width, 16)
  b.writeUInt32BE(height, 20)
  return b
}

/** A picture the page loaded. */
const ok = (bytes: Buffer, type = 'image/png'): PictureBytes => ({ bytes, type })

/** SVG pictures "decode" as 8 × 8 and convert to a PNG; nothing else decodes. */
const images: PngCodec = {
  decode: (bytes) => (bytes.toString().startsWith('<svg') ? { width: 8, height: 8, thumbnail: () => Buffer.from('jpeg'), png: () => png(8, 8) } : null)
}

interface FakeBrowser {
  clip: ClipBrowser
  driver?: ChatId
  tab: Partial<TabCaptures>
}

let root: string
let list: Capture[]
let chats: Map<ChatId, CaptureChat>
let browsers: Map<BrowserId, FakeBrowser>
/** What the page loaded, by address. */
let pages: Record<string, PictureBytes>
let host: CapturesHost
let track: ReturnType<typeof vi.fn>
let giveBrowser: ReturnType<typeof vi.fn<(id: BrowserId, chatId: ChatId) => void>>

function tab(selection: unknown = null): Partial<TabCaptures> {
  return {
    clipPage: () => ({ title: 'Berth 2: dredging', url: 'https://wiki.test/berth-2' }),
    hasKeyboard: () => true,
    readSelection: vi.fn(async () => selection as never),
    pictures: () => ({
      loaded: async (url) => pages[url] ?? null,
      blob: async () => null
    })
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'renshi-clips-'))
  list = []
  pages = { 'https://wiki.test/plan.png': ok(png(1040, 400)), 'https://wiki.test/icon.svg': ok(Buffer.from('<svg/>'), 'image/svg+xml') }
  chats = new Map([
    [C1, { slot: 1, running: false, hasBrowser: true }],
    [C2, { slot: 2, running: false, hasBrowser: true }]
  ])
  browsers = new Map([[B1, { clip: { id: B1, name: 'Wiki', identity: 'work', identityName: 'Work' }, tab: tab() }]])
  const source = (id: BrowserId): CaptureSource | undefined => {
    const b = browsers.get(id)
    return (
      b && {
        capture: { name: b.clip.name, kind: 'identity' },
        clip: b.clip,
        driver: b.driver,
        current: () => b.tab as TabCaptures,
        openTabs: () => [b.tab as TabCaptures]
      }
    )
  }
  track = vi.fn()
  giveBrowser = vi.fn((id: BrowserId, chatId: ChatId) => {
    browsers.get(id)!.driver = chatId
  })
  host = {
    attachables: {
      list: () => list,
      add: vi.fn((a: Capture) => void list.push(a)),
      changed: vi.fn(),
      require: () => {
        throw new Error('gone')
      },
      wasSent: () => false,
      replace: vi.fn(),
      folder: (kind, id) => {
        const dir = join(root, kind, id)
        mkdirSync(dir, { recursive: true })
        return dir
      }
    },
    browser: source,
    chat: (id) => chats.get(id),
    chatOnScreen: () => C2,
    images,
    frame: vi.fn(),
    pointer: vi.fn(),
    giveBrowser,
    clipAdded: vi.fn(),
    clipFailed: vi.fn(),
    focusWindow: vi.fn(),
    track: track as unknown as Track
  }
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('making a clip', () => {
  it('keeps an image with its page and browser, attached to the chat on screen', async () => {
    const captures = new SessionCaptures(host)
    const clip = await captures.addClip(B1, { clip: 'image', srcURL: 'https://wiki.test/plan.png', alt: '  Plan of the\n quay ' })
    expect(clip).toMatchObject({
      kind: 'clip',
      clip: 'image',
      capturedIn: C2,
      alt: 'Plan of the quay',
      pictures: [{ file: 'picture-1.png', width: 1040, height: 400 }],
      browser: { id: B1, name: 'Wiki', identity: 'work', identityName: 'Work' },
      page: { title: 'Berth 2: dredging', url: 'https://wiki.test/berth-2' }
    })
    expect(clip!.text).toBeUndefined()
    expect(host.attachables.add).toHaveBeenCalledWith(clip, C2)
    expect(readdirSync(clip!.dir).sort()).toEqual(['clip.json', 'picture-1.png'])
    expect(JSON.parse(readFileSync(join(clip!.dir, 'clip.json'), 'utf8')).id).toBe(clip!.id)
    expect(host.clipAdded).toHaveBeenCalledWith({ browserId: B1, chatId: C2, clipId: clip!.id, unread: 0 })
    // The page had the keyboard: the window takes it, for the caret in the message box.
    expect(host.focusWindow).toHaveBeenCalled()
    expect(track).toHaveBeenCalledWith('capture_added', { kind: 'clip', clip: 'image', pictures: 1, cut: false, target: 'on_screen' })
  })

  it('goes to the chat on screen when it was asked for, cuts a long address, and leaves the keyboard where the user went', async () => {
    let onScreen = C2
    host.chatOnScreen = () => onScreen
    const long = `https://wiki.test/${'a'.repeat(3000)}`
    browsers.get(B1)!.tab = {
      ...tab(),
      clipPage: () => ({ title: 'Berth 2', url: long }),
      hasKeyboard: () => false,
      readSelection: vi.fn(async () => {
        // The user switches chats while the page is read.
        onScreen = C1
        return { text: 'Fenders', images: [], cut: false }
      })
    }
    const captures = new SessionCaptures(host)
    const clip = await captures.addClip(B1, { clip: 'selection' })
    expect(clip!.capturedIn).toBe(C2)
    expect(clip!.page.url).toBe(`${long.slice(0, 2000)}…`)
    expect(host.focusWindow).not.toHaveBeenCalled()
  })

  it('makes no clip when the image cannot be read, and says so', async () => {
    const captures = new SessionCaptures(host)
    await expect(captures.addClip(B1, { clip: 'image', srcURL: 'https://wiki.test/expired.png' })).resolves.toBeNull()
    expect(host.clipFailed).toHaveBeenCalledWith({ browserId: B1, reason: 'picture' })
    expect(host.clipAdded).not.toHaveBeenCalled()
    expect(host.attachables.add).not.toHaveBeenCalled()
    expect(readdirSync(join(root, 'clip'))).toEqual([])
    expect(track).not.toHaveBeenCalled()
  })

  it('keeps a selection with its pictures in order, converting other types to PNG and counting the unread ones', async () => {
    browsers.get(B1)!.tab = tab({
      text: 'The dredger works from the east end.',
      images: ['https://wiki.test/plan.png', 'https://wiki.test/gone.png', 'https://wiki.test/icon.svg'],
      cut: true
    })
    const captures = new SessionCaptures(host)
    const clip = await captures.addClip(B1, { clip: 'selection' })
    expect(clip).toMatchObject({
      clip: 'selection',
      text: { value: 'The dredger works from the east end.', cut: true },
      pictures: [
        { file: 'picture-1.png', width: 1040, height: 400 },
        { file: 'picture-2.png', width: 8, height: 8 }
      ],
      unread: 1
    })
    expect(readFileSync(join(clip!.dir, 'picture-2.png')).equals(png(8, 8))).toBe(true)
    expect(host.clipAdded).toHaveBeenCalledWith({ browserId: B1, chatId: C2, clipId: clip!.id, unread: 1 })
    expect(track).toHaveBeenCalledWith('capture_added', { kind: 'clip', clip: 'selection', pictures: 2, cut: true, target: 'on_screen' })
  })

  it('does nothing without a selection or once the browser closed; a selection of unreadable pictures only fails', async () => {
    const captures = new SessionCaptures(host)
    await expect(captures.addClip(B1, { clip: 'selection' })).resolves.toBeNull()
    expect(host.clipFailed).not.toHaveBeenCalled()
    await expect(captures.addClip(B2, { clip: 'selection' })).resolves.toBeNull()

    browsers.get(B1)!.tab = tab({ text: '', images: ['https://wiki.test/gone.png'] })
    await expect(captures.addClip(B1, { clip: 'selection' })).resolves.toBeNull()
    expect(host.clipFailed).toHaveBeenCalledWith({ browserId: B1, reason: 'picture' })
    expect(existsSync(join(root, 'clip')) ? readdirSync(join(root, 'clip')) : []).toEqual([])
    expect(host.attachables.add).not.toHaveBeenCalled()
  })
})

describe('giving the browser on send', () => {
  const clip = (browser: BrowserId, id = `clip-${browser}`): Clip => ({
    kind: 'clip',
    id,
    dir: root,
    createdAt: 0,
    clip: 'selection',
    text: { value: 'words' },
    pictures: [],
    browser: { id: browser, name: 'Wiki' },
    page: { title: 'Berth 2', url: 'https://wiki.test/' }
  })
  const sent = () => track.mock.calls.filter(([event]) => event === 'clip_sent').map(([, props]) => props.browser)

  it('gives a browser nobody drives to the chat, before its notes are collected', () => {
    const captures = new SessionCaptures(host)
    const kept = clip(B1)
    const message: { kind: string }[] = [kept]
    captures.beforeSend(C1, message)
    expect(giveBrowser).toHaveBeenCalledWith(B1, C1)
    expect(sent()).toEqual(['given'])
    // The message carries a copy marked given; the kept clip, attachable again, is not.
    expect(message[0]).toEqual({ ...kept, given: true })
    expect(kept.given).toBeUndefined()
  })

  it('gives each browser once, in order, and leaves the other attachables alone', () => {
    browsers.set(B2, { clip: { id: B2, name: 'Shop' }, tab: tab() })
    const captures = new SessionCaptures(host)
    const other = { kind: 'upload', id: 'up' }
    const message: { kind: string; given?: true }[] = [clip(B2), other, clip(B1), clip(B2, 'again')]
    captures.beforeSend(C1, message)
    expect(message.map((a) => a.given)).toEqual([true, undefined, true, true])
    expect(giveBrowser.mock.calls).toEqual([
      [B2, C1],
      [B1, C1]
    ])
    expect(sent()).toEqual(['given', 'given', 'given'])
  })

  it('leaves a browser driven by this chat or another, closed, or for a chat without browser tools', () => {
    const captures = new SessionCaptures(host)
    browsers.get(B1)!.driver = C1
    captures.beforeSend(C1, [clip(B1)])
    browsers.get(B1)!.driver = C2
    captures.beforeSend(C1, [clip(B1)])
    captures.beforeSend(C1, [clip(B2)])
    browsers.get(B1)!.driver = undefined
    chats.set(C1, { slot: 1, running: false, hasBrowser: false })
    const message = [clip(B1)]
    captures.beforeSend(C1, message)
    expect(message[0].given).toBeUndefined()
    expect(giveBrowser).not.toHaveBeenCalled()
    expect(sent()).toEqual(['already', 'other_chat', 'closed', 'no_tools'])
  })

  it('never fails the send when giving is refused', () => {
    giveBrowser.mockImplementation(() => {
      throw new Error("Chat 2's agent is using Wiki. Stop it first.")
    })
    const captures = new SessionCaptures(host)
    expect(() => captures.beforeSend(C1, [clip(B1)])).not.toThrow()
    expect(sent()).toEqual(['other_chat'])
  })
})

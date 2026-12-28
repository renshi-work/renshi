import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@renshi/design/components/tooltip'
import type { FrameAttached, FrameChat } from '../../shared/frame'

// The runtime loads in Node: a stand-in window.api (the window's build of the kit reads it at load), sonner's toast recorded.
const noop = new Proxy({}, { get: () => () => {} })
vi.stubGlobal('window', { api: new Proxy({}, { get: () => noop }) })
const toast = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (original) => ({ ...(await original<object>()), toast }))

const { AppRuntime } = await import('./app-runtime')
const { attachChoice, offersNewSession, startTooltip } = await import('./AttachToChat')

const chat = (id: string, more: Partial<FrameChat> = {}): FrameChat => ({ id, name: `Chat ${id}`, session: `s-${id}`, project: 'shop', status: 'idle', onScreen: false, ...more })

describe("Attach to chat's press", () => {
  it('starts a session with no chat in progress, goes to the chat on screen when it is the only one, else lists them', () => {
    expect(attachChoice([])).toEqual({ kind: 'new' })
    expect(attachChoice([chat('a', { onScreen: true })])).toEqual({ kind: 'onScreen', chat: chat('a', { onScreen: true }) })
    expect(attachChoice([chat('a')])).toEqual({ kind: 'list' })
    expect(attachChoice([chat('a', { onScreen: true }), chat('b')])).toEqual({ kind: 'list' })
  })

  it('on the new session page: alone, the press goes straight to it; with other chats, it is the only "New session" listed', () => {
    const page = chat('d', { onScreen: true, draft: true, name: 'New session' })
    expect(attachChoice([page])).toEqual({ kind: 'onScreen', chat: page })
    expect(attachChoice([page, chat('b')])).toEqual({ kind: 'list' })
    expect(offersNewSession([page, chat('b')])).toBe(false)
  })

  it('offers "New session" first everywhere else: a session on screen, or a draft not on screen', () => {
    expect(offersNewSession([])).toBe(true)
    expect(offersNewSession([chat('a', { onScreen: true }), chat('b')])).toBe(true)
    expect(offersNewSession([chat('d', { draft: true }), chat('b')])).toBe(true)
  })

  it('says what a press starting a session does, by the item’s kind', () => {
    expect(startTooltip('Email')).toBe('Start a session with this email')
    expect(startTooltip(undefined)).toBe('Start a session with this item')
  })
})

describe('AttachToChatButton of @renshi/app (SDK 1.3)', () => {
  const draw = (chats: FrameChat[], props: object = {}) => {
    const link = { useChats: () => chats }
    const module = new AppRuntime(new Proxy(link as Record<string, unknown>, { get: (t, name: string) => t[name] ?? (() => {}) }) as never).module()
    return renderToStaticMarkup(createElement(TooltipProvider, null, createElement(module.AttachToChatButton, { item: { title: 't', text: 'x', kind: 'Email' }, ...props })))
  }

  it('is a plain button while its press has one place to go, a menu with a chevron otherwise', () => {
    expect(draw([])).toContain('Attach to chat')
    expect(draw([])).not.toContain('aria-haspopup')
    expect(draw([chat('a', { onScreen: true })])).not.toContain('aria-haspopup')
    const menu = draw([chat('a', { onScreen: true }), chat('b')])
    expect(menu).toContain('aria-haspopup="menu"')
    expect(menu).toContain('lucide-chevron-down')
  })

  it('iconOnly: the paperclip alone, named for screen readers', () => {
    const icon = draw([], { iconOnly: true })
    expect(icon).toContain('aria-label="Attach to chat"')
    expect(icon).not.toContain('>Attach to chat<')
    expect(draw([chat('a'), chat('b')], { iconOnly: true, variant: 'outline' })).toContain('lucide-chevron-down')
  })
})

describe('attachToChat of @renshi/app', () => {
  const runtimeWith = (answer: FrameAttached | null) => {
    const link = { attach: vi.fn(async () => answer), openSession: vi.fn() }
    const module = new AppRuntime(new Proxy(link as Record<string, unknown>, { get: (t, name: string) => t[name] ?? (() => {}) }) as never).module()
    return { link, module }
  }
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

  it('into a chat not on screen: "Attached" names it, its Open shows that chat', async () => {
    const { link, module } = runtimeWith({ session: 's2', chat: 's2-c2', name: 'Checkout › Repro', shown: false })
    module.attachToChat({ title: 'Meridian', text: 'body', kind: 'Email', source: 'ignored' } as never, 's2-c2')
    await flush()
    expect(link.attach).toHaveBeenCalledWith({ title: 'Meridian', text: 'body', kind: 'Email' }, 's2-c2')
    expect(toast).toHaveBeenCalledWith('Attached', expect.objectContaining({ description: 'Checkout › Repro' }))
    toast.mock.calls[0][1].action.onClick()
    expect(link.openSession).toHaveBeenCalledWith('s2', 's2-c2')
  })

  it('into the chat on screen, or a new session: no toast', async () => {
    toast.mockClear()
    const shown = runtimeWith({ session: 's1', chat: 's1-c1', name: 'Fix login', shown: true })
    shown.module.attachToChat({ title: 't', text: 'x' })
    const started = runtimeWith(null)
    started.module.attachToChat({ title: 't', text: 'x' }, 'new')
    await flush()
    expect(started.link.attach).toHaveBeenCalledWith({ title: 't', text: 'x' }, 'new')
    expect(toast).not.toHaveBeenCalled()
  })
})

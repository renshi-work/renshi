import { surfaceProblems, type ApiFile } from '@renshi/app-sdk'
import v1 from '@renshi/app-sdk/api/v1.json'
import { describe, expect, it, vi } from 'vitest'
import type { FrameStart } from '../../shared/frame'
import type { FramePort } from '../port'

// The modules load in Node: no DOM, a stand-in window.api (the window's build of the kit reads it at load).
const noop = new Proxy({}, { get: () => () => {} })
vi.stubGlobal('window', { api: new Proxy({}, { get: () => noop }) })

const kit = await import('../kit/app-kit')
const { AppRuntime } = await import('./app-runtime')
const { frameLink } = await import('./frame-link')
const { LEGACY_API_NAMES } = await import('./legacy-api')
const released = v1 as ApiFile

/** A PageLink whose every member does nothing; its `legacy` host is the one given. */
function stubLink(legacy: Record<string, unknown> = {}) {
  return new Proxy({ appKey: 'installation:probe', legacy: (refused: (message: string) => void) => ({ ...legacy, refused }) } as Record<string, unknown>, {
    get: (target, name: string) => target[name] ?? (() => {})
  }) as never
}

const start: FrameStart = {
  appKey: 'installation:probe',
  build: 'b1',
  uses: [],
  history: { initialEntries: ['/'], initialIndex: 0 },
  state: { sessions: [], projects: [], views: [], chats: [], chatOnScreen: false, settings: {}, theme: 'light', hidden: false },
  embedded: false,
  geometry: { page: [0, 0, 0, 0], size: [800, 600], clip: null },
  pointer: true,
  viewState: {},
  queries: [],
  files: 'tok',
  homeDir: '/Users/me'
}
const port = { on: () => () => {}, ask: () => Promise.resolve(), tell: () => {} } as unknown as FramePort

describe('the modules Renshi gives apps (SDK 1)', () => {
  it('@renshi/ui has exactly the released names', () => {
    expect(surfaceProblems('@renshi/ui', Object.keys(kit), released)).toEqual([])
  })

  it('@renshi/app has exactly the released names, in Renshi’s window and in the app’s frame', () => {
    expect(surfaceProblems('@renshi/app', Object.keys(new AppRuntime(stubLink()).module()), released)).toEqual([])
    expect(surfaceProblems('@renshi/app', Object.keys(new AppRuntime(frameLink(port, start)).module()), released)).toEqual([])
  })

  it('marks what draggable() makes, for the item highlight', () => {
    const props = new AppRuntime(stubLink()).module().draggable({ id: '1', title: 'One' } as never)
    expect(props['data-renshi-item']).toBe('')
    expect(props.draggable).toBe(true)
  })

  it("keeps @renshi/app's api readable, saying once that it is deprecated", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const module = new AppRuntime(stubLink()).module()
    expect(typeof module.api).toBe('object')
    expect(module.api).toBe(module.api)
    void new AppRuntime(stubLink()).module().api
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toMatch(/`api` is deprecated/)
    warn.mockRestore()
  })

  it("@renshi/app's api is legacyApi: every SDK 1 name, Renshi's own powers refused into the page's report", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const runtime = new AppRuntime(stubLink())
    const error = vi.spyOn(runtime, 'error')
    const api = runtime.module().api as Record<string, (...args: unknown[]) => Promise<unknown>>
    expect(Object.keys(api).sort()).toEqual([...LEGACY_API_NAMES, 'downloads'].sort())
    await expect(api.applySettings({ type: 'preference', key: 'executables', value: {} })).rejects.toThrow(/api\.applySettings is not available to apps/)
    await expect(api.setAgentSecret('claude', 'x', 'y')).rejects.toThrow(/not available to apps/)
    expect(error).toHaveBeenCalledWith('api.applySettings is not available to apps. Use @renshi/app.')
    warn.mockRestore()
  })
})

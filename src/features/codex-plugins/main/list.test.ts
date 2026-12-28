import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CodexAppServer } from '../../agents/main'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir(), getVersion: () => '0.0.0' } }))
const { configureCodexPlugins, installedCodexPlugins, LIST_TIMEOUT_MS, LIST_TTL_MS } = await import('./list')

const ANSWER = {
  marketplaces: [{ name: 'acme', plugins: [{ id: 'kit@acme', name: 'kit', installed: true, enabled: true, source: { type: 'local', path: '/kit' }, interface: { displayName: 'Kit' } }] }]
}

/** A Codex host whose app-server answers `plugin/installed` as `answer` does; it counts the servers started and closed. */
function fakeCodex(answer: (method: string) => Promise<unknown>) {
  const seen = { opened: 0, closed: 0, envs: [] as Array<Record<string, string>>, now: 1_000, fingerprint: 'a' }
  configureCodexPlugins({
    now: () => seen.now,
    fingerprint: () => seen.fingerprint,
    async open(env, signal) {
      seen.opened++
      seen.envs.push(env)
      const server: CodexAppServer = {
        request: <T>(method: string) =>
          Promise.race([
            answer(method) as Promise<T>,
            new Promise<T>((_, reject) => signal.addEventListener('abort', () => reject(new Error('Stopped')), { once: true }))
          ]),
        notification: () => Promise.reject(new Error('none')),
        close: () => void seen.closed++
      }
      return server
    }
  })
  return seen
}

afterEach(() => {
  configureCodexPlugins(undefined)
  vi.useRealTimers()
})

describe("reading Codex's plugins", () => {
  it("asks a short app-server with the chat's env, then closes it", async () => {
    const seen = fakeCodex(async () => ANSWER)
    const listed = await installedCodexPlugins({ CODEX_HOME: '/h1', PATH: '/bin' })
    expect(listed).toEqual({ status: 'ready', plugins: [expect.objectContaining({ plugin: expect.objectContaining({ id: 'kit@acme', displayName: 'Kit' }) })] })
    expect(seen.envs).toEqual([{ CODEX_HOME: '/h1', PATH: '/bin' }])
    expect(seen.closed).toBe(1)
  })

  it('keeps one list per CODEX_HOME for a minute, and reads it again after a Codex workspace switch', async () => {
    const seen = fakeCodex(async () => ANSWER)
    await installedCodexPlugins({ CODEX_HOME: '/h1' })
    await installedCodexPlugins({ CODEX_HOME: '/h1' })
    expect(seen.opened).toBe(1)
    await installedCodexPlugins({ CODEX_HOME: '/h2' })
    expect(seen.opened).toBe(2)
    seen.fingerprint = 'b'
    await installedCodexPlugins({ CODEX_HOME: '/h1' })
    expect(seen.opened).toBe(3)
    seen.now += LIST_TTL_MS
    await installedCodexPlugins({ CODEX_HOME: '/h1' })
    expect(seen.opened).toBe(4)
  })

  it('is unreadable on an older Codex, a failure, an answer it does not know, or none in time', async () => {
    fakeCodex(() => Promise.reject(Object.assign(new Error('Method not found'), { rpcCode: -32601 })))
    expect(await installedCodexPlugins({ CODEX_HOME: '/old' })).toEqual({ status: 'unreadable' })
    fakeCodex(async () => ({ something: 'else' }))
    expect(await installedCodexPlugins({ CODEX_HOME: '/new' })).toEqual({ status: 'unreadable' })
    vi.useFakeTimers()
    const seen = fakeCodex(() => new Promise(() => {}))
    const slow = installedCodexPlugins({ CODEX_HOME: '/slow' })
    await vi.advanceTimersByTimeAsync(LIST_TIMEOUT_MS)
    expect(await slow).toEqual({ status: 'unreadable' })
    expect(seen.closed).toBe(1)
  })

  it('is unreadable before the app wires it to Codex', async () => {
    expect(await installedCodexPlugins({})).toEqual({ status: 'unreadable' })
  })
})

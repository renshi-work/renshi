import { describe, expect, it, vi } from 'vitest'
import type { UpdateState } from '../shared'
import { CHECK_EVERY_MS, FIRST_CHECK_MS, createUpdater, updateAvailability, type UpdateSourceEvents, type UpdaterHost } from './updater'
import { updatesHandlers } from './handlers'

/** An updater on a fake feed: `feed` is what electron-updater would say, `timers` the checks it scheduled. */
function setup(patch: Partial<UpdaterHost> = {}) {
  let feed!: UpdateSourceEvents
  const source = {
    start: vi.fn((on: UpdateSourceEvents) => void (feed = on)),
    check: vi.fn(async () => feed.checking()),
    quitAndInstall: vi.fn()
  }
  const changes: UpdateState[] = []
  const timers: { kind: 'once' | 'every'; ms: number; fn: () => void }[] = []
  const host: UpdaterHost = {
    version: '1.2.0',
    availability: 'yes',
    source: () => source,
    changed: (update) => changes.push(update),
    track: vi.fn(),
    mayQuit: async () => true,
    flush: vi.fn(async () => {}),
    setTimeout: (fn, ms) => timers.push({ kind: 'once', ms, fn }),
    setInterval: (fn, ms) => timers.push({ kind: 'every', ms, fn }),
    ...patch
  }
  const updater = createUpdater(host)
  return { updater, host, source, changes, timers, feed: () => feed }
}

describe('updateAvailability', () => {
  const app = { packaged: true, mac: false, linux: false, appImage: false, deb: false }
  it('updates packaged builds, on Linux the AppImage, and the .deb with a password', () => {
    expect(updateAvailability({ ...app, packaged: false })).toBe('dev')
    expect(updateAvailability(app)).toBe('yes')
    expect(updateAvailability({ ...app, linux: true, appImage: true })).toBe('yes')
    expect(updateAvailability({ ...app, linux: true, deb: true })).toBe('password')
    expect(updateAvailability({ ...app, linux: true })).toBe('package')
  })

  it('never updates a macOS build itself while it is not signed', () => {
    expect(updateAvailability({ ...app, mac: true })).toBe('package')
    expect(updateAvailability({ ...app, mac: true, packaged: false })).toBe('dev')
  })
})

describe('createUpdater', () => {
  it('installs nothing while the user keeps the app open for unsaved files', async () => {
    let may = false
    const { updater, source, feed } = setup({ mayQuit: async () => may })
    updater.start()
    feed().downloaded('1.3.0')
    expect(await updater.install()).toBe(false)
    expect(source.quitAndInstall).not.toHaveBeenCalled()
    may = true
    expect(await updater.install()).toBe(true)
    expect(source.quitAndInstall).toHaveBeenCalledTimes(1)
  })

  it('says why a build cannot update, and never touches the feed', async () => {
    const source = vi.fn()
    const { updater, timers } = setup({ availability: 'package', source })
    updater.start()
    expect(updater.state()).toEqual({ current: '1.2.0', status: 'unavailable', unavailable: 'package' })
    await expect(updater.check()).resolves.toEqual(updater.state())
    expect(source).not.toHaveBeenCalled()
    expect(timers).toEqual([])
  })

  it('checks shortly after launch and every few hours, and follows the feed to a ready update', async () => {
    const { updater, changes, timers, feed, source } = setup()
    expect(updater.state()).toEqual({ current: '1.2.0', status: 'idle' })
    updater.start()
    updater.start()
    expect(source.start).toHaveBeenCalledTimes(1)
    expect(timers.map((t) => `${t.kind} ${t.ms}`)).toEqual([`once ${FIRST_CHECK_MS}`, `every ${CHECK_EVERY_MS}`])

    timers[0].fn()
    await vi.waitFor(() => expect(source.check).toHaveBeenCalledTimes(1))
    feed().available('1.3.0')
    feed().downloaded('1.3.0')
    expect(changes.map((c) => c.status)).toEqual(['checking', 'downloading', 'ready'])
    expect(updater.state()).toEqual({ current: '1.2.0', status: 'ready', version: '1.3.0' })
  })

  it('leaves a downloading or ready update alone when asked to check again', async () => {
    const { updater, feed, source } = setup()
    updater.start()
    feed().available('1.3.0')
    await updater.check()
    feed().downloaded('1.3.0')
    await expect(updater.check()).resolves.toMatchObject({ status: 'ready' })
    expect(source.check).not.toHaveBeenCalled()
  })

  it('reports a failed check, but keeps offering an update already downloaded', async () => {
    const { updater, feed, source } = setup()
    updater.start()
    source.check.mockImplementationOnce(async () => {
      feed().error('net::ERR_INTERNET_DISCONNECTED')
      throw new Error('offline')
    })
    await expect(updater.check()).resolves.toMatchObject({ status: 'error', error: 'net::ERR_INTERNET_DISCONNECTED' })

    feed().downloaded('1.3.0')
    feed().checking()
    feed().error('rate limited')
    expect(updater.state()).toEqual({ current: '1.2.0', status: 'ready', version: '1.3.0' })
  })

  it('installs only a ready update, after telling telemetry and sending what is queued', async () => {
    const { updater, host, feed, source } = setup()
    updater.start()
    await updater.install()
    expect(source.quitAndInstall).not.toHaveBeenCalled()

    feed().downloaded('1.3.0')
    const order: string[] = []
    vi.mocked(host.flush).mockImplementation(async () => void order.push('flush'))
    source.quitAndInstall.mockImplementation(() => void order.push('install'))
    await updater.install()
    expect(host.track).toHaveBeenCalledWith('update_installed', { from: '1.2.0', to: '1.3.0' })
    expect(order).toEqual(['flush', 'install'])
  })

  describe('a .deb', () => {
    /** A ready update whose install waits for `password`. */
    function ready() {
      let password!: { resolve: (typed: boolean) => void; reject: (error: Error) => void }
      const installFirst = vi.fn(() => new Promise<boolean>((resolve, reject) => void (password = { resolve, reject })))
      const all = setup({ availability: 'password' })
      Object.assign(all.source, { installFirst })
      all.updater.start()
      all.feed().downloaded('1.3.0')
      return { ...all, installFirst, password: () => password }
    }

    it('installs before quitting, and says the password is asked', async () => {
      const { updater, host, source, installFirst, password } = ready()
      expect(updater.state()).toEqual({ current: '1.2.0', status: 'ready', version: '1.3.0', password: true })
      const done = updater.install()
      await vi.waitFor(() => expect(installFirst).toHaveBeenCalled())
      expect(source.quitAndInstall).not.toHaveBeenCalled()
      expect(host.track).not.toHaveBeenCalled()
      password().resolve(true)
      expect(await done).toBe(true)
      expect(source.quitAndInstall).toHaveBeenCalledTimes(1)
    })

    it('stays open and keeps the update offered after a cancelled or failed install', async () => {
      const { updater, host, source, installFirst, password } = ready()
      const cancelled = updater.install()
      await vi.waitFor(() => expect(installFirst).toHaveBeenCalledTimes(1))
      password().resolve(false)
      expect(await cancelled).toBe(false)

      const failed = updater.install()
      await vi.waitFor(() => expect(installFirst).toHaveBeenCalledTimes(2))
      password().reject(new Error('no lock'))
      await expect(failed).rejects.toThrow('no lock')
      expect(updater.state().status).toBe('ready')
      expect(source.quitAndInstall).not.toHaveBeenCalled()
      expect(host.track).not.toHaveBeenCalled()
    })

    it('asks for one password at a time', async () => {
      const { updater, installFirst, password } = ready()
      const first = updater.install()
      await vi.waitFor(() => expect(installFirst).toHaveBeenCalled())
      expect(await updater.install()).toBe(false)
      expect(installFirst).toHaveBeenCalledTimes(1)
      password().resolve(true)
      expect(await first).toBe(true)
    })
  })

  it('answers the updates contract', async () => {
    const { updater, feed } = setup()
    const handlers = updatesHandlers(updater)
    updater.start()
    feed().downloaded('1.3.0')
    expect(await handlers.get()).toEqual(updater.state())
    expect(await handlers.check()).toMatchObject({ status: 'ready' })
  })
})

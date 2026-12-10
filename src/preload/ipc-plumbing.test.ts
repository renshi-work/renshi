import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineContract, EVENT_CHANNEL, type ContractEvent } from '../shared/ipc-contract'

/**
 * The IPC plumbing end to end, with Electron replaced by a fake that wires ipcMain to ipcRenderer the way Electron does:
 * `contractServer` (main) ↔ `contractClient` (preload), `emitter` → `app:event` → the preload's one listener.
 */
const electron = vi.hoisted(() => {
  type Handler = (event: unknown, ...args: unknown[]) => unknown
  const handlers = new Map<string, Handler>()
  const listeners = new Map<string, Handler[]>()
  const rendererListeners = new Map<string, Handler[]>()
  const mainFrame = { name: 'main frame' }
  const appContents = {
    mainFrame,
    isDestroyed: () => false,
    send: (channel: string, ...args: unknown[]) => {
      for (const listener of rendererListeners.get(channel) ?? []) listener({}, ...args)
    }
  }
  /** Who the next message comes from: the app window's main frame unless a test says otherwise. */
  const from = { sender: appContents as object, senderFrame: mainFrame as object }
  return {
    handlers,
    listeners,
    rendererListeners,
    appContents,
    from,
    reset() {
      handlers.clear()
      listeners.clear()
      rendererListeners.clear()
      from.sender = appContents
      from.senderFrame = mainFrame
    }
  }
})

vi.mock('electron', () => ({
  ipcMain: {
    handle(channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) {
      if (electron.handlers.has(channel)) throw new Error(`Attempted to register a second handler for '${channel}'`)
      electron.handlers.set(channel, handler)
    },
    on(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) {
      electron.listeners.set(channel, [...(electron.listeners.get(channel) ?? []), listener])
    }
  },
  ipcRenderer: {
    async invoke(channel: string, ...args: unknown[]) {
      const handler = electron.handlers.get(channel)
      if (!handler) throw new Error(`No handler registered for '${channel}'`)
      try {
        return await handler({ ...electron.from }, ...args)
      } catch (err) {
        // What the renderer gets from Electron when a handler throws.
        throw new Error(`Error invoking remote method '${channel}': ${String(err)}`, { cause: err })
      }
    },
    send(channel: string, ...args: unknown[]) {
      for (const listener of electron.listeners.get(channel) ?? []) listener({ ...electron.from }, ...args)
    },
    on(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) {
      electron.rendererListeners.set(channel, [...(electron.rendererListeners.get(channel) ?? []), listener])
    }
  }
}))

const { contractServer, emitter } = await import('../main/ipc/contract')
const { contractClient, contractClients, eventBus } = await import('./contract-client')

interface NotesCalls {
  read(sessionId: string): Promise<string>
  fail(sessionId: string): Promise<void>
  touch(sessionId: string): void
}
interface NotesEvents {
  changed: { sessionId: string; text: string }
}
const notesContract = defineContract<NotesCalls, NotesEvents>('notes', {
  calls: { read: 'invoke', fail: 'invoke', touch: 'send' },
  events: { changed: true }
})

/** Main's sender: what SessionManager.emit does with the app window. */
const send = (event: ContractEvent) => electron.appContents.send(EVENT_CHANNEL, event)

function setUp() {
  const touched: string[] = []
  const server = contractServer(() => electron.appContents as never)
  server.implement(notesContract, {
    read: async (sessionId) => `notes of ${sessionId}`,
    fail: () => {
      throw new Error('That session no longer exists.')
    },
    touch: (sessionId) => void touched.push(sessionId)
  })
  const bus = eventBus()
  const client = contractClient(notesContract, bus)
  return { server, bus, client, touched, emit: emitter(notesContract, send) }
}

beforeEach(() => electron.reset())

describe('IPC contracts', () => {
  it('answers an invoke call with its handler, on the channel <contract>:<call>', async () => {
    const { client } = setUp()
    expect([...electron.handlers.keys()]).toEqual(['notes:read', 'notes:fail'])
    await expect(client.read('s1')).resolves.toBe('notes of s1')
  })

  it('hands a send call to its handler, nobody waiting', () => {
    const { client, touched } = setUp()
    expect([...electron.listeners.keys()]).toEqual(['notes:touch'])
    expect(client.touch('s1')).toBeUndefined()
    expect(touched).toEqual(['s1'])
  })

  it("rejects with the handler's own words, without Electron's prefix", async () => {
    const { client } = setUp()
    await expect(client.fail('s1')).rejects.toThrow(/^That session no longer exists\.$/)
  })

  it('refuses a call from another page or frame than the app window', async () => {
    const { client, touched } = setUp()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    electron.from.sender = { other: 'web contents' }
    await expect(client.read('s1')).rejects.toThrow('only answered for the app window')
    client.touch('s1')
    electron.from.sender = electron.appContents
    electron.from.senderFrame = { name: 'an iframe' }
    await expect(client.read('s1')).rejects.toThrow('only answered for the app window')
    expect(touched).toEqual([])
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })

  it('delivers events to on() as their payload, and stops after unsubscribing', () => {
    const { client, emit } = setUp()
    const heard: unknown[] = []
    const off = client.on('changed', (payload) => heard.push(payload))
    emit.changed({ sessionId: 's1', text: 'hello' })
    off()
    emit.changed({ sessionId: 's1', text: 'again' })
    expect(heard).toEqual([{ sessionId: 's1', text: 'hello' }])
  })

  it('sends every event on the one app:event channel, in order, to a single preload listener', () => {
    const { bus, emit } = setUp()
    const raw: ContractEvent[] = []
    bus.subscribe((event) => raw.push(event))
    emit.changed({ sessionId: 's1', text: 'a' })
    send({ type: 'meta' })
    emit.changed({ sessionId: 's2', text: 'b' })
    expect(raw).toEqual([{ type: 'notes:changed', sessionId: 's1', text: 'a' }, { type: 'meta' }, { type: 'notes:changed', sessionId: 's2', text: 'b' }])
    expect(electron.rendererListeners.get(EVENT_CHANNEL)).toHaveLength(1)
  })

  it('keeps delivering to the other listeners when one throws', () => {
    const { client, emit } = setUp()
    const heard: string[] = []
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    client.on('changed', () => {
      throw new Error('a page failed')
    })
    client.on('changed', (payload) => heard.push(payload.text))
    emit.changed({ sessionId: 's1', text: 'still heard' })
    expect(heard).toEqual(['still heard'])
    expect(error).toHaveBeenCalledOnce()
    error.mockRestore()
  })

  it('builds a client per listed contract, under its key', async () => {
    setUp()
    const clients = contractClients({ notes: notesContract }, eventBus())
    await expect(clients.notes.read('s2')).resolves.toBe('notes of s2')
  })

  it('reports a contract missing, implemented twice, or not listed', () => {
    const server = contractServer(() => electron.appContents as never)
    const other = defineContract<{ ping(): Promise<void> }>('other', { calls: { ping: 'invoke' } })
    const sendOnly = defineContract<{ poke(): void }>('poke', { calls: { poke: 'send' } })
    server.implement(other, { ping: () => {} })
    server.implement(sendOnly, { poke: () => {} })
    server.implement(sendOnly, { poke: () => {} })
    expect(server.problems({ notes: notesContract, poke: sendOnly })).toEqual([
      'The "notes" contract is not implemented.',
      'The "poke" contract is implemented 2 times.',
      'The "other" contract is implemented but not listed in CONTRACTS.'
    ])
  })
})

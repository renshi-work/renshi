import { describe, expect, it } from 'vitest'
import { awaitParent } from './connect'

/** A window's message listeners, driven by hand. */
function fakeWindow() {
  const listeners = new Set<(event: MessageEvent) => void>()
  return {
    addEventListener: (_type: string, l: (event: MessageEvent) => void) => listeners.add(l),
    removeEventListener: (_type: string, l: (event: MessageEvent) => void) => listeners.delete(l),
    post: (source: unknown, data: unknown, ports: MessagePort[] = []) => {
      for (const l of [...listeners]) l({ source, data, ports } as unknown as MessageEvent)
    },
    get listening() {
      return listeners.size
    }
  }
}

describe('awaitParent', () => {
  it("takes only the parent's connect with a port, then stops listening", async () => {
    const win = fakeWindow()
    const parent = {}
    const sibling = {}
    const { port1, port2 } = new MessageChannel()
    const connected = awaitParent(win as never, parent)
    win.post(sibling, { type: 'renshi:connect' }, [port2])
    win.post(parent, { type: 'renshi:other' }, [port2])
    win.post(parent, { type: 'renshi:connect' })
    win.post(parent, null, [port2])
    expect(win.listening).toBe(1)
    win.post(parent, { type: 'renshi:connect' }, [port1])
    expect(await connected).toBe(port1)
    expect(win.listening).toBe(0)
    port1.close()
    port2.close()
  })
})

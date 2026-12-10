import { ipcRenderer } from 'electron'
import {
  contractChannel,
  contractEventType,
  EVENT_CHANNEL,
  type AnyContract,
  type ClientOf,
  type ContractEvent
} from '../shared/ipc-contract'
import { errorMessage } from '../shared/core/errors'

type Listener = (event: ContractEvent) => void

/** The one `app:event` listener of the preload: every event, in the order main sent them, to every subscriber. */
export interface EventBus {
  /** Every event, in the order main sent them; returns the function that stops listening. */
  subscribe(cb: Listener): () => void
}

export function eventBus(): EventBus {
  const listeners = new Set<Listener>()
  ipcRenderer.on(EVENT_CHANNEL, (_e, event: ContractEvent) => {
    for (const listener of [...listeners]) {
      try {
        listener(event)
      } catch (err) {
        // One listener failing never keeps the event from the others.
        console.error(`An ${EVENT_CHANNEL} listener failed on "${event.type}":`, err)
      }
    }
  })
  return {
    subscribe(cb) {
      listeners.add(cb)
      return () => void listeners.delete(cb)
    }
  }
}

/** `window.api.<feature>`: one function per call of the feature's contract, each on its channel, and `on(event, cb)`. */
export function contractClient<K extends AnyContract>(contract: K, bus: EventBus): ClientOf<K> {
  const client: Record<string, unknown> = {}
  for (const [call, kind] of Object.entries(contract.calls)) {
    const channel = contractChannel(contract, call)
    client[call] =
      kind === 'send'
        ? (...args: unknown[]) => void ipcRenderer.send(channel, ...args)
        : (...args: unknown[]) =>
            ipcRenderer.invoke(channel, ...args).catch((err: unknown) => {
              // Electron prefixes the handler's message with "Error invoking remote method '<channel>': Error: ".
              throw new Error(errorMessage(err))
            })
  }
  const events = new Set(contract.events)
  client.on = (event: string, cb: (payload: object) => void) => {
    if (!events.has(event)) throw new Error(`The "${contract.name}" contract has no "${event}" event.`)
    const type = contractEventType(contract, event)
    return bus.subscribe((e) => {
      if (e.type !== type) return
      const { type: _type, ...payload } = e
      cb(payload)
    })
  }
  return client as ClientOf<K>
}

/** `window.api`'s contract part: a client per contract of `contracts` (CONTRACTS), under the same keys. */
export function contractClients<R extends Readonly<Record<string, AnyContract>>>(contracts: R, bus: EventBus): { [K in keyof R]: ClientOf<R[K]> } {
  const clients: Record<string, unknown> = {}
  for (const [key, contract] of Object.entries(contracts)) clients[key] = contractClient(contract, bus)
  return clients as { [K in keyof R]: ClientOf<R[K]> }
}

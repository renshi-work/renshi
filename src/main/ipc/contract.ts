import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron'
import {
  contractChannel,
  contractEventType,
  type AnyContract,
  type Calls,
  type Contract,
  type ContractEvent,
  type Emitter,
  type Events,
  type Handlers
} from '../../shared/ipc-contract'

/** Puts one event on the `app:event` channel (today: `SessionManager.emit`). */
export type EventSender = (event: ContractEvent) => void

/**
 * A contract's emitter for main code: `emit.<event>(payload)` sends `{ type: '<contract>:<event>', ...payload }` through
 * `send`, the one sender every event goes through, so events keep their order. Handed to a feature by its host.
 */
export function emitter<C extends Calls<C>, E extends Events<E>>(contract: Contract<C, E>, send: EventSender): Emitter<E> {
  const emit: Record<string, (payload: object) => void> = {}
  for (const event of contract.events) {
    const type = contractEventType(contract, event)
    emit[event] = (payload) => send({ ...payload, type })
  }
  return emit as unknown as Emitter<E>
}

export interface ContractServer {
  /** Registers main's handler for every call of a contract (see shared/ipc-contract.ts). Handlers never see the IPC event. */
  implement<C extends Calls<C>, E extends Events<E>>(contract: Contract<C, E>, handlers: Handlers<C>): void
  /** What is wrong with the contracts implemented against `contracts` (CONTRACTS): one missing, twice, or unlisted. */
  problems(contracts: Readonly<Record<string, AnyContract>>): string[]
}

/**
 * Main's side of every contract. `appContents` is the app window's renderer (macOS may close and make it again, so it is
 * asked each time): a call is answered only when it comes from its main frame, any other sender is refused.
 */
export function contractServer(appContents: () => WebContents | null | undefined): ContractServer {
  const implemented = new Map<string, number>()
  const fromApp = (event: IpcMainEvent | IpcMainInvokeEvent) => {
    const contents = appContents()
    return !!contents && !contents.isDestroyed() && event.sender === contents && event.senderFrame === contents.mainFrame
  }
  return {
    implement(contract, handlers) {
      implemented.set(contract.name, (implemented.get(contract.name) ?? 0) + 1)
      for (const [call, kind] of Object.entries(contract.calls)) {
        const channel = contractChannel(contract, call)
        const handler = (handlers as Record<string, (...args: unknown[]) => unknown>)[call]
        if (kind === 'send') {
          ipcMain.on(channel, (event, ...args: unknown[]) => {
            if (!fromApp(event)) return console.warn(`IPC: refused ${channel} from another page.`)
            try {
              const result = handler(...args)
              if (result instanceof Promise) result.catch((err: unknown) => console.error(`IPC ${channel}:`, err))
            } catch (err) {
              console.error(`IPC ${channel}:`, err)
            }
          })
        } else {
          ipcMain.handle(channel, (event, ...args: unknown[]) => {
            if (!fromApp(event)) throw new Error('This call is only answered for the app window.')
            return handler(...args)
          })
        }
      }
    },
    problems(contracts) {
      const problems: string[] = []
      for (const [key, contract] of Object.entries(contracts)) {
        const count = implemented.get(contract.name) ?? 0
        if (count === 0) problems.push(`The "${key}" contract is not implemented.`)
        else if (count > 1) problems.push(`The "${key}" contract is implemented ${count} times.`)
      }
      const listed = new Set(Object.values(contracts).map((c) => c.name))
      for (const name of implemented.keys()) if (!listed.has(name)) problems.push(`The "${name}" contract is implemented but not listed in CONTRACTS.`)
      return problems
    }
  }
}

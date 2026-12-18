import type { FrameDown, FrameOpName, FrameOps } from '../shared/frame'

type Down<T extends FrameDown['type']> = Extract<FrameDown, { type: T }>
type Push = Exclude<FrameDown, { type: 'reply' }>

/**
 * The frame's side of its port to Renshi (connect.ts hands it over): ops up (`ask` awaits the parent's reply, `tell` does
 * not), the parent's pushes down. Every op is one of `shared/frame.ts`'s, so nothing else crosses.
 */
export class FramePort {
  private next = 1
  private waiting = new Map<number, { resolve: (value: unknown) => void; reject: (err: Error) => void }>()
  private listeners = new Map<string, Set<(message: never) => void>>()

  constructor(private port: MessagePort) {
    port.onmessage = (event: MessageEvent<FrameDown>) => this.receive(event.data)
  }

  /** An op that answers (`ASKING_OPS`): its reply's value, or its refusal as an Error. */
  ask<K extends FrameOpName>(op: K, payload: FrameOps[K]): Promise<unknown> {
    return this.asked(op, payload).reply
  }

  /** `ask`, with the op's id: what the parent's pushes about it (`writeText`) and later ops (`writeCancel`) name. */
  asked<K extends FrameOpName>(op: K, payload: FrameOps[K]): { id: number; reply: Promise<unknown> } {
    const id = this.next++
    const reply = new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject })
      this.port.postMessage({ ...payload, op, id })
    })
    return { id, reply }
  }

  tell<K extends FrameOpName>(op: K, payload: FrameOps[K]) {
    this.port.postMessage({ ...payload, op })
  }

  on<T extends Push['type']>(type: T, listener: (message: Down<T>) => void): () => void {
    const set = this.listeners.get(type) ?? new Set()
    this.listeners.set(type, set)
    set.add(listener as (message: never) => void)
    return () => void set.delete(listener as (message: never) => void)
  }

  close() {
    this.port.close()
    for (const { reject } of this.waiting.values()) reject(new Error('Renshi closed the page.'))
    this.waiting.clear()
  }

  private receive(message: FrameDown) {
    if (message.type === 'reply') {
      const waiting = this.waiting.get(message.id)
      if (!waiting) return
      this.waiting.delete(message.id)
      if (message.ok) waiting.resolve(message.value)
      // A refusal for want of the user's press keeps its `code` (`NEEDS_PRESS`): the kit says it in its own words.
      else waiting.reject(Object.assign(new Error(message.error), message.code && { code: message.code }))
      return
    }
    for (const listener of this.listeners.get(message.type) ?? []) (listener as (message: FrameDown) => void)(message)
  }
}

import { describe, expect, it } from 'vitest'
import { contractChannel, contractEventType, defineContract, type ClientOf, type Emitter, type Handlers } from './ipc-contract'

interface ExampleCalls {
  cancel(sessionId: string, id: string): Promise<void>
  text(sessionId: string, id: string): Promise<string>
  show(id: string): void
}

interface ExampleEvents {
  changed: { sessionId: string }
}

const example = () =>
  defineContract<ExampleCalls, ExampleEvents>('downloads', {
    calls: { cancel: 'invoke', text: 'invoke', show: 'send' },
    events: { changed: true }
  })

describe('defineContract', () => {
  it('lists every call with how it travels, each on the channel <name>:<call>, and every event', () => {
    const contract = example()
    expect(contract.calls).toEqual({ cancel: 'invoke', text: 'invoke', show: 'send' })
    expect(Object.keys(contract.calls).map((call) => contractChannel(contract, call))).toEqual(['downloads:cancel', 'downloads:text', 'downloads:show'])
    expect(contract.events).toEqual(['changed'])
    expect(contractEventType(contract, 'changed')).toBe('downloads:changed')
  })

  it('has no events when it declares none', () => {
    expect(defineContract<Pick<ExampleCalls, 'cancel'>>('downloads', { calls: { cancel: 'invoke' } }).events).toEqual([])
  })

  it('refuses at compile time a contract that forgets, invents or mis-kinds a call or an event', () => {
    // @ts-expect-error `text` and `show` are missing
    defineContract<ExampleCalls>('downloads', { calls: { cancel: 'invoke' } })
    // @ts-expect-error `open` is not a call of ExampleCalls
    defineContract<ExampleCalls>('downloads', { calls: { cancel: 'invoke', text: 'invoke', show: 'send', open: 'invoke' } })
    // @ts-expect-error a call returning a promise is an invoke, never a send
    defineContract<ExampleCalls>('downloads', { calls: { cancel: 'send', text: 'invoke', show: 'send' } })
    // @ts-expect-error a call returning void is a send: nobody waits for it
    defineContract<ExampleCalls>('downloads', { calls: { cancel: 'invoke', text: 'invoke', show: 'invoke' } })
    // @ts-expect-error `changed` is missing
    defineContract<ExampleCalls, ExampleEvents>('downloads', { calls: { cancel: 'invoke', text: 'invoke', show: 'send' }, events: {} })
    // @ts-expect-error a send call returning something
    defineContract<{ ping(): string }>('x', { calls: { ping: 'send' } })
    // @ts-expect-error an event payload never carries its own `type`
    defineContract<object, { changed: { type: string } }>('x', { calls: {}, events: { changed: true } })
    // @ts-expect-error `on` is the client's, never a call
    defineContract<{ on(): Promise<void> }>('x', { calls: { on: 'invoke' } })
  })

  it('types the client, the handlers and the emitter from the contract', () => {
    type Client = ClientOf<ReturnType<typeof example>>
    const client = {} as Client
    const handlers = {} as Handlers<ExampleCalls>
    const emit = {} as Emitter<ExampleEvents>
    const unused = () => {
      const _text: Promise<string> = client.text('s1', 'd1')
      const _off: () => void = client.on('changed', (payload) => payload.sessionId)
      // @ts-expect-error no such event
      client.on('gone', () => {})
      const _handled: string | Promise<string> = handlers.text('s1', 'd1')
      emit.changed({ sessionId: 's1' })
      // @ts-expect-error the payload is the event's own
      emit.changed({ id: 's1' })
    }
    expect(typeof unused).toBe('function')
  })
})

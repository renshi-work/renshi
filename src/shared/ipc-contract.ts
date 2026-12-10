/**
 * What the renderer and main say to each other, declared once per feature (`defineContract`, in its shared/ folder)
 * and listed in `CONTRACTS` (shared/contracts.ts). Both ends derive from it:
 * - calls: the preload exposes `window.api.<name>.<call>` (preload/contract-client.ts), main registers one handler per
 *   call (`contractServer().implement`, main/ipc/contract.ts). Each call is the IPC channel `<name>:<call>`; an
 *   `invoke` call returns a promise of its result, a `send` call returns nothing and nobody waits for it.
 * - events: main emits them through an `Emitter` (`emitter`, main/ipc/contract.ts), the renderer hears them with
 *   `window.api.<name>.on(event, cb)`. They all travel on the one `app:event` channel as
 *   `{ type: '<name>:<event>', ...payload }`, so their order across features is kept (ADR 0003).
 */

/** How a call travels: `invoke` waits for main's answer (a promise), `send` is fire-and-forget (returns void). */
export type CallKind = 'invoke' | 'send'

/** The calls of a contract (an interface `C`): each takes plain values and returns a promise (invoke) or nothing (send). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the arguments are each call's own
export type Calls<C> = { [K in keyof C]: (...args: any[]) => Promise<unknown> | void } & { on?: never }

/** The events of a contract (an interface `E`): each one's payload, an object that never has a `type` of its own. */
export type Events<E> = { [K in keyof E]: object & { type?: never } }

/** The kind a call must be declared with: `invoke` when it returns a promise, `send` when it returns void. */
export type KindOf<F> = F extends (...args: never[]) => infer R ? ([R] extends [Promise<unknown>] ? 'invoke' : [R] extends [void] ? 'send' : never) : never

export interface Contract<C extends Calls<C>, E extends Events<E>> {
  /** The feature's name, the channels' and events' prefix. */
  readonly name: string
  /** Every call and how it travels, so the preload and main can enumerate what types alone do not keep at runtime. */
  readonly calls: { readonly [K in keyof C & string]: CallKind }
  /** Every event's name. */
  readonly events: readonly (keyof E & string)[]
  /** Never set: carries the calls' and events' types to `ClientOf`, `Handlers` and `Emitter`. */
  readonly types?: { calls: C; events: E }
}

/**
 * Declares a feature's calls and events. `calls` names each call exactly once with its kind, and `events` each event
 * (a missing, unknown or wrongly-kinded one is a type error):
 *
 *   export interface DownloadsCalls { cancel(sessionId: string, id: string): Promise<void>; show(id: string): void }
 *   export interface DownloadsEvents { changed: { sessionId: string } }
 *   export const downloadsContract = defineContract<DownloadsCalls, DownloadsEvents>('downloads', {
 *     calls: { cancel: 'invoke', show: 'send' },
 *     events: { changed: true }
 *   })
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- a contract without events
export function defineContract<C extends Calls<C>, E extends Events<E> = {}>(
  name: string,
  spec: {
    readonly calls: { readonly [K in keyof C]-?: KindOf<C[K]> }
    readonly events?: { readonly [K in keyof E]-?: true }
  }
): Contract<C, E> {
  return {
    name,
    calls: { ...spec.calls } as Contract<C, E>['calls'],
    events: Object.keys(spec.events ?? {}) as (keyof E & string)[]
  }
}

/** The IPC channel of one call. */
export const contractChannel = (contract: { readonly name: string }, call: string) => `${contract.name}:${call}`

/** The `type` an event of a contract carries on `app:event`. */
export const contractEventType = (contract: { readonly name: string }, event: string) => `${contract.name}:${event}`

/** The single channel every event travels on, every contract's events (ADR 0003). */
export const EVENT_CHANNEL = 'app:event'

/** Any contract, as the registry and the plumbing handle it at runtime. */
export interface AnyContract {
  readonly name: string
  readonly calls: Readonly<Record<string, CallKind>>
  readonly events: readonly string[]
}

/** The calls / events interface of a contract value. */
export type CallsOf<K> = K extends { readonly types?: { calls: infer C } } ? C : never
export type EventsOf<K> = K extends { readonly types?: { events: infer E } } ? E : never

/** What main provides for a contract: one handler per call, with its arguments, returning its result or a promise of it. */
export type Handlers<C extends Calls<C>> = { [K in keyof C]: (...args: Parameters<C[K]>) => Awaited<ReturnType<C[K]>> | ReturnType<C[K]> }

/** What main code emits a contract's events with: `emit.changed({ sessionId })`. */
export type Emitter<E> = { readonly [K in keyof E]-?: (payload: E[K]) => void }

/** `window.api.<name>`: the contract's calls, plus `on(event, cb)`, which returns the function that stops listening. */
export type Client<C, E> = C & { on<K extends keyof E & string>(event: K, cb: (payload: E[K]) => void): () => void }

/** The client of a contract value (`ClientOf<typeof downloadsContract>`). */
export type ClientOf<K> = Client<CallsOf<K>, EventsOf<K>>

/** An event as it travels on `app:event`: `{ type: '<contract>:<event>', ...payload }`. */
export interface ContractEvent {
  type: string
}

/**
 * The events of a contract named `N` as they travel on `app:event`, a union narrowed by `type`, for code that reads the
 * raw stream (`window.api.events`): `WireEvent<'chats', ChatsEvents>` has `{ type: 'chats:item', sessionId, … }`….
 */
export type WireEvent<N extends string, E> = { [K in keyof E & string]: { type: `${N}:${K}` } & E[K] }[keyof E & string]

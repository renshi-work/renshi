import type { AppItemData, AppItemSet, ScreenContext } from '@renshi/app-sdk'
import { SCREEN_IDS_MAX, SET_IDS_MAX, SET_ROWS_MAX, type FrameOps } from '../shared/frame'

/** A screen context as it goes up (`screen` op): without its `item`, which is made only when Renshi asks. */
export type DeclaredScreen = NonNullable<FrameOps['screen']['context']>

/** What the `screen` op takes at most (`shared/frame.ts`): a longer label or query is cut, never refused. */
const LIMITS = { label: 200, query: 2_000, scope: 200, id: 500 }

const clip = (value: unknown, max: number) => {
  const text = String(value ?? '')
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : undefined)

/** The context without its `item`, cut to the op's limits; null for one that says nothing (no label). */
export function declaredScreen(context: ScreenContext | null): DeclaredScreen | null {
  if (!context || !['item', 'selection', 'search'].includes(context.kind)) return null
  const label = clip(context.label, LIMITS.label).trim()
  if (!label) return null
  const n = count(context.count)
  const ids = Array.isArray(context.ids) ? context.ids.filter((id) => typeof id === 'string' && id && id.length <= LIMITS.id).slice(0, SCREEN_IDS_MAX) : []
  return {
    kind: context.kind,
    label,
    ...(n !== undefined && { count: n }),
    ...(context.query && { query: clip(context.query, LIMITS.query) }),
    ...(context.scope && { scope: clip(context.scope, LIMITS.scope) }),
    ...(ids.length && { ids })
  }
}

/** A set cut to what an item may carry (`AppItemSet`): its first 50 rows, 10,000 ids. The count stays the app's. */
export function clippedSet(set: AppItemSet): AppItemSet {
  const { rows, ids, ...rest } = set
  return {
    ...rest,
    rows: (Array.isArray(rows) ? rows : []).slice(0, SET_ROWS_MAX),
    ...(Array.isArray(ids) && { ids: ids.slice(0, SET_IDS_MAX) })
  }
}

/** Where the caret is in an editor that writes with the agent (`RichTextEditorProps.ask`): ⌘J is that editor's. */
export const ASK_EDITOR_ATTRIBUTE = 'data-editor-ask'

/** Whether ⌘J belongs to an editor with `ask` that has the caret (it marks its root `data-editor-ask`). */
export function editorTakesAsk(doc: Pick<Document, 'activeElement'> | undefined = globalThis.document): boolean {
  const focused = doc?.activeElement
  return !!focused && typeof focused.closest === 'function' && !!focused.closest(`[${ASK_EDITOR_ATTRIBUTE}]`)
}

/**
 * What the page shows now (`useScreenContext`, SDK 1.6), kept in its frame with its `item`: one per page, the last
 * mounted that says something wins; unmounted (or hidden by an <Activity>), it goes. Renshi gets it without the item
 * (`send`, at most once a task, only when it changed), asks for the item when the user takes it (`answer`, the down
 * `screenItem`), and ⌘J opens Ask agent on it (`askKey`).
 */
export class PageScreen {
  private next = 0
  private slots = new Map<number, ScreenContext | null>()
  private sent = 'null'
  private scheduled = false
  private listeners = new Set<() => void>()

  constructor(
    private send: (context: DeclaredScreen | null) => void,
    /** The `screenItem` op: the item made for Renshi's request, or why not. */
    private reply: (answer: FrameOps['screenItem']) => void,
    /** Ask agent on the screen context (the `ask` op without an item: Renshi asks for it). */
    private ask: () => void,
    private defer: (task: () => void) => void = (task) => queueMicrotask(task)
  ) {}

  /** A `useScreenContext` mounts: its place in the order (the later, the more it counts). */
  slot(): number {
    return this.next++
  }

  set(slot: number, context: ScreenContext | null) {
    this.slots.set(slot, context)
    this.schedule()
  }

  drop(slot: number) {
    if (this.slots.delete(slot)) this.schedule()
  }

  /** The context now: the latest mounted one that is not null. */
  current(): ScreenContext | null {
    const found = [...this.slots.entries()].sort(([a], [b]) => b - a).find(([, context]) => declaredScreen(context))
    return found?.[1] ?? null
  }

  /** The page has something on screen to hand over (it claims ⌘J). */
  has(): boolean {
    return this.sent !== 'null'
  }

  /** Hears `has()` change (the page's claim on ⌘J). */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  /** Renshi's `screenItem` request: the current context's item, made now. */
  async answer(request: number) {
    const context = this.current()
    if (!context) return this.reply({ request, item: null })
    try {
      const item = await context.item()
      this.reply({ request, item: item ? itemOf(item) : null })
    } catch (err) {
      this.reply({ request, item: null, error: clip(err instanceof Error ? err.message : String(err), 2_000) })
    }
  }

  /**
   * ⌘J reached the page (`editorKey` `ask`): Ask agent opens on the screen context, unless an editor with `ask` has the
   * caret (that editor writes at it). False when it is not the page's to take.
   */
  askKey(doc?: Pick<Document, 'activeElement'>): boolean {
    if (!this.current() || editorTakesAsk(doc)) return false
    this.ask()
    return true
  }

  private schedule() {
    if (this.scheduled) return
    this.scheduled = true
    this.defer(() => {
      this.scheduled = false
      this.publish()
    })
  }

  private publish() {
    const declared = declaredScreen(this.current())
    const json = JSON.stringify(declared)
    if (json === this.sent) return
    const had = this.has()
    this.sent = json
    this.send(declared)
    if (had !== this.has()) for (const l of [...this.listeners]) l()
  }
}

/** The item as the frame sends it: its set cut to the limits (the parent checks the rest). */
function itemOf(item: AppItemData): AppItemData {
  return item.set ? { ...item, set: clippedSet(item.set) } : item
}

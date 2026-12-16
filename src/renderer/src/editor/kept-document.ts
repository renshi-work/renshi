import { Slice, type Node as PmNode } from '@tiptap/pm/model'
import { Selection, type EditorState, type Plugin, type SelectionBookmark, type Transaction } from '@tiptap/pm/state'
import { Step, type StepMap } from '@tiptap/pm/transform'

/*
 * What a document editor leaves for the next one on the same file: the document, the selection and the undo history.
 * Every TipTap editor makes its own schema, so nodes and steps cannot pass from one to another: they are kept as JSON.
 * prosemirror-history has no way to save its state. Its branches are read and made again with its own classes, taken from
 * the new editor's state; the tests hold this to the version installed, and what cannot be read is a history not kept.
 */

interface HistoryItem {
  map: StepMap
  step?: Step
  selection?: SelectionBookmark
  mirrorOffset?: number
}
interface Rope<T> {
  readonly length: number
  append(items: T[]): Rope<T>
  forEach(read: (item: T) => void): void
}
interface Branch {
  items: Rope<HistoryItem>
  eventCount: number
}
interface HistoryState {
  done: Branch
  undone: Branch
}

interface KeptItem extends Omit<HistoryItem, 'step'> {
  step?: object
}
interface KeptBranch {
  items: KeptItem[]
  eventCount: number
}

export interface KeptDocument {
  doc: object
  selection: object
  history: { done: KeptBranch; undone: KeptBranch } | null
}

const historyPlugin = (state: EditorState): Plugin | undefined => state.plugins.find((plugin) => String((plugin as unknown as { key: string }).key).startsWith('history$'))

function keptBranch({ items, eventCount }: Branch): KeptBranch {
  const kept: KeptItem[] = []
  items.forEach(({ map, step, selection, mirrorOffset }) => void kept.push({ map, selection, mirrorOffset, step: step?.toJSON() as object | undefined }))
  return { items: kept, eventCount }
}

export function keepDocument(state: EditorState): KeptDocument {
  const history = historyPlugin(state)?.getState(state) as HistoryState | undefined
  let kept: KeptDocument['history'] = null
  try {
    kept = history ? { done: keptBranch(history.done), undone: keptBranch(history.undone) } : null
  } catch {
    // Another shape than the one known here: undo starts over.
  }
  return { doc: state.doc.toJSON() as object, selection: state.selection.toJSON() as object, history: kept }
}

/**
 * The transaction that puts a kept document, its selection and its undo history in an editor of the same blocks. Not an
 * edit. Null when the document does not fit.
 */
export function resumeDocument(state: EditorState, kept: KeptDocument): Transaction | null {
  let doc: PmNode
  try {
    doc = state.schema.nodeFromJSON(kept.doc) as PmNode
    doc.check()
  } catch {
    return null
  }
  const tr = state.tr.replace(0, state.doc.content.size, new Slice(doc.content, 0, 0))
  if (!tr.doc.eq(doc)) return null
  try {
    tr.setSelection(Selection.fromJSON(tr.doc, kept.selection))
  } catch {
    // The caret stays at the start.
  }
  tr.setMeta('addToHistory', false)
  const plugin = historyPlugin(state)
  const fresh = plugin?.getState(state) as HistoryState | undefined
  if (plugin && fresh && kept.history) {
    try {
      // The classes are not exported: those of the state there, and of an item of its own making.
      const Branch = fresh.done.constructor as new (items: Rope<HistoryItem>, eventCount: number) => Branch
      const History = fresh.constructor as new (done: Branch, undone: Branch, ranges: null, time: number, composition: number) => HistoryState
      const empty = (fresh.done.constructor as unknown as { empty: Branch }).empty
      const Item = itemClass(state, plugin)
      const branch = ({ items, eventCount }: KeptBranch) =>
        new Branch(
          empty.items.append(items.map(({ map, step, selection, mirrorOffset }) => new Item(map, step && Step.fromJSON(state.schema, step), selection, mirrorOffset))),
          eventCount
        )
      // Typing on starts a step of its own (`time` 0).
      tr.setMeta(plugin, { redo: false, historyState: new History(branch(kept.history.done), branch(kept.history.undone), null, 0, -1) })
    } catch {
      // Undo starts over.
    }
  }
  return tr
}

/** The history's class of items, from a step taken on a copy of the state. */
function itemClass(state: EditorState, plugin: Plugin): new (map: StepMap, step?: Step, selection?: SelectionBookmark, mirrorOffset?: number) => HistoryItem {
  const { done } = plugin.getState(state.apply(state.tr.insert(0, state.doc.firstChild!.copy()))) as HistoryState
  let Item: unknown
  done.items.forEach((item) => (Item = item.constructor))
  return Item as ReturnType<typeof itemClass>
}

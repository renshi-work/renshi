/**
 * The draft's pills and what main attaches to the next message, kept in step (pure: `Chat` reads the editor and
 * applies the plan). Main keeps which items go (`chatData.attached`), the draft keeps where they are.
 */

/** A pill of the draft, in document order: an item's id, or a pending key while main copies an upload. */
export interface DraftPill {
  id: string | null
  pending: string | null
}

/** How the pills changed with an edit (`MessageEditor`'s `PillChange`). `sync`: the app made it, not the user. */
export interface DraftChange {
  added: string[]
  removed: string[]
  sync: boolean
}

/**
 * What brings the pills in line with main, history-free: a pill whose item left goes (unless its attach request is in
 * flight), a duplicate goes, a pending pill this composer is no longer placing goes; an attached item without a pill
 * gets one at the end (not while uploads are placed or a message goes out, nor for one being detached).
 * `intents` = attach (true) / detach (false) requests in flight; `settled` = those main now agrees with, to forget.
 */
export function reconcilePlan({
  pills,
  attached,
  intents,
  placing,
  sending,
  titleOf
}: {
  pills: readonly DraftPill[]
  attached: readonly string[]
  intents: ReadonlyMap<string, boolean>
  placing: ReadonlySet<string>
  sending: boolean
  /** The item's title, undefined while the session does not list it yet. */
  titleOf: (id: string) => string | undefined
}): { remove: number[]; add: Array<{ id: string; title: string }>; settled: string[] } {
  const settled = [...intents].filter(([id, want]) => attached.includes(id) === want).map(([id]) => id)
  const intent = (id: string) => (settled.includes(id) ? undefined : intents.get(id))
  const seen = new Set<string>()
  const remove: number[] = []
  pills.forEach(({ id, pending }, index) => {
    if (pending) {
      if (!placing.has(pending)) remove.push(index)
      return
    }
    if (!id) return void remove.push(index)
    const keep = !seen.has(id) && (attached.includes(id) || intent(id) === true)
    seen.add(id)
    if (!keep) remove.push(index)
  })
  if (placing.size || sending) return { remove, add: [], settled }
  const add = attached.flatMap((id) => {
    const title = titleOf(id)
    return title !== undefined && !seen.has(id) && intent(id) !== false ? [{ id, title }] : []
  })
  return { remove, add, settled }
}

/** The user's own edit, the other way: a pill taken out detaches its item, one brought back (undo) attaches it. */
export function changeRequests(change: DraftChange, attached: readonly string[], intents: ReadonlyMap<string, boolean>) {
  if (change.sync) return []
  return [
    ...change.removed.filter((id) => attached.includes(id) || intents.get(id) === true).map((id) => ({ id, attach: false })),
    ...change.added.filter((id) => !attached.includes(id)).map((id) => ({ id, attach: true }))
  ]
}

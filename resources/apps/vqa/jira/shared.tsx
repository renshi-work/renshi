import { createContext, useContext, useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from '@renshi/ui'
import { useRefresh, useStored } from '@renshi/app'
import { asJiraError, attempt, type TicketLinkState } from './parts'
import type { useTicketSessions } from './sessions'
import type { JiraError, Person, Ticket, View } from './types'

/** What every page under the shell shares (shell.tsx makes it). */
export interface AppShared {
  me?: Person & { site: string }
  /** Keys of the spaces the lists cover; undefined until they are known. */
  spaces?: string[]
  /** Jira could not say which. */
  noSpaces?: { error: JiraError; retry: () => void }
  /** Changes a ticket on every page at once, until Jira gives a later version of it. */
  patch: (ticketId: string, value: Partial<Ticket>) => void
  patched: <T extends Ticket>(ticket: T) => T
  sessions: ReturnType<typeof useTicketSessions>
  /** The tabs, in order; undefined until they are read. */
  views?: View[]
  saveView: (view: View) => void
  removeView: (view: View) => void
  orderViews: (ids: string[]) => void
  /** How many tickets the user's own views hold. */
  counts: Record<string, number | undefined>
  counted: (view: string, count: number) => void
  /** The highlighted row, by key: Back from a ticket lands on it. */
  focus?: string
  setFocus: (key: string) => void
}

export const AppContext = createContext<AppShared | null>(null)

export function useApp(): AppShared {
  const shared = useContext(AppContext)
  if (!shared) throw new Error('useApp outside JiraShell')
  return shared
}

/** Opens a ticket from a list, which goes along for previous / next. */
export function useOpenTicket(name: string, keys: string[]) {
  const { setFocus } = useApp()
  const navigate = useNavigate()
  return (key: string) => {
    setFocus(key)
    void navigate(`/tickets/${key}`, { state: { list: { name, keys: keys.slice(0, 500) } } satisfies TicketLinkState })
  }
}

interface Kept<T> {
  view: string
  key: string
  at: number
  value: T
  /** Renshi's Reload asks for everything again. */
  refresh?: number
}
/** The lists loaded since the app opened, by query. */
const kept = new Map<string, Kept<unknown>>()
/** A list this young is shown as it is: going back from a ticket asks Jira nothing. */
const FRESH = 60_000

/**
 * A view's list, `key` being its query. What it showed last comes back at once and refreshes quietly, across launches
 * too for the query the tab keeps (`saved`). While another query loads, the previous list stays.
 */
export function useList<T>(view: string, key: string, saved: boolean, load: () => Promise<T>) {
  const refresh = useRefresh()
  const [tries, setTries] = useState(0)
  const [last, setLast] = useStored<Kept<T> | null>(`last:${view}`, null)
  const [shown, setShown] = useState(() => kept.get(key) as Kept<T> | undefined)
  const [failed, setFailed] = useState<{ key: string; error: JiraError }>()
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const old = kept.get(key) as Kept<T> | undefined
    if (old) setShown(old)
    setFailed(undefined)
    if (old?.refresh === refresh && Date.now() - old.at < FRESH) return setLoading(false)
    let live = true
    setLoading(true)
    void attempt(load).then((result) => {
      if (!result.error) {
        const next = { view, key, at: result.at, value: result.value }
        kept.set(key, { ...next, refresh })
        if (saved) setLast(next)
        if (live) setShown(next)
      }
      // An answer that comes after another question is dropped.
      if (!live) return
      setFailed(result.error && { key, error: result.error })
      setLoading(false)
    })
    return () => {
      live = false
    }
    // The key says everything the load depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, refresh, tries])

  const mine = (kept.get(key) as Kept<T> | undefined) ?? (last?.key === key ? last : undefined)
  const error = failed?.key === key ? failed.error : undefined
  const list = mine ?? (!error && shown?.view === view ? shown : undefined)
  return {
    value: list?.value,
    at: list?.at,
    error,
    /** Another question than the one on screen was asked. */
    waiting: loading && !!list && !mine,
    retry: () => setTries((n) => n + 1),
    /** More of the same list ("Load 50 more"). */
    extend: (value: T) => {
      if (!mine) return
      const next = { ...mine, value }
      kept.set(key, { ...next, refresh })
      setShown(next)
    }
  }
}

/**
 * The toast after a change made by a drag or from a menu: Undo for six seconds, so nothing asks "are you sure".
 * `undo` puts things back; what Jira refuses then is said.
 */
export function undoable(text: string, undo: () => Promise<unknown>) {
  toast.success(text, {
    duration: 6000,
    action: { label: 'Undo', onClick: () => void undo().catch((e: unknown) => toast.error(asJiraError(e).message, { description: asJiraError(e).said.join(' ') || undefined })) }
  })
}

import { createContext, useContext, useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from '@renshi/ui'
import { useRefresh, useStored } from '@renshi/app'
import { asAdoError, attempt, type ItemLinkState } from './parts'
import { itemPath } from './items'
import { freeName, viewPath } from './listing'
import type { useItemSessions } from './sessions'
import type { AdoError, Person, Scope, View, WorkItem } from './types'

/** What every page under the shell shares (shell.tsx makes it). */
export interface AppShared {
  me?: Person & { org: string }
  /** The projects and teams the lists cover; undefined until they are known. */
  scope?: Scope[]
  /** Azure DevOps could not say which. */
  noScope?: { error: AdoError; retry: () => void }
  /** Changes a work item on every page at once, until Azure DevOps gives a later revision of it. */
  patch: (id: number, value: Partial<WorkItem>) => void
  patched: <T extends WorkItem>(item: T) => T
  sessions: ReturnType<typeof useItemSessions>
  /** The tabs, in order; undefined until they are read. */
  views?: View[]
  saveView: (view: View) => void
  removeView: (view: View) => void
  orderViews: (ids: string[]) => void
  /** How many work items each view holds. */
  counts: Record<string, number | undefined>
  counted: (view: string, count: number) => void
  /** The highlighted row, by id: Back from a work item lands on it. */
  focus?: number
  setFocus: (id: number) => void
}

export const AppContext = createContext<AppShared | null>(null)

export function useApp(): AppShared {
  const shared = useContext(AppContext)
  if (!shared) throw new Error('useApp outside AdoShell')
  return shared
}

/** What a new view's page does first: its name typed in its tab, then (`edit`) its filters picked. */
export interface Created {
  created?: { edit: boolean; empty: boolean }
}

/** Makes a view, its name free (`freeName`), and opens it. */
export function useNewView() {
  const { views = [], saveView } = useApp()
  const navigate = useNavigate()
  return (made: Partial<View>, edit = true) => {
    const next: View = { base: 'all', text: '', filters: {}, layout: 'list', group: 'state', hierarchy: false, hidden: [], notify: false, ...made, name: freeName(views, made.name ?? 'New view'), id: crypto.randomUUID().slice(0, 8), position: views.length }
    saveView(next)
    const empty = next.base === 'all' && !Object.values(next.filters).some((v) => v?.length)
    void navigate(viewPath(next), { replace: true, state: { created: { edit, empty } } satisfies Created })
  }
}

/** Opens a work item from a list, which goes along for previous / next. */
export function useOpenItem(name: string, ids: number[]) {
  const { setFocus } = useApp()
  const navigate = useNavigate()
  return (id: number) => {
    setFocus(id)
    void navigate(itemPath(id), { state: { list: { name, ids: ids.slice(0, 500) } } satisfies ItemLinkState })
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
/** A list this young is shown as it is: going back from a work item asks Azure DevOps nothing. */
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
  const [failed, setFailed] = useState<{ key: string; error: AdoError }>()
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
 * `value` once it is there, else the last one shown for the same `of` (a work item): what is asked again for its next
 * revision (its comments, its history) stays on screen until the answer comes, instead of blinking to a skeleton.
 */
export function useLast<T>(value: T | undefined, of: unknown): T | undefined {
  const [last, setLast] = useState<{ of: unknown; value: T }>()
  if (value !== undefined && (last?.value !== value || last?.of !== of)) setLast({ of, value })
  return value ?? (last && last.of === of ? last.value : undefined)
}

/**
 * The toast after a change made by a drag or from a menu: Undo for six seconds, so nothing asks "are you sure".
 * `undo` puts things back; what Azure DevOps refuses then is said.
 */
export function undoable(text: string, undo: () => Promise<unknown>) {
  toast.success(text, {
    duration: 6000,
    action: { label: 'Undo', onClick: () => void undo().catch((e: unknown) => toast.error(asAdoError(e).message, { description: asAdoError(e).said.join(' ') || undefined })) }
  })
}

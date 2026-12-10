import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useRefresh, useStored } from '@renshi/app'
import { attempt, type Session } from './parts'
import type { Me, OdooError, Priority, Project, Task, View } from './types'

/** What every page under the shell shares (shell.tsx makes it). */
export interface OdooShared {
  me?: Me
  /** The projects picked on the settings page (none = every project); undefined until read. */
  scope?: number[]
  /** Every project the user may see. */
  projects?: Project[]
  /** This Odoo's priorities, lowest first. */
  priorities?: Priority[]
  /** Changes a task on every page at once, until Odoo gives a later version of it. */
  patch: (taskId: number, value: Partial<Task>) => void
  patched: <T extends Task>(task: T) => T
  sessions: Map<number, Session[]>
  /** The tabs, in order; undefined until they are read. */
  views?: View[]
  saveView: (view: View) => void
  removeView: (view: View) => void
  orderViews: (ids: string[]) => void
  /** How many tasks the user's own views hold. */
  counts: Record<string, number | undefined>
  counted: (view: string, count: number) => void
  /** The highlighted row, by task id: Back from a task lands on it. */
  focus?: number
  setFocus: (id: number) => void
}

export const AppContext = createContext<OdooShared | null>(null)

export function useOdoo(): OdooShared {
  const shared = useContext(AppContext)
  if (!shared) throw new Error('useOdoo outside OdooShell')
  return shared
}

/** The same, for parts that also show outside the shell. */
export const useOdooOptional = () => useContext(AppContext)

/** The history state of a link to a task: the list it is opened from, for previous / next. */
export type TaskLinkState = { list: { name: string; ids: number[] } } | null

/** Opens a task from a list, which goes along for previous / next. */
export function useOpenTask(name: string, ids: number[]) {
  const shared = useOdooOptional()
  const navigate = useNavigate()
  return (id: number) => {
    shared?.setFocus(id)
    void navigate(`/tasks/${id}`, { state: { list: { name, ids: ids.slice(0, 500) } } satisfies TaskLinkState })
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
/** A list this young is shown as it is: going back from a task asks Odoo nothing. */
const FRESH = 60_000

/**
 * A view's list, `key` being its query. What it showed last comes back at once and refreshes quietly, across launches
 * too for the query the tab keeps (`saved`). While another query loads, the previous list stays. `reload()` asks again
 * whatever its age (a task was made).
 */
export function useList<T>(view: string, key: string, saved: boolean, load: () => Promise<T>) {
  const refresh = useRefresh()
  const [tries, setTries] = useState(0)
  const asked = useRef(0)
  const [last, setLast] = useStored<Kept<T> | null>(`last:${view}`, null)
  const [shown, setShown] = useState(() => kept.get(key) as Kept<T> | undefined)
  const [failed, setFailed] = useState<{ key: string; error: OdooError }>()
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const old = kept.get(key) as Kept<T> | undefined
    if (old) setShown(old)
    setFailed(undefined)
    const again = tries !== asked.current
    asked.current = tries
    if (!again && old?.refresh === refresh && Date.now() - old.at < FRESH) return setLoading(false)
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

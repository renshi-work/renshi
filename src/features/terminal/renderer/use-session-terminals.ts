import { useCallback, useEffect, useState } from 'react'
import type { TerminalInfo } from '../shared'
import { terminalClient } from './client'
import { ignore, report } from '@/lib/report'

export interface SessionTerminals {
  /** The session's shells, an exited one listed (with its code) until it is closed. */
  list: TerminalInfo[]
  /** The shell the drawer shows. */
  activeId: string | null
  setActiveId: (id: string) => void
  /** The first listing arrived. */
  loaded: boolean
  /** Starts a shell (running `command`, Run's) and makes it the active one; rejects when it cannot start. */
  create: (command?: string) => Promise<TerminalInfo>
  /** Closes a shell; the last one before it becomes active. */
  close: (id: string) => Promise<void>
  /**
   * Closes these shells (× on one, or on the Terminal pill: all), at once unless something runs in one of them: then
   * `closing` holds them until the user answers (`CloseTerminalDialog`).
   */
  requestClose: (ids: string[], title: string) => void
  /** The close waiting for the user's yes: its question ("Close zsh?") and the shells, null when none. */
  closing: { title: string; ids: string[] } | null
  stopClosing: () => void
}

/** The shells of a session (main keeps them while the app runs): listed on mount, followed on exit. Mount it per session. */
export function useSessionTerminals(sessionId: string): SessionTerminals {
  const [list, setList] = useState<TerminalInfo[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [closing, setClosing] = useState<{ title: string; ids: string[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    terminalClient.list(sessionId).then((found) => {
      if (cancelled) return
      // A shell started before the list came back stays.
      setList((started) => [...found, ...started.filter((t) => !found.some((f) => f.id === t.id))])
      setActiveId((active) => active ?? found.at(-1)?.id ?? null)
      setLoaded(true)
    }).catch(ignore)
    const offExit = terminalClient.on('exit', ({ terminalId: id, code }) =>
      setList((shells) => shells.map((t) => (t.id === id ? { ...t, exited: code, running: undefined } : t)))
    )
    const offRunning = terminalClient.on('running', ({ terminalId: id, running }) =>
      setList((shells) => shells.map((t) => (t.id === id ? { ...t, running } : t)))
    )
    return () => {
      cancelled = true
      offExit()
      offRunning()
    }
  }, [sessionId])

  const create = useCallback(
    async (command?: string) => {
      const info = await terminalClient.create(sessionId, command)
      setList((shells) => [...shells, info])
      setActiveId(info.id)
      return info
    },
    [sessionId]
  )

  const close = useCallback(async (id: string) => {
    await terminalClient.close(id)
    setList((shells) => {
      const next = shells.filter((t) => t.id !== id)
      setActiveId((active) => (active === id ? (next.at(-1)?.id ?? null) : active))
      return next
    })
  }, [])

  const requestClose = (ids: string[], title: string) => {
    if (list.some((t) => ids.includes(t.id) && t.running)) return setClosing({ title, ids })
    report(Promise.all(ids.map(close)), 'Could not close the terminal')
  }

  return { list, activeId, setActiveId, loaded, create, close, requestClose, closing, stopClosing: () => setClosing(null) }
}

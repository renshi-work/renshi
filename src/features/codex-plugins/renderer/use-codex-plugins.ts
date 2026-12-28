import { useEffect, useState } from 'react'
import { PLUGIN_MENTIONS } from '../../agents/shared'
import type { ChatId } from '../../../shared/core/ids'
import type { ProviderId } from '../../../shared/core/agents'
import type { CodexPluginList } from '../shared'
import { codexPluginsClient } from './client'

/** What the "@" menu's Plugins group shows: Codex's answer, or `loading` while none came for this chat and agent. */
export type CodexPluginsState = CodexPluginList | { status: 'loading' }

/**
 * A chat's Codex plugins, for the "@" menu: null for a chat whose agent has no plugin mention (no group at all). Read
 * ahead, again each time `open` turns true (main keeps its list 60 s, so that is cheap) and when the chat's agent
 * changes; while a read runs, the last answer for the same chat and agent stays, so the group does not flicker.
 */
export function useCodexPlugins(chatId: ChatId, provider: ProviderId, open: boolean): CodexPluginsState | null {
  const on = PLUGIN_MENTIONS.has(provider)
  const key = `${chatId}:${provider}`
  const [read, setRead] = useState<{ key: string; list: CodexPluginList } | null>(null)

  useEffect(() => {
    // Closed, it reads only what it has not read yet.
    if (!on || (!open && read?.key === key)) return
    let cancelled = false
    codexPluginsClient
      .list(chatId)
      .then((list) => !cancelled && setRead({ key, list }))
      .catch(() => !cancelled && setRead({ key, list: { status: 'unreadable' } }))
    return () => {
      cancelled = true
    }
    // `read` is left out on purpose: an answer must not ask again. `key` covers `chatId`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, key, open])

  if (!on) return null
  return read?.key === key ? read.list : { status: 'loading' }
}

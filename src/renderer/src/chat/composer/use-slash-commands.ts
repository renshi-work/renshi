import { useEffect, useState } from 'react'
import { COMMAND_PREFIX } from '../../../../features/agents/shared'
import type { AgentCommand, ProviderId } from '../../../../shared/core/agents'

/** Most relevant first: name prefix, then name substring, then description. */
function filterCommands(commands: AgentCommand[], query: string): AgentCommand[] {
  const q = query.toLowerCase()
  if (!q) return commands
  const rank = (c: AgentCommand) => {
    const name = c.name.toLowerCase()
    if (name.startsWith(q)) return 0
    if (name.includes(q)) return 1
    if (c.description?.toLowerCase().includes(q)) return 2
    return -1
  }
  return commands
    .map((c) => ({ c, r: rank(c) }))
    .filter(({ r }) => r !== -1)
    .sort((a, b) => a.r - b.r)
    .map(({ c }) => c)
}

/**
 * The composer's "/" menu: open while the caret is in a leading "/word" (or "$word" for
 * Codex skills; Copilot's and DeepSeek's skills are "/word" too), listing the commands and skills the agent can run.
 * The field keeps focus and reports its plain `text` (attachments as U+FFFC), `caret` and
 * `focused`; its keydown goes through `onKeyDown` first. Picking a command calls
 * `replaceLeading(length, insert)`: replace the first `length` characters with `insert`, caret after it.
 */
export function useSlashCommands({
  scope,
  load,
  provider,
  text,
  caret,
  focused,
  replaceLeading
}: {
  /** What the list belongs to (a session, or a project before its session exists); a new scope loads it again. */
  scope: string
  load: () => Promise<AgentCommand[]>
  provider: ProviderId
  text: string
  caret: number
  focused: boolean
  replaceLeading: (length: number, insert: string) => void
}) {
  const [commands, setCommands] = useState<{ key: string; list: AgentCommand[] } | null>(null)
  /** The token the menu was closed on with Escape; it reopens once that changes. */
  const [dismissed, setDismissed] = useState<string | null>(null)
  const [nav, setNav] = useState({ query: '', index: 0 })

  // An attachment (U+FFFC) ends the word.
  const token = /^[^\s\uFFFC]*/.exec(text)?.[0] ?? ''
  // "/" always opens it, as does the agent's own prefix (Codex's "$").
  const triggered = token.startsWith('/') || token.startsWith(COMMAND_PREFIX[provider])
  const open = focused && triggered && caret >= 1 && caret <= token.length && dismissed !== token
  const query = token.slice(1)
  const key = `${scope}:${provider}`
  const list = commands?.key === key ? commands.list : null
  const items = open && list ? filterCommands(list, query) : []
  const active = nav.query === query ? Math.min(nav.index, Math.max(items.length - 1, 0)) : 0

  // Loaded ahead so the menu opens filled, and refreshed each time it opens (main caches the disk scan).
  useEffect(() => {
    if (!open && commands?.key === key) return
    let cancelled = false
    load()
      .then((list) => !cancelled && setCommands({ key, list }))
      .catch(() => !cancelled && setCommands({ key, list: [] }))
    return () => {
      cancelled = true
    }
    // `commands` is left out on purpose: loading it must not trigger another load. `load` follows `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, key])

  /** Replaces the leading "/word" (and the spaces after it) with the command, keeping whatever the user wrote after it. */
  const select = (command: AgentCommand) => {
    const spaces = /^[^\S\n]*/.exec(text.slice(token.length))?.[0].length ?? 0
    replaceLeading(token.length + spaces, command.insert)
    setDismissed(null)
  }

  const onKeyDown = (e: KeyboardEvent): boolean => {
    if (!open || e.isComposing) return false
    if (e.key === 'Escape') {
      e.preventDefault()
      setDismissed(token)
      return true
    }
    if (!items.length) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      setNav({ query, index: (active + step + items.length) % items.length })
      return true
    }
    if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
      e.preventDefault()
      select(items[active])
      return true
    }
    return false
  }

  return {
    open,
    loading: open && !list,
    items,
    active,
    setActive: (index: number) => setNav({ query, index }),
    select,
    onKeyDown
  }
}

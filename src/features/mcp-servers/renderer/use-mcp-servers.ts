import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChatId } from '../../../shared/core/ids'
import type { ProviderId } from '../../../shared/core/agents'
import { ignore } from '@/lib/report'
import type { ChatMcpServers } from '../shared'
import { mcpServersClient } from './client'

/**
 * A chat's MCP servers, asked again when main says they changed and when what decides them does: `provider`, and
 * `depends` (the profile, the installed apps).
 */
export function useMcpServers(chatId: ChatId, provider: ProviderId, ...depends: unknown[]) {
  const [list, setList] = useState<ChatMcpServers>()
  const asked = useRef(0)
  const load = useCallback(() => {
    const n = ++asked.current
    mcpServersClient
      .list(chatId)
      // Only the last question's answer counts.
      .then((next) => n === asked.current && setList(next))
      .catch(ignore)
  }, [chatId])
  useEffect(load, [load, provider, ...depends])
  useEffect(() => mcpServersClient.on('changed', (event) => event.chatId === chatId && load()), [chatId, load])
  return { list, load }
}

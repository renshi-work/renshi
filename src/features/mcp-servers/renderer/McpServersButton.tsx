import { useEffect, useRef, useState } from 'react'
import { BlocksIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import type { ChatId } from '../../../shared/core/ids'
import type { ProviderId } from '../../../shared/core/agents'
import type { AgentProfile } from '../../../shared/core/profiles'
import { useSettings } from '@/hooks/use-settings'
import { ignore } from '@/lib/report'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { mcpServersClient } from './client'
import { McpServerList } from './McpServerList'
import { mcpSeenStore, noteServers } from './seen'
import { useMcpServers } from './use-mcp-servers'
import { iconOf } from './view'

/** The room the list keeps on each side of the chat pane. */
const MARGIN = 8

/** The chat's MCP servers, behind one icon of the message box: a dot when one has a problem the user has not seen. */
export function McpServersButton({
  chatId,
  provider,
  profile,
  onSettings,
  onOpenFile
}: {
  chatId: ChatId
  provider: ProviderId
  profile: AgentProfile
  /** Opens a page of Settings on a target. */
  onSettings: (page: 'profiles' | `app:${string}`, target: string) => void
  /** Shows a file of the session's folder in the Files tab; absent in a draft session, which has none. */
  onOpenFile?: (path: string) => void
}) {
  const { apps } = useSettings()
  const { list, load } = useMcpServers(chatId, provider, profile, apps)
  const seen = useStore(mcpSeenStore, (s) => s)
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  /** The chat pane as the list opened: what the list stays in. */
  const [pane, setPane] = useState<{ element: Element; width: number }>()

  useEffect(() => {
    if (list) noteServers(chatId, provider, list.servers, open)
  }, [chatId, list, provider, open])

  const toggle = (next: boolean) => {
    if (next) {
      const element = button.current?.closest('[data-chat-pane]')
      setPane(element ? { element, width: element.getBoundingClientRect().width } : undefined)
      load()
      // What each server says now; nothing is reconnected.
      if (list?.canCheck) mcpServersClient.check(chatId, false).catch(ignore)
    }
    setOpen(next)
  }

  const icon = iconOf(list?.servers ?? [], provider, seen)
  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger asChild>
        <Button ref={button} variant="quiet" size="icon-xs" className="relative" aria-label={icon.label}>
          <BlocksIcon className="size-3.5" />
          {icon.dot && <span className={cn('absolute top-px right-px size-1.5 rounded-full ring-2 ring-card', icon.dot === 'failed' ? 'bg-destructive' : 'bg-warning')} />}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        aria-label="MCP servers"
        className="max-h-(--radix-popover-content-available-height) w-88"
        padding="sm"
        style={pane && { maxWidth: pane.width - 2 * MARGIN }}
        collisionBoundary={pane?.element}
        collisionPadding={MARGIN}
        // The list takes the focus itself, on no row (McpServerList).
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {list && (
          <McpServerList chatId={chatId} provider={provider} list={list} pane={pane?.element} onSettings={onSettings} onOpenFile={onOpenFile} onClose={() => setOpen(false)} />
        )}
      </PopoverContent>
    </Popover>
  )
}

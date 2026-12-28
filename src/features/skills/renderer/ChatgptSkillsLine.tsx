import type { ReactNode } from 'react'
import { ChevronRightIcon, RefreshCwIcon, TriangleAlertIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { chatgptLine, type ChatgptLine } from './chatgpt-line'
import { refreshChatgptSkills } from './chatgpt-skills'
import { ChatgptMark } from './SkillTag'
import { useNow } from '@/hooks/use-now'
import type { ChatgptSkillsView } from '../shared'

const MARKS: Record<ChatgptLine['mark'], ReactNode> = {
  chatgpt: <ChatgptMark size="sm" />,
  'chatgpt-muted': <ChatgptMark size="sm" muted />,
  spinner: <Spinner role="presentation" aria-hidden className="shrink-0 text-muted-foreground" />,
  warning: <TriangleAlertIcon aria-hidden className="size-4 shrink-0 text-warning-text" />
}

/**
 * Settings → Skills' one line about the ChatGPT source, at the right of the search and the filters (under them when the
 * row is too narrow): when the account was read and Refresh, or reading, a failure with the age of the copy kept, not
 * signed in with ChatGPT (Open Agents), no skills. The anchor of the `chatgpt-skills` search row.
 */
export function ChatgptSkillsLine({ view, onOpenAgents }: { view: ChatgptSkillsView; onOpenAgents: () => void }) {
  const now = useNow()
  const { mark, text, action } = chatgptLine(view, now)
  return (
    // A status, not a live region: its words change every minute ("read 4 min ago"), which would be read out each time.
    <div id="setting-chatgpt-skills" role="status" aria-live="off" className="flex min-h-7 min-w-0 scroll-mt-6 items-center gap-2 rounded-md pl-1 text-sm text-muted-foreground transition-colors duration-700">
      {MARKS[mark]}
      <span className="min-w-0">{text}</span>
      {action && (
        <Button variant="quiet" size="xs" className="shrink-0" onClick={action === 'Open Agents' ? onOpenAgents : refreshChatgptSkills}>
          {action === 'Open Agents' ? <ChevronRightIcon data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
          {action}
        </Button>
      )}
    </div>
  )
}

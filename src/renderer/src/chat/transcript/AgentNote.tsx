import { MarkdownContent } from '@/components/MarkdownContent'
import { quoteMark } from '@/chat/transcript/transcript-quote'

/** What the agent said between two tool calls: set like an answer, at full width. */
export function AgentNote({ itemId, text, onOpenInApp }: { itemId: string; text: string; onOpenInApp?: (href: string) => void }) {
  return (
    <div {...quoteMark(itemId, 'agent')}>
      <MarkdownContent text={text} onOpenInApp={onOpenInApp} className="py-1 text-foreground" />
    </div>
  )
}

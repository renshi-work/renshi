import { MarkdownContent } from '@/components/MarkdownContent'
import { RoutineLinkCard } from '../../../../features/routines/renderer'
import { AnswerItemContext } from '@/settings/ask-variables-context'
import { quoteMark } from '@/chat/transcript/transcript-quote'

/** What the agent said between two tool calls: set like an answer, at full width. */
export function AgentNote({ itemId, text, onOpenInApp }: { itemId: string; text: string; onOpenInApp?: (href: string) => void }) {
  return (
    <div {...quoteMark(itemId, 'agent')}>
      <AnswerItemContext.Provider value={itemId}>
        <MarkdownContent text={text} onOpenInApp={onOpenInApp} RoutineLink={RoutineLinkCard} className="py-1 text-foreground" />
      </AnswerItemContext.Provider>
    </div>
  )
}

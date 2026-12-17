import { MarkdownContent } from '@/components/MarkdownContent'
import { RoutineLinkCard } from '../../../../features/routines/renderer'
import { AnswerItemContext } from '@/settings/ask-variables-context'
import { quoteMark } from '@/chat/transcript/transcript-quote'

/** What the agent said between two tool calls: set like an answer, at full width. */
export function AgentNote({ itemId, text }: { itemId: string; text: string }) {
  return (
    <div {...quoteMark(itemId, 'agent')}>
      <AnswerItemContext.Provider value={itemId}>
        <MarkdownContent text={text} RoutineLink={RoutineLinkCard} className="py-1 text-foreground" />
      </AnswerItemContext.Provider>
    </div>
  )
}

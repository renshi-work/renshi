import { useMemo } from 'react'
import type { ChatMeta } from '../../../shared/core/sessions'
import { askedVariables, type VariableLink } from '@/settings/asked-variables'
import { useSettingsLinkTarget } from '@/settings/settings-link-context'
import { VariablesDialog } from '@/settings/VariablesDialog'
import { useChatItems } from '@/store/sessions/hooks'

/**
 * The variables an answer of the chat asks for, opened from one of its chips. Reads the chat's items itself (`ChatView`
 * never does): the answer may still be growing, and a message sent after it makes it an old one.
 */
export function AnswerVariablesDialog({
  chat,
  itemId,
  clicked,
  open,
  onClose,
  onContinue
}: {
  chat: ChatMeta
  itemId: string
  clicked: VariableLink
  open: boolean
  onClose: () => void
  onContinue: (names: string[]) => void
}) {
  const target = useSettingsLinkTarget()
  const items = useChatItems(chat.id)
  const at = items.findIndex((i) => i.id === itemId)
  const item = items[at]
  const text = item?.kind === 'assistant' ? item.text : ''
  const variables = useMemo(() => askedVariables(text, clicked), [text, clicked])
  const latest = at >= 0 && !items.slice(at + 1).some((i) => i.kind === 'user' || (i.kind === 'notice' && i.resumed))
  if (!target) return null
  return (
    <VariablesDialog
      open={open}
      onClose={onClose}
      project={target.project}
      variables={variables}
      clicked={clicked}
      latest={latest}
      running={chat.status === 'running'}
      onContinue={onContinue}
    />
  )
}

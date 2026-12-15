import { useCallback, useMemo, useState } from 'react'
import type { ChatMeta } from '../../../shared/core/sessions'
import type { VariableAt } from '../../../shared/variables'
import { askOf, withEntered, type Ask, type Entered, type VariableLink } from '@/settings/asked-variables'
import { useSettingsLinkTarget } from '@/settings/settings-link-context'
import { VariablesDialog } from '@/settings/VariablesDialog'
import { useFromChatItems } from '@/store/sessions/hooks'

/** What was entered in each chat since its agent asked (`withEntered`): here, as a chat unmounts when another session is shown. */
const enteredIn = new Map<string, Entered>()

/**
 * The variables an answer of the chat asks for, opened from one of its chips (or the one of a subagent's report,
 * `itemId` null). It follows the transcript while open, through `askOf` alone: the answer may still be growing, and a
 * message sent after it makes it an old one. Closed, it reads nothing and keeps what it showed.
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
  itemId: string | null
  clicked: VariableLink
  open: boolean
  onClose: () => void
  onContinue: (entered: VariableAt[]) => void
}) {
  const target = useSettingsLinkTarget()
  const now = useFromChatItems(chat.id, useCallback((items) => (open ? askOf(items, itemId, clicked) : ''), [open, itemId, clicked]))
  const [shown, setShown] = useState(now)
  if (now && now !== shown) setShown(now)
  const { variables, latest, turn } = useMemo(() => JSON.parse(now || shown) as Ask, [now, shown])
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
      onSaved={(variable, value) => enteredIn.set(chat.id, withEntered(enteredIn.get(chat.id), turn, variable, value))}
      onContinue={() => onContinue(enteredIn.get(chat.id)?.variables ?? [])}
    />
  )
}

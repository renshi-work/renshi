import type { SessionContext } from '../../../shared/core/context'

/** The heading of the changes the chat's agent does not know yet; "" when it knows them all. */
export function pendingTitle({ pending }: Pick<SessionContext, 'pending'>): string {
  if (!pending.length) return ''
  return pending.length === 1 ? '1 change goes with your next message' : `${pending.length} changes go with your next message`
}

/** The Context tab's footer: what the panel shows, before and after the chat's first message. */
export function contextFooter({ started }: Pick<SessionContext, 'started'>): string {
  return started ? 'What the agent knows now. Changes reach it with your next message.' : 'What the agent will start with.'
}

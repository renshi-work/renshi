import type { Activity } from '../../../shared/chats'

/**
 * A chat's state as the sidebar card weighs it (`chatLook`): its `Activity`, or 'paused', a chat whose queue stopped
 * going out with messages left (after Stop or an error).
 */
export type ShownActivity = Activity | 'paused'

/** What each status icon means, for screen readers. */
export const ACTIVITY_LABELS: Record<Activity, string> = {
  waiting: 'Waiting for your approval',
  question: 'Waiting for your answer',
  error: 'Stopped with an error',
  working: 'Agent is working',
  finished: 'Finished, not viewed yet',
  none: 'Idle'
}

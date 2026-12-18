import type { RouteObject } from 'react-router'
import { AgentActionPage } from './action'
import { AgentListPage } from './list'
import { AgentReviewPage } from './review'
import { AgentSetPage } from './set'

/**
 * The pages of Mail's tools in the chat (`ToolDef.page`: routes without params, drawn by Mail's own frame in the
 * transcript) and Open in Mail's set. Static first parts, so they win over `/:box`.
 *
 *   /agent/list      Conversations: what `search_mail` found
 *   /agent/review    Reply review: the drafts of `draft_replies`, one at a time
 *   /agent/action    Confirm: an action on more than 5 conversations, then Undo
 *   /set/<id>        the agent's set, opened in Mail (404 once it expired)
 */
export const agentRoutes: RouteObject[] = [
  { path: '/agent/list', element: <AgentListPage /> },
  { path: '/agent/review', element: <AgentReviewPage /> },
  { path: '/agent/action', element: <AgentActionPage /> },
  { path: '/set/:set', element: <AgentSetPage /> }
]

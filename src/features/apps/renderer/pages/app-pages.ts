import type { AppPageRequest } from '../../shared'

/**
 * Opens app pages in a session's workspace: a tab each, the first one shown. One already open (in its own tab, or in a
 * view's pill that is on it) is shown, never opened twice. `by` the agent, the workspace stays hidden when the user hid it.
 */
export function openAppPages(_sessionId: string, _pages: AppPageRequest[], _by: 'user' | 'agent'): void {}

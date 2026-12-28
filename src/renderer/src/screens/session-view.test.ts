import '@/test-window-api'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ChatMeta, SessionMeta } from '../../../shared/core/sessions'
import { useLinkApps } from '@/lib/app-links'

const ISSUE = 'https://linear.app/acme/issue/ENG-12'
const chat = { id: 'c1', title: 'Chat', provider: 'claude', createdAt: 0, updatedAt: 0 } as unknown as ChatMeta
const meta = { id: 's1', title: 'Session', project: '/repo', cwd: '/repo', createdAt: 0, updatedAt: 0, chats: [chat], activeChat: chat.id } as unknown as SessionMeta

/** What stands in a pane: the apps its links would find. */
const pane = (name: string) =>
  function Pane() {
    return createElement('i', null, `${name}: ${useLinkApps(ISSUE).map((a) => a.app).join()}`)
  }
// The server's render, the only one without a DOM, asks stores for a snapshot of its own.
vi.mock('react', async (original) => ({ ...(await original<object>()), useSyncExternalStore: (_: unknown, get: () => unknown) => get() }))
vi.mock('@/store/sessions/hooks', async (original) => ({ ...(await original<object>()), useOpenMeta: () => meta }))
vi.mock('../../../features/apps/renderer', async (original) => ({
  ...(await original<object>()),
  useAppLinks: () => ({ targets: () => [{ id: 'l1', app: 'Linear', icon: null, open: () => undefined }] })
}))
vi.mock('@/chat/Chat', () => ({ Chat: pane('chat') }))
vi.mock('@/workspace/WorkspacePanel', () => ({ WorkspacePanel: pane('workspace') }))
vi.mock('@/screens/SessionBar', () => ({ SessionBar: () => null }))

const { SessionView } = await import('./SessionView')

describe('SessionView', () => {
  it('gives the installed apps to the links of its chats and of its workspace (documents, notes)', () => {
    const html = renderToStaticMarkup(createElement(SessionView, { onSettings: () => undefined, onMoveDraft: async () => false, onReconfigure: () => Promise.resolve() }))
    expect(html).toContain('chat: Linear')
    expect(html).toContain('workspace: Linear')
  })

  it('a draft (the new session page) has its chat and the same workspace, no New chat', () => {
    meta.draft = { separate: true, git: true }
    const html = renderToStaticMarkup(createElement(SessionView, { onSettings: () => undefined, onMoveDraft: async () => false, onReconfigure: () => Promise.resolve() }))
    delete meta.draft
    expect(html).toContain('chat: Linear')
    expect(html).toContain('workspace: Linear')
    expect(html).not.toContain('New chat')
  })
})

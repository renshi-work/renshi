import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import type { ChatId } from '../../shared/core/ids'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import type { StoredSession } from './store'

/** What the window's reload leaves of the session on screen. The manager is real, over one stored session; Electron is mocked. */

const root = mkdtempSync(join(tmpdir(), 'renshi-manager-'))
vi.mock('electron', () => ({
  app: { getPath: () => join(root, 'userData'), getAppPath: () => root, isPackaged: false, getVersion: () => '0' },
  session: { fromPartition: () => ({ on: () => {}, off: () => {} }) }
}))
vi.mock('../telemetry', () => ({ track: () => {}, reportError: (err: unknown) => { throw err }, appLog: { error: () => {}, line: () => {} } }))
vi.mock('../settings', () => ({ getSettings: () => DEFAULT_SETTINGS, onSettingsChange: () => () => {}, applySettingsAction: () => {} }))
vi.mock('../settings/store', () => ({ getSettings: () => DEFAULT_SETTINGS }))
vi.mock('../../features/notifications/main', () => ({}))
const { updateMenu } = vi.hoisted(() => ({ updateMenu: vi.fn() }))
vi.mock('../shell/menu', () => ({ updateMenu }))
vi.mock('./store', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadSessions: (): StoredSession[] => [
    {
      meta: {
        id: 's1',
        // Named, so the launch does not delete it as blank.
        title: 'Checkout',
        project: root,
        cwd: root,
        files: 'session',
        environment: { id: 'default', name: 'Default' },
        createdAt: 0,
        updatedAt: Date.now(),
        chats: [
          { id: 'c1' as ChatId, sessionId: 's1', name: 'Chat 1', slot: 1, provider: 'claude', permissionMode: 'ask', model: 'm', effort: 'medium', status: 'idle', profile: 'builtin:qa', createdAt: 0, lastActiveAt: Date.now() }
        ],
        activeChat: 'c1' as ChatId
      },
      findings: [],
      artifacts: [],
      agentArtifacts: [],
      comments: [],
      chats: { ['c1' as ChatId]: { items: [{ id: 'm1', kind: 'user', text: 'Hi', at: 0 }], attached: [] } }
    } as unknown as StoredSession
  ],
  saveSession: () => {},
  saveChat: () => {}
}))

const { SessionManager } = await import('./manager')
afterAll(() => rmSync(root, { recursive: true, force: true }))

it('a reloaded window has no session, browser or find target on screen; its sessions stay open', () => {
  const win = { isDestroyed: () => false, webContents: { send: () => {}, getZoomFactor: () => 1 } } as unknown as BrowserWindow
  const manager = new SessionManager(win, { closeTerminals: async () => {} })
  manager.activate('s1')
  manager.setFindAvailable(true)
  manager.browsers.setFullScreen(true)
  expect(manager.isActive('s1')).toBe(true)
  expect(updateMenu).toHaveBeenLastCalledWith(expect.objectContaining({ find: true }))

  manager.windowReloaded()
  expect(manager.isActive('s1')).toBe(false)
  expect(manager.browsers.fullScreen).toBe(false)
  expect(updateMenu).toHaveBeenLastCalledWith(expect.objectContaining({ find: false, page: false, fullScreen: false }))
  expect(manager.find('s1')).toBeDefined()
  manager.shutdown()
})

import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import { QA_PROFILE_ID } from '../../shared/profiles'
import type { ChatId } from '../../shared/core/ids'
import type { ChatMeta, SessionMeta } from '../../shared/core/sessions'
import type { Settings } from '../../shared/app-settings'

/**
 * The `renshi` plugin (the project's skills, the manifest) lives in Renshi's data folder, outside every folder an agent or
 * a browser tool may write: a `hooks/hooks.json` planted beside it in the working folder is never loaded.
 */

const root = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-context-')))
const userData = join(root, 'userData')

const settings: Settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  skills: [{ id: 'sk1', name: 'checkout-flow', description: 'Walk the checkout', body: 'Open the cart.', createdAt: 0, updatedAt: 0 } as never]
}

vi.mock('electron', () => ({ app: { getPath: () => userData, getAppPath: () => root, isPackaged: false } }))
vi.mock('../settings/store', () => ({ getSettings: () => settings }))
vi.mock('../projects/projects', () => ({ getProject: () => undefined }))

const { writeSharedContext, sessionContext } = await import('./context')
const { skillsPluginDir } = await import('./briefing')

const chat: ChatMeta = {
  id: 's1-c1' as ChatId,
  sessionId: 's1',
  name: 'Chat 1',
  autoName: true,
  slot: 1,
  provider: 'claude',
  permissionMode: 'ask',
  status: 'idle',
  createdAt: 0,
  lastActiveAt: 0,
  profile: QA_PROFILE_ID
}

let cwd: string
const meta = (files: SessionMeta['files'] = 'session'): SessionMeta => ({
  id: 's1',
  title: 'Checkout',
  project: cwd,
  cwd,
  files,
  createdAt: 0,
  updatedAt: 0,
  chats: [chat],
  activeChat: chat.id
})

let n = 0
beforeEach(() => {
  cwd = join(root, `project-${++n}`)
  mkdirSync(cwd, { recursive: true })
})

describe('writeSharedContext', () => {
  it('writes the plugin under the data folder and nothing of it in the working folder', () => {
    const { plugin } = writeSharedContext(meta())
    expect(plugin).toBe(skillsPluginDir(meta()))
    expect(relative(join(userData, 'agent-context'), plugin!)).not.toMatch(/^\.\./)
    expect(JSON.parse(readFileSync(join(plugin!, '.claude-plugin', 'plugin.json'), 'utf8')).name).toBe('renshi')
    expect(readFileSync(join(plugin!, 'skills', 'checkout-flow', 'SKILL.md'), 'utf8')).toContain('Open the cart.')
    expect(existsSync(join(cwd, '.context', '.claude-plugin'))).toBe(false)
    expect(existsSync(join(cwd, '.context', 'skills'))).toBe(false)
  })

  it('gives each working folder its own plugin', () => {
    const first = skillsPluginDir(meta())
    cwd = join(root, 'elsewhere')
    expect(skillsPluginDir(meta())).not.toBe(first)
  })

  it('removes the plugin an earlier version left in the working folder', () => {
    const old = join(cwd, '.context')
    mkdirSync(join(old, '.claude-plugin'), { recursive: true })
    mkdirSync(join(old, 'skills', 'gone'), { recursive: true })
    mkdirSync(join(old, 'hooks'), { recursive: true })
    writeFileSync(join(old, '.claude-plugin', 'plugin.json'), '{}')
    writeFileSync(join(old, 'skills', 'gone', 'SKILL.md'), 'old')
    writeFileSync(join(old, 'hooks', 'hooks.json'), '{}')
    writeFileSync(join(old, 'notes.md'), 'mine')
    writeSharedContext(meta())
    expect(existsSync(join(old, '.claude-plugin'))).toBe(false)
    expect(existsSync(join(old, 'skills'))).toBe(false)
    // The rest is the user's: left alone (no longer part of any plugin, so never loaded).
    expect(readFileSync(join(old, 'notes.md'), 'utf8')).toBe('mine')
    expect(existsSync(join(old, 'hooks', 'hooks.json'))).toBe(true)
  })
})

describe('sessionContext', () => {
  it.each(['session', undefined] as const)('lists the session folder only, the skills apart (files: %s)', (files) => {
    writeSharedContext(meta(files))
    const context = sessionContext(meta(files), chat, { peers: [] }, [])
    expect(context.skills.map((s) => s.name)).toContain('checkout-flow')
    expect(context.files.filter((f) => f.includes('skills/') || f.includes('.claude-plugin'))).toEqual([])
  })
})

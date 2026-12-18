import type { AppsHost } from '../../features/apps/main'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import { NO_PROFILE_ID, QA_PROFILE_ID } from '../../shared/profiles'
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

const { writeSharedContext, writeChatBriefing, writeVariables, sessionContext } = await import('./context')
const { briefingOf, chatBriefing, skillsPluginDir } = await import('./briefing')
const { configureApps } = await import('../../features/apps/main')
/** The sessions building an app: the folder of its artifact. */
const building: Record<string, string> = {}
configureApps({ settings: () => settings, folderArtifacts: (id: string) => (building[id] ? ['app'] : []), artifactFolder: (id: string) => building[id] } as unknown as AppsHost)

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
  settings.env = []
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

  it('gives the skills of an app being built to its own session only, from a folder of its own', () => {
    const app = join(root, 'being-built')
    mkdirSync(join(app, 'skills', 'set-up'), { recursive: true })
    writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'testing', renshi: { name: 'Testing' } }))
    writeFileSync(join(app, 'skills', 'set-up', 'SKILL.md'), '---\nname: set-up\ndescription: Set up tests\n---\n\nRun {{mcp.default}}.\n')
    building.s1 = app
    try {
      const other = { ...meta(), id: 's2' }
      const [mine, theirs] = [writeSharedContext(meta()).plugin!, writeSharedContext(other).plugin!]
      expect(mine).not.toBe(theirs)
      const file = readFileSync(join(mine, 'skills', 'testing-set-up', 'SKILL.md'), 'utf8')
      expect(file).toContain('name: testing:set-up\n')
      expect(file).toContain('Run testing.')
      expect(readFileSync(join(mine, 'plain', 'skills', 'testing-set-up', 'SKILL.md'), 'utf8')).toContain('name: testing-set-up\n')
      expect(existsSync(join(theirs, 'skills', 'testing-set-up'))).toBe(false)
    } finally {
      delete building.s1
    }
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

describe('writeVariables', () => {
  it('writes env.md alone, without secret values, and and leaves the plugin as it was', () => {
    const { plugin } = writeSharedContext(meta())
    const skill = join(plugin!, 'skills', 'checkout-flow', 'SKILL.md')
    writeFileSync(skill, 'being read')
    settings.env = [{ key: 'TOKEN', value: 'shh' }]
    writeVariables(meta())
    const env = readFileSync(join(cwd, '.context', 'sessions', 's1', 'env.md'), 'utf8')
    expect(env).toContain('`TOKEN` (secret)')
    expect(env).not.toContain('shh')
    expect(readFileSync(skill, 'utf8')).toBe('being read')
  })
})

describe('writeChatBriefing', () => {
  const dir = () => join(cwd, '.context', 'sessions', 's1')

  it('writes the text given, none when empty, and drops the files of chats that are gone', () => {
    writeChatBriefing(meta(), chat, 'What it knows')
    writeFileSync(join(dir(), 'chat-7.md'), 'gone')
    writeFileSync(join(dir(), 'notes.md'), 'mine')
    expect(readFileSync(join(dir(), 'chat-1.md'), 'utf8')).toBe('What it knows')
    writeChatBriefing(meta(), chat, '')
    expect(['chat-1.md', 'chat-7.md', 'notes.md'].map((f) => existsSync(join(dir(), f)))).toEqual([false, false, true])
  })

  it('is not written with the shared files', () => {
    writeSharedContext(meta())
    expect(existsSync(join(dir(), 'chat-1.md'))).toBe(false)
  })
})

describe('sessionContext', () => {
  const now = (of = chat) => briefingOf(meta(), of, { peers: [] }, [])

  it('gives what the agent knows, not what is set since', () => {
    settings.env = [{ key: 'TOKEN', value: 'shh', description: 'The token' }]
    const known = now()
    const text = chatBriefing(meta(), chat, { peers: [] }, [])
    settings.env = []
    const pending = [{ label: 'Variables', detail: 'TOKEN' }]
    const context = sessionContext(meta(), chat, known, { started: true, pending })
    expect(context).toMatchObject({ briefing: text, started: true, pending })
    expect(context.variables.find((v) => v.key === 'TOKEN')).toEqual({ key: 'TOKEN', description: 'The token', secret: true, source: 'global' })
    expect(context.skills.find((s) => s.name === 'checkout-flow')).toEqual({ id: 'sk1', name: 'checkout-flow', description: 'Walk the checkout', invoke: '/renshi:checkout-flow', missing: [] })
    expect(context.files).toEqual([])
  })

  it('has no skills and none of the RENSHI_ variables with "No profile"', () => {
    settings.env = [{ key: 'TOKEN', value: 'shh' }]
    const bare = { ...chat, profile: NO_PROFILE_ID }
    const context = sessionContext(meta(), bare, now(bare), { started: false, pending: [] })
    expect(context.skills).toEqual([])
    expect(context.variables.map((v) => v.key)).toEqual(['TOKEN'])
  })

  it.each(['session', undefined] as const)('lists the session folder only, the skills apart (files: %s)', (files) => {
    writeSharedContext(meta(files))
    const context = sessionContext(meta(files), chat, now(), { started: false, pending: [] })
    expect(context.skills.map((s) => s.name)).toContain('checkout-flow')
    expect(context.files.filter((f) => f.includes('skills/') || f.includes('.claude-plugin'))).toEqual([])
  })
})

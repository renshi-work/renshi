import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type * as os from 'node:os'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { projectSkills, type AppSkill, type SkillSettings } from '../../features/skills/shared'
import { skillTelemetry } from '../../shared/telemetry'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir(), getVersion: () => '0.0.0' } }))
const root = mkdtempSync(join(tmpdir(), 'renshi-commands-'))
// The user's home folder, for `~/.agents/skills`.
vi.mock('node:os', async (original) => ({ ...(await original<typeof os>()), homedir: () => join(root, 'home') }))
const { listCommands } = await import('./commands')
const { configureCodexPlugins } = await import('../../features/codex-plugins/main')
afterAll(() => rmSync(root, { recursive: true, force: true }))

const skill = (name: string, rest: Partial<AppSkill> = {}): AppSkill => ({ id: name, name, description: `About ${name}`, body: '', projects: [], parameters: [], ...rest })
const settings: SkillSettings = {
  skills: [skill('log-in')],
  disabledSkills: [],
  projects: {},
  appSkills: [skill('testing:set-up', { id: 'app:i1:set-up', app: { id: 'i1', name: 'Testing', icon: 'data:icon' } })],
  chatgptSkills: []
}

describe('the "/" menu', () => {
  it("shows an app's skill once, with its colon and its app, whatever name the agent lists it under", async () => {
    expect(projectSkills(settings, 'shop').map((s) => s.name)).toContain('testing:set-up')
    const live = ['renshi:testing-set-up', 'renshi:testing:set-up', 'compact'].map((name) => ({ name, kind: 'command' as const, source: 'builtin' as const }))
    const commands = await listCommands('claude', root, 'shop', { CLAUDE_CONFIG_DIR: root }, live, settings)
    const ours = commands.filter((c) => c.name.includes('set-up') && c.name.includes('testing'))
    expect(ours).toEqual([expect.objectContaining({ name: 'renshi:testing:set-up', insert: '/renshi:testing:set-up ', app: { name: 'Testing', icon: 'data:icon' } })])
    expect(commands.find((c) => c.name === 'renshi:log-in')?.app).toBeUndefined()
    expect(commands.some((c) => c.name === 'compact')).toBe(true)
  })

  it('has none of them for a chat with "No profile"', async () => {
    const commands = await listCommands('claude', root, 'shop', { CLAUDE_CONFIG_DIR: root })
    expect(commands.filter((c) => c.name.startsWith('renshi:'))).toEqual([])
  })
})

/** A SKILL.md at `<dir>/<name>`. */
function skillAt(dir: string, name: string) {
  mkdirSync(join(dir, name), { recursive: true })
  writeFileSync(join(dir, name, 'SKILL.md'), `---\nname: ${name}\ndescription: About ${name}\n---\nDo it.`)
}

describe('the "/" menu of a Codex chat', () => {
  const codexHome = join(root, 'codex')
  const project = join(root, 'shop')
  const kit = join(root, 'plugins', 'kit')
  const notion = join(codexHome, 'plugins', 'cache', 'openai-curated-remote', 'notion', '3.0.9')
  skillAt(join(codexHome, 'skills'), 'mine')
  skillAt(join(codexHome, 'skills', '.system'), 'imagegen')
  skillAt(join(root, 'home', '.agents', 'skills'), 'everywhere')
  mkdirSync(join(project, '.git'), { recursive: true })
  skillAt(join(project, '.agents', 'skills'), 'shop-rules')
  skillAt(join(kit, 'skills'), 'build')
  writeFileSync(join(kit, 'icon.svg'), '<svg/>')
  skillAt(join(notion, 'skills'), 'notion-setup')
  skillAt(join(codexHome, 'plugins', 'cache', 'openai-bundled', 'browser', '1', 'skills'), 'drive')
  writeFileSync(
    join(codexHome, 'config.toml'),
    '[plugins."notion@openai-curated-remote"]\nenabled = true\n\n[plugins."browser@openai-bundled"]\nenabled = true\n'
  )
  const env = { CODEX_HOME: codexHome }
  // The skills on the computer: Codex's home (its `.system` ones too), `~/.agents/skills`, the project's `.agents/skills`.
  const local = ['everywhere', 'imagegen', 'mine', 'shop-rules']

  afterEach(() => configureCodexPlugins(undefined))

  it("lists the plugins Codex has on, ChatGPT's too, as Codex names their skills, with the plugin's name and icon", async () => {
    const plugins = [
      { id: 'kit@acme', name: 'kit', installed: true, enabled: true, source: { type: 'local', path: kit }, interface: { displayName: 'Kit', composerIcon: join(kit, 'icon.svg') } },
      { id: 'notion@openai-curated-remote', name: 'notion', installed: true, enabled: true, localVersion: '3.0.9', source: { type: 'remote' }, interface: { displayName: 'Notion' } }
    ]
    configureCodexPlugins({
      fingerprint: () => 'f',
      open: async () => ({
        request: async <T,>() => ({ marketplaces: [{ name: 'acme', plugins: [plugins[0]] }, { name: 'openai-curated-remote', plugins: [plugins[1]] }] }) as T,
        notification: () => Promise.reject(new Error('none')),
        close: () => {}
      })
    })
    const commands = await listCommands('codex', join(project, 'src'), project, env)
    expect(commands.map((c) => c.name)).toEqual([...local, 'kit:build', 'notion:notion-setup'].sort((a, b) => a.localeCompare(b)))
    expect(commands.find((c) => c.name === 'kit:build')).toMatchObject({ insert: '$kit:build ', source: 'plugin', app: { name: 'Kit', icon: expect.stringMatching(/^data:image\/svg\+xml;base64,/) } })
    expect(commands.find((c) => c.name === 'notion:notion-setup')?.app).toEqual({ name: 'Notion' })
    expect(commands.find((c) => c.name === 'mine')?.app).toBeUndefined()
  })

  it("reads config.toml when Codex's list cannot be read, never the browser plugins", async () => {
    const commands = await listCommands('codex', join(project, 'other'), project, env)
    expect(commands.map((c) => c.name)).toEqual([...local, 'notion:notion-setup'].sort((a, b) => a.localeCompare(b)))
    expect(commands.every((c) => !c.app)).toBe(true)
  })
})

describe('skillTelemetry', () => {
  const named = (text: string) => skillTelemetry(text, '/', settings)
  it("never names the user's skills nor an app's", () => {
    expect(named('/renshi:testing:set-up the basket')).toBe('app')
    expect(named('/renshi:log-in')).toBe('custom')
    expect(named('/renshi:build-app a board')).toBe('build-app')
    expect(named('/plugin:theirs')).toBe('other')
    expect(named('Set up the tests')).toBeUndefined()
  })
})

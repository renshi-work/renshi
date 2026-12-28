import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { projectSkills, type AppSkill, type SkillSettings } from '../../features/skills/shared'
import { skillTelemetry } from '../../shared/telemetry'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir(), getVersion: () => '0.0.0' } }))
const { listCommands } = await import('./commands')

const root = mkdtempSync(join(tmpdir(), 'renshi-commands-'))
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

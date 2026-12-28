import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppInstallation, AppsSettingsPart } from '../shared'
import type { AppSkill } from '../../skills/shared'

const root = mkdtempSync(join(tmpdir(), 'renshi-app-skills-'))
process.env.RENSHI_APPS_DIR = join(root, 'apps')
vi.mock('./electron', () => ({ userData: () => root, includedAppsDir: () => join(root, 'included') }))

const state = { settings: {} as AppsSettingsPart, own: [] as AppSkill[], artifacts: {} as Record<string, string[]>, projects: [] as { path: string; name: string; git: boolean }[] }
const { configureApps } = await import('./host')
const { appSettingsPatch } = await import('./settings')
configureApps({
  settings: () => state.settings,
  apply: (action: Parameters<typeof appSettingsPatch>[1]) => (state.settings = { ...state.settings, ...appSettingsPatch(state.settings, action) }),
  skills: () => ({ skills: state.own }),
  folderArtifacts: (sessionId: string) => state.artifacts[sessionId] ?? [],
  artifactFolder: (sessionId: string, id: string) => join(root, 'sessions', sessionId, id),
  ownPorts: () => [],
  sessions: () => [],
  projects: () => state.projects
} as unknown as Parameters<typeof configureApps>[0])
const { appProjects, appSkills, hasPreviewSkills, installNameProblem, noteAppSkills, readAppSkills, skillLines, sourceSkills } = await import('./skills')

afterAll(() => rmSync(root, { recursive: true, force: true }))

const write = (file: string, text: string | Buffer) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}
const skillFile = (name: string, body = 'Do it.', description = `When to ${name}`) => `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`
/** An app's folder with these skills. */
function app(dir: string, name: string, skills: string[]) {
  rmSync(dir, { recursive: true, force: true })
  write(join(dir, 'package.json'), JSON.stringify({ name, renshi: { name } }))
  for (const skill of skills) write(join(dir, 'skills', skill, 'SKILL.md'), skillFile(skill))
  return dir
}
const appFolder = (slug: string) => join(root, 'apps', 'you', slug)
const installed = (id: string, name: string, slug: string, over: Partial<AppInstallation> = {}): AppInstallation => ({ id, app: `you/${slug}`, name, createdAt: 1, updatedAt: Date.now() + 60_000, views: [], ...over })
const names = (skills: AppSkill[]) => skills.map((s) => s.name)

beforeEach(() => {
  state.settings = { apps: [], appRepositories: [], viewOrder: [], notifications: { apps: {}, views: [] } } as unknown as AppsSettingsPart
  state.own = []
  state.artifacts = {}
  state.projects = []
})

describe('appProjects', () => {
  it('gives an app every project there is, and one living in sessions only those with its views', () => {
    state.projects = ['/a', '/b', '/c'].map((path) => ({ path, name: path.slice(1), git: true }))
    app(appFolder('everywhere'), 'Everywhere', [])
    const sessionsOnly = app(appFolder('tabs'), 'Tabs', [])
    write(join(sessionsOnly, 'package.json'), JSON.stringify({ name: 'Tabs', renshi: { name: 'Tabs', places: ['sessions'] } }))
    state.settings = {
      ...state.settings,
      apps: [
        installed('i1', 'Everywhere', 'everywhere'),
        installed('i2', 'Tabs', 'tabs', { views: [{ id: 'v1', name: 'Tab', place: 'sessions', path: '/', projects: ['/a', '/c', '/gone'] }] }),
        installed('i3', 'Tabs 2', 'tabs')
      ]
    }
    expect(appProjects()).toEqual({ i1: ['/a', '/b', '/c'], i2: ['/a', '/c'], i3: [] })
  })
})

describe('readAppSkills', () => {
  const dir = join(root, 'read')
  beforeEach(() => rmSync(dir, { recursive: true, force: true }))

  it('reads each skill with the text files beside it', () => {
    app(dir, 'Testing', ['set-up'])
    write(join(dir, 'skills/set-up/references/config.md'), '# Config')
    write(join(dir, 'skills/set-up/.DS_Store'), Buffer.from([0, 1]))
    expect(readAppSkills(dir)).toEqual({ skills: [{ name: 'set-up', description: 'When to set-up', body: 'Do it.', files: { 'references/config.md': '# Config' } }], problems: [] })
  })

  it('has none without a skills folder', () => {
    app(dir, 'Testing', [])
    expect(readAppSkills(dir)).toEqual({ skills: [], problems: [] })
  })

  it('says what is wrong, skill by skill, and keeps the others', () => {
    app(dir, 'Testing', ['good', 'renamed'])
    write(join(dir, 'skills/renamed/SKILL.md'), skillFile('other'))
    write(join(dir, 'skills/Bad_Name/SKILL.md'), skillFile('Bad_Name'))
    write(join(dir, 'skills/empty/notes.md'), 'x')
    write(join(dir, 'skills/silent/SKILL.md'), '---\nname: silent\n---\n\nDo it.')
    write(join(dir, 'skills/long/SKILL.md'), skillFile('long', 'Do it.', 'x'.repeat(1025)))
    write(join(dir, 'skills/picture/SKILL.md'), skillFile('picture'))
    write(join(dir, 'skills/picture/a.png'), Buffer.from([0x89, 0x50, 0, 1]))
    write(join(dir, 'skills/big/SKILL.md'), skillFile('big', 'x'.repeat(257 * 1024)))
    write(join(dir, 'skills/loose.md'), 'x')
    const { skills, problems } = readAppSkills(dir)
    expect(skills.map((s) => s.name)).toEqual(['good'])
    const said = problems.join('\n')
    for (const part of ['renamed/SKILL.md starts with', 'skills/Bad_Name: a skill', 'skills/empty has no SKILL.md', 'silent/SKILL.md has no "description"', 'longer than 1024', 'a.png is not a text file', 'larger than 256 KB', 'skills/loose.md is not a skill'])
      expect(said).toContain(part)
    expect(problems).toHaveLength(8)
  })

  it('reads nothing through a link', () => {
    app(dir, 'Testing', ['set-up'])
    write(join(root, 'secret.md'), 'secret')
    symlinkSync(join(root, 'secret.md'), join(dir, 'skills/set-up/secret.md'))
    expect(readAppSkills(dir).problems).toEqual(['skills/set-up/secret.md is a link: put the file itself there.'])
    rmSync(join(dir, 'skills'), { recursive: true })
    app(join(root, 'elsewhere'), 'Other', ['set-up'])
    symlinkSync(join(root, 'elsewhere/skills'), join(dir, 'skills'))
    expect(readAppSkills(dir)).toEqual({ skills: [], problems: ['skills is not a folder of the app.'] })
  })
})

describe('appSkills', () => {
  it("names them after the installation's short name, two installations apart", () => {
    app(appFolder('linear'), 'Linear', ['triage'])
    state.settings.apps = [installed('a', 'Linear', 'linear'), installed('b', 'Renamed since', 'linear', { slug: 'linear-globex' })]
    expect(appSkills()).toMatchObject([
      { id: 'app:a:triage', name: 'linear:triage', app: { id: 'a', name: 'Linear' } },
      { id: 'app:b:triage', name: 'linear-globex:triage', app: { id: 'b', name: 'Renamed since' } }
    ])
  })

  it('a skill an update brings never goes before one that was there', () => {
    app(appFolder('linear'), 'Linear', ['triage'])
    app(appFolder('globex'), 'Linear Globex', ['triage'])
    state.settings.apps = [installed('a', 'Linear', 'linear'), installed('b', 'Linear Globex', 'globex')]
    noteAppSkills()
    expect(Object.keys(state.settings.apps[0]!.skillsSince!)).toEqual(['triage'])
    vi.useFakeTimers({ now: Date.now() + 1000 })
    app(appFolder('linear'), 'Linear', ['globex-triage', 'triage'])
    noteAppSkills()
    vi.useRealTimers()
    expect(names(appSkills())).toEqual(['linear:triage', 'linear-globex:triage', 'linear:globex-triage'])
    const { skills } = sourceSkills({ kind: 'installation', installationId: 'a' })
    expect(skills.map((s) => [s.name, s.left])).toEqual([
      ['linear:globex-triage', "Left out: the agents would take it for Linear Globex's linear-globex:triage, which was there first."],
      ['linear:triage', undefined]
    ])
    // One that is gone is forgotten.
    app(appFolder('linear'), 'Linear', [])
    noteAppSkills()
    expect(state.settings.apps[0]).not.toHaveProperty('skillsSince')
  })

  it("an app being built gives its skills to its session, its installation's older ones aside once it changed", () => {
    app(appFolder('testing'), 'Testing', ['set-up', 'old'])
    const preview = app(join(root, 'sessions/s1/a1'), 'Testing', ['set-up', 'new'])
    state.artifacts = { s1: ['a1', 'notes'] }
    expect(names(appSkills('s1'))).toEqual(['testing:new', 'testing:set-up'])
    expect(appSkills('s1')[0]!.id).toBe('app:artifact:s1:a1:new')
    expect(hasPreviewSkills('s1')).toBe(true)
    expect(appSkills('s2')).toEqual([])
    expect(appSkills()).toEqual([])
    // Installed from it, then changed.
    state.settings.apps = [installed('t', 'Testing', 'testing', { builtIn: { sessionId: 's1', artifactId: 'a1' }, updatedAt: Date.now() - 5000 })]
    expect(appSkills('s1').map((s) => s.id)).toEqual(['app:t:new', 'app:t:set-up'])
    expect(names(appSkills('s2'))).toEqual(['testing:old', 'testing:set-up'])
    // Updated since: the installed ones again.
    state.settings.apps[0]!.updatedAt = Date.now() + 5000
    utimesSync(preview, new Date(), new Date())
    expect(names(appSkills('s1'))).toEqual(['testing:old', 'testing:set-up'])
    expect(hasPreviewSkills('s1')).toBe(false)
  })
})

describe('installNameProblem', () => {
  it('refuses a short name that is taken, or that would mix up two skills', () => {
    const dir = app(appFolder('linear'), 'Linear', ['triage', 'globex-triage'])
    expect(installNameProblem('Linear', dir)).toBeUndefined()
    state.settings.apps = [installed('a', 'Linear', 'linear')]
    expect(installNameProblem('LINEAR!', dir)).toBe('Linear is already installed. Choose another name.')
    expect(installNameProblem('Linear Globex', dir)).toContain('would take its skill linear-globex:triage for Linear’s linear:globex-triage')
    expect(installNameProblem('Linear Acme', dir)).toBeUndefined()
    const build = app(appFolder('build'), 'Build', ['app'])
    expect(installNameProblem('Build', build)).toContain('Renshi’s build-app')
  })

  it("lets the user's copy of a skill replace it, not another of their skills", () => {
    const dir = app(appFolder('testing'), 'Testing', ['set-up'])
    const own = (name: string): AppSkill => ({ id: 'own', name, description: 'd', body: 'b' })
    state.own = [own('testing:set-up')]
    expect(installNameProblem('Testing', dir)).toBeUndefined()
    state.own = [own('testing-set-up')]
    expect(installNameProblem('Testing', dir)).toContain('your testing-set-up')
  })

  it('refuses a name too long for a skill', () => {
    const dir = app(appFolder('long'), 'Long', ['a-skill-with-quite-a-long-name-of-its-own'])
    expect(installNameProblem('A name that takes forty characters to say', dir)).toContain('too long for its skill')
  })
})

describe('skillLines', () => {
  it("tells the agent which skills its session's chats get, and what to fix", () => {
    const dir = app(join(root, 'sessions/s3/a1'), 'Build', ['app', 'tidy'])
    write(join(dir, 'skills/broken/SKILL.md'), 'no front matter')
    state.artifacts = { s3: ['a1'] }
    const lines = skillLines({ kind: 'artifact', sessionId: 's3', artifactId: 'a1' }).join('\n')
    expect(lines).toContain('Skills to fix')
    expect(lines).toContain('The skill build:app: Left out')
    expect(lines).toContain('Skills: build:tidy.')
  })
})

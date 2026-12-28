import { describe, expect, it } from 'vitest'
import { GENERAL_PROFILE_ID, NO_PROFILE_ID, QA_PROFILE_ID, STARTER_PROFILES } from '../../../shared/profiles'
import type { Project } from '../../../shared/core/projects'
import { projectLocation, setupProfile, setupSessionRequest, type SetupSettings } from './project-setup'

const project: Project = { path: '/Users/ada/shop', name: 'shop', addedAt: 0, git: true }

const settings = (over: Partial<SetupSettings> = {}): SetupSettings => ({
  profiles: STARTER_PROFILES,
  defaultProfile: QA_PROFILE_ID,
  skills: [],
  disabledSkills: [],
  projects: {},
  ...over
})

const claude = { provider: 'claude' as const, model: 'claude-opus-5-5', effort: 'medium', fast: false }

describe('setupProfile', () => {
  it('runs with the default profile', () => {
    expect(setupProfile(settings({ defaultProfile: GENERAL_PROFILE_ID }))).toBe(GENERAL_PROFILE_ID)
  })

  it('never with "No profile": QA instead, else the first profile', () => {
    expect(setupProfile(settings({ defaultProfile: NO_PROFILE_ID }))).toBe(QA_PROFILE_ID)
    const others = STARTER_PROFILES.filter((p) => p.id !== QA_PROFILE_ID)
    expect(setupProfile(settings({ profiles: others, defaultProfile: NO_PROFILE_ID }))).toBe(others[0].id)
  })
})

describe('setupSessionRequest', () => {
  it('starts "Set up ‹project›" with the set-up-project skill in the agent\'s syntax', () => {
    const request = setupSessionRequest(project, claude, settings())
    expect(request).toMatchObject({ project: project.path, title: 'Set up shop', provider: 'claude', profile: QA_PROFILE_ID })
    expect(request.prompt).toBe('/renshi:set-up-project Set up this project in Renshi.')
    expect(setupSessionRequest(project, { ...claude, provider: 'codex' }, settings()).prompt).toBe('$set-up-project Set up this project in Renshi.')
  })

  it('asks in words when the skill is switched off', () => {
    const request = setupSessionRequest(project, claude, settings({ disabledSkills: ['builtin:set-up-project'] }))
    expect(request.prompt).toBe('Set up this project in Renshi.')
  })

  it('asks in words when the skill is on Selected projects that leave this one out (a project added later)', () => {
    const request = setupSessionRequest(project, claude, settings({ skillProjects: { 'builtin:set-up-project': { all: false, projects: ['/other'] } } }))
    expect(request.prompt).toBe('Set up this project in Renshi.')
    expect(setupSessionRequest(project, claude, settings({ skillProjects: { 'builtin:set-up-project': { all: false, projects: [project.path] } } })).prompt).toContain('/renshi:set-up-project')
  })
})

describe('projectLocation', () => {
  it('a folder under home reads with ~', () => {
    expect(projectLocation(project, '/Users/ada')).toBe('~/shop')
    expect(projectLocation(project)).toBe('/Users/ada/shop')
  })
})

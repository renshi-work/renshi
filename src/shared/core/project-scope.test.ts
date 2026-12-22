import { describe, expect, it } from 'vitest'
import { NO_PROJECT } from './no-project'
import { ALL_PROJECTS, inScope, withAll, withProject } from './project-scope'

const current = ['/a', '/b', '/c']

describe('inScope', () => {
  it('takes no scope for All projects', () => {
    expect(inScope(undefined, '/a')).toBe(true)
    expect(inScope(undefined, NO_PROJECT)).toBe(true)
  })

  it('is every project under All, the kept selection aside', () => {
    expect(inScope({ all: true, projects: ['/b'] }, '/a')).toBe(true)
  })

  it('is only the selected ones under Selected, none included', () => {
    expect(inScope({ all: false, projects: ['/a'] }, '/a')).toBe(true)
    expect(inScope({ all: false, projects: ['/a'] }, '/b')).toBe(false)
    expect(inScope({ all: false, projects: [] }, '/a')).toBe(false)
  })

  it('gives No project only under All projects', () => {
    expect(inScope(ALL_PROJECTS, NO_PROJECT)).toBe(true)
    expect(inScope({ all: false, projects: [NO_PROJECT] }, NO_PROJECT)).toBe(false)
  })
})

describe('withAll', () => {
  it('selects every current project the first time, so nothing changes', () => {
    expect(withAll(undefined, false, current)).toEqual({ all: false, projects: current })
    expect(withAll(ALL_PROJECTS, false, current)).toEqual({ all: false, projects: current })
  })

  it('keeps the selection under All and brings it back', () => {
    const all = withAll({ all: false, projects: ['/b'] }, true, current)
    expect(all).toEqual({ all: true, projects: ['/b'] })
    expect(withAll(all, false, current)).toEqual({ all: false, projects: ['/b'] })
  })

  it('keeps a removed project still selected', () => {
    expect(withAll({ all: true, projects: ['/gone'] }, false, current)).toEqual({ all: false, projects: ['/gone'] })
  })
})

describe('withProject', () => {
  it('off under All keeps every other current project', () => {
    expect(withProject(undefined, '/b', false, current)).toEqual({ all: false, projects: ['/a', '/c'] })
    expect(withProject({ all: true, projects: ['/a'] }, '/b', false, current)).toEqual({ all: false, projects: ['/a', '/c'] })
  })

  it('on under All changes nothing', () => {
    expect(withProject(ALL_PROJECTS, '/b', true, current)).toEqual(ALL_PROJECTS)
  })

  it('adds and takes out under Selected, never twice', () => {
    const one = withProject({ all: false, projects: ['/a'] }, '/c', true, current)
    expect(one).toEqual({ all: false, projects: ['/a', '/c'] })
    expect(withProject(one, '/a', true, current)).toEqual(one)
    expect(withProject(one, '/a', false, current)).toEqual({ all: false, projects: ['/c'] })
  })

  it('takes out a removed project', () => {
    expect(withProject({ all: false, projects: ['/a', '/gone'] }, '/gone', false, current)).toEqual({ all: false, projects: ['/a'] })
  })
})

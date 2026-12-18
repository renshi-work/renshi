import { describe, expect, it } from 'vitest'
import { NO_PROJECT } from '../../../shared/core/no-project'
import { DEFAULT_TRACING } from './tools'
import { isTraced } from './traced'
import type { TracingSettings, TracingSettingsPart } from './types'

const part = (tracing: Partial<TracingSettings>, projects: TracingSettingsPart['projects'] = {}): TracingSettingsPart => ({
  tracing: { ...DEFAULT_TRACING, ...tracing },
  projects
})

describe('isTraced', () => {
  const projects = { '/on': { traced: true }, '/off': { traced: false }, '/unset': {} }

  it('is never true while Send traces is off or the tool is not set up', () => {
    for (const scope of ['all', 'selected'] as const) {
      for (const project of ['/on', '/off', '/unset', '/unknown', NO_PROJECT]) {
        expect(isTraced(part({ enabled: false, scope }, projects), project, true)).toBe(false)
        expect(isTraced(part({ enabled: true, scope }, projects), project, false)).toBe(false)
      }
    }
  })

  it('traces every project and No project under All projects, whatever their switch', () => {
    for (const project of ['/on', '/off', '/unset', '/unknown', NO_PROJECT]) expect(isTraced(part({ enabled: true, scope: 'all' }, projects), project, true)).toBe(true)
  })

  it('traces only the projects switched on under Selected projects, never No project', () => {
    const settings = part({ enabled: true, scope: 'selected' }, projects)
    expect(isTraced(settings, '/on', true)).toBe(true)
    expect(isTraced(settings, '/off', true)).toBe(false)
    expect(isTraced(settings, '/unset', true)).toBe(false)
    expect(isTraced(settings, '/unknown', true)).toBe(false)
    expect(isTraced(settings, NO_PROJECT, true)).toBe(false)
  })
})

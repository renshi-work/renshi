import { describe, expect, it } from 'vitest'
import { toolLabel, toolSummary } from './tool-labels'

describe('the routine tools', () => {
  it('read in plain words, with the routine by its name and never by its id', () => {
    expect(toolLabel('mcp__settings__run_routine')).toBe('Run a routine now')
    expect(toolLabel('mcp__settings__set_bookmark')).toBe('settings: set bookmark')
    expect(toolSummary('mcp__settings__create_routine', { name: 'Tickets', message: 'm' })).toBe('Tickets')
    expect(toolSummary('mcp__settings__change_routine', { routine: 'Tickets', name: 'Other' })).toBe('Tickets')
    expect(toolSummary('mcp__settings__read_routine', { routine: '4f2c1c9e-8f0a-4a53-9e0e-0d6f0b1b2c3d' })).toBe('')
    expect(toolSummary('mcp__settings__list_routines', { project: 'this' })).toBe('')
  })
})

import { describe, expect, it } from 'vitest'
import { tabNames, toolLabel, toolSummary, toolTitle } from './tool-labels'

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

describe('the tabs of a result’s frame', () => {
  it('name a tool by its title, else its name in words', () => {
    expect(toolTitle('mcp__mail_mail__draft_replies', 'Draft replies')).toBe('Draft replies')
    expect(toolTitle('mcp__mail_mail__search_mail')).toBe('Search mail')
    expect(toolTitle('mcp__claude_ai_Mobbin__search_screens', ' ')).toBe('Search screens')
    expect(toolTitle('browser_navigate')).toBe('Navigate')
  })

  it('name each call by its tool, and two of one tool by what the agent asked', () => {
    const search = { name: 'mcp__mail_mail__search_mail', input: { query: 'from:rui' }, page: { title: 'Search mail' } }
    const review = (title: string) => ({ name: 'mcp__mail_mail__draft_replies', input: { title, replies: [] }, page: { title: 'Draft replies' } })
    expect(tabNames([search, review('Reply to Rui')])).toEqual(['Search mail', 'Draft replies'])
    expect(tabNames([search, review('Reply to Rui'), review('Reply to Dana')])).toEqual(['Search mail', 'Reply to Rui', 'Reply to Dana'])
    // Nothing to tell them apart by: the tool's name stays.
    expect(tabNames([{ name: 'mcp__charts__show', input: {} }, { name: 'mcp__charts__show', input: {} }])).toEqual(['Show', 'Show'])
  })
})

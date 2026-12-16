import { describe, expect, it } from 'vitest'
import type { LinearLabelGroup } from '../shared'
import { addNote, batchStatus, buildPrompt, buildTicket, EMPTY_STATE, nextBatch, notesOf, parseState, setTicket, toggleLabel } from './feedback-notes'

const screen = { key: 'session:1', label: 'Session view', details: 'session id 1' }
const note = (id: string, feedback: string, more: object = {}) => ({ id, screen, context: 'dark theme', feedback, ...more })
const target = { selector: '#composer', tag: 'div', text: 'Send', components: [{ name: 'App', file: 'src/App.tsx' }, { name: 'Composer' }] }

const oneNote = addNote(EMPTY_STATE, note('a', 'Too much space\nunder the pickers', { target, screenshot: '/repo/.dev-feedback/a.png' }), 'batch')
const twoNotes = addNote(oneNote, note('b', 'Cut off'), 'unused')
const [batch] = twoNotes.batches
if (!batch) throw new Error('no batch')

describe('buildTicket', () => {
  it('is named after the first line of the first note, and says how many more there are', () => {
    expect(buildTicket(batch, notesOf(oneNote, 'batch')).title).toBe('Too much space')
    expect(buildTicket(batch, notesOf(twoNotes, 'batch')).title).toBe('Too much space (+1 note)')
    expect(buildTicket(batch, [...notesOf(twoNotes, 'batch'), { ...note('c', 'x'), batchId: 'batch' }]).title).toBe('Too much space (+2 notes)')
  })

  it('carries each note with its place in the code and its screenshot, under the batch’s own id', () => {
    const ticket = buildTicket(batch, notesOf(twoNotes, 'batch'))
    expect(ticket.id).toBe('batch')
    expect(ticket.notes).toEqual([
      {
        feedback: 'Too much space\nunder the pickers',
        details: ['Screen: Session view', 'session id 1', 'Component: App › Composer', 'Files: src/App.tsx (App)', 'Element: <div> "Send"', 'Selector: #composer', 'Context: dark theme'],
        screenshot: '/repo/.dev-feedback/a.png'
      },
      { feedback: 'Cut off', details: ['Screen: Session view', 'session id 1', 'Element: the whole screen', 'Context: dark theme'] }
    ])
  })
})

describe('buildPrompt', () => {
  it('keeps each note with the lines under it', () => {
    expect(buildPrompt(batch, notesOf(oneNote, 'batch'))).toContain(
      [
        '1. Too much space',
        '   under the pickers',
        '   Component: App › Composer',
        '   Files: src/App.tsx (App)',
        '   Element: <div> "Send"',
        '   Selector: #composer',
        '   Context: dark theme',
        '   Screenshot: /repo/.dev-feedback/a.png'
      ].join('\n')
    )
  })
})

describe('setTicket', () => {
  it('marks the batch sent, survives a reload, and leaves new notes to the next batch', () => {
    const issue = { identifier: 'DUC-1', url: 'https://linear.app/x/issue/DUC-1' }
    const pushed = parseState(JSON.stringify(setTicket(twoNotes, 'batch', issue, '2026-12-16T10:00:00Z')))
    expect(pushed.batches).toEqual([{ id: 'batch', number: 1, sentAt: '2026-12-16T10:00:00Z', ticket: issue }])
    expect(batchStatus(pushed.batches[0]!, notesOf(pushed, 'batch'))).toBe('sent')
    expect(nextBatch(pushed, 'next')).toEqual({ id: 'next', number: 2 })
  })
})

describe('toggleLabel', () => {
  const one = (id: string) => ({ id, name: id, color: '#000' })
  const groups: LinearLabelGroup[] = [
    { id: 'type', name: 'Type', single: true, labels: [one('bug'), one('feature')] },
    { id: 'none', single: false, labels: [one('idea'), one('later')] }
  ]

  it('replaces the label of a pick-one group, adds the others, and takes one out again', () => {
    expect(toggleLabel(groups, ['bug', 'idea'], 'feature')).toEqual(['idea', 'feature'])
    expect(toggleLabel(groups, ['bug', 'idea'], 'later')).toEqual(['bug', 'idea', 'later'])
    expect(toggleLabel(groups, ['bug', 'idea'], 'bug')).toEqual(['idea'])
  })
})

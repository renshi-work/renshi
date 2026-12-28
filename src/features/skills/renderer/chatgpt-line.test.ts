import { describe, expect, it } from 'vitest'
import type { AppSkill, ChatgptSkillsView } from '../shared'
import { chatgptLine, readWhen } from './chatgpt-line'

const now = new Date(2026, 11, 28, 17, 30).getTime()
const minutes = (n: number) => now - n * 60_000
const skill: AppSkill = { id: 'chatgpt:s1', name: 'odoo-guidelines', description: 'd', body: 'b', chatgpt: { id: 's1', version: '1' } }
const line = (status: ChatgptSkillsView['status'], skills = [skill]) => chatgptLine({ status, skills }, now)

describe('the ChatGPT skills line', () => {
  it('says when the copy was read, like the rest of the app', () => {
    expect(readWhen(now - 10_000, now)).toBe('just now')
    expect(readWhen(minutes(4), now)).toBe('4 min ago')
    expect(readWhen(new Date(2026, 11, 28, 9, 5).getTime(), now)).toMatch(/^at \S/)
    expect(readWhen(new Date(2026, 11, 27, 17, 2).getTime(), now)).toBe('yesterday')
    expect(readWhen(new Date(2026, 10, 18, 12, 0).getTime(), now)).toMatch(/^on \S/)
  })

  it('has its words, its mark and its button in each state', () => {
    expect(line({ state: 'read', readAt: minutes(4) })).toEqual({ mark: 'chatgpt', text: 'ChatGPT skills read 4 min ago.', action: 'Refresh' })
    expect(line({ state: 'read', readAt: minutes(2) }, [])).toEqual({ mark: 'chatgpt', text: 'Your ChatGPT account has no skills yet. Checked 2 min ago.', action: 'Refresh' })
    expect(line({ state: 'reading', readAt: minutes(30) })).toEqual({ mark: 'spinner', text: 'Reading your ChatGPT skills…' })
    expect(line({ state: 'reading' }, [])).toEqual({ mark: 'spinner', text: 'Reading your ChatGPT skills…' })
    expect(line({ state: 'failed', readAt: new Date(2026, 11, 27, 17, 2).getTime() })).toEqual({
      mark: 'warning',
      text: 'ChatGPT’s skills could not be read. These are the ones read yesterday.',
      action: 'Try again'
    })
    expect(line({ state: 'failed' }, [])).toEqual({ mark: 'warning', text: 'ChatGPT’s skills could not be read.', action: 'Try again' })
    expect(line({ state: 'signed-out' }, [])).toEqual({ mark: 'chatgpt-muted', text: 'Sign in to Codex with ChatGPT to get your ChatGPT skills here.', action: 'Open Agents' })
  })
})

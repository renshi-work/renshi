import { describe, expect, it } from 'vitest'
import type { EnvVar, ProjectSettings } from '../../../shared/core/projects'
import { settingsLink } from '../../../shared/core/settings-links'
import type { VariableScope } from '../../../shared/variables'
import type { TranscriptItem } from '../../../shared/core/transcript'
import { askOf, askedVariables, dialogTitle, firstField, formState, variableId, variableRows, withEntered, type Ask, type AskedRow, type Drafts, type VariableLink } from './asked-variables'

const P = '/work/shop'
const link = (key: string, scope: VariableScope = 'env:staging'): VariableLink => ({ kind: 'variable', key, scope })
const chip = (key: string, scope?: VariableScope) => `[${key}](${settingsLink(link(key, scope))})`
const v = (key: string, value: string, secret = true, description = ''): EnvVar => ({ key, value, secret, description })

const settings = (staging: EnvVar[], { prod = [], shared = [], global = [] }: { prod?: EnvVar[]; shared?: EnvVar[]; global?: EnvVar[] } = {}) => ({
  env: global,
  projects: {
    [P]: {
      env: shared,
      environments: [
        { id: 'staging', name: 'Staging', env: staging },
        { id: 'prod', name: 'Production', env: prod }
      ]
    } as ProjectSettings
  }
})
const idle = { latest: true, running: false }
const id = (key: string, scope: VariableScope = 'env:staging') => variableId({ key, scope })

describe('askedVariables: the variables an answer links to', () => {
  it('lists them in order, once each, with the clicked one', () => {
    const text = `I need:\n- ${chip('BASE_URL')}\n- ${chip('TEST_EMAIL')}\n\nAnd ${chip('BASE_URL')} again, see [docs](https://example.test).`
    expect(askedVariables(text, link('TEST_EMAIL'))).toEqual([link('BASE_URL'), link('TEST_EMAIL')])
    expect(askedVariables('Nothing here', link('API_KEY', 'project'))).toEqual([link('API_KEY', 'project')])
    expect(askedVariables(chip('A'), link('B'))).toEqual([link('A'), link('B')])
  })

  it('keeps one name at two scopes apart', () => {
    expect(askedVariables(`${chip('TOKEN')} ${chip('TOKEN', 'env:prod')}`, link('TOKEN'))).toEqual([link('TOKEN'), link('TOKEN', 'env:prod')])
  })

  it('reads the links of old chats, and other ways to write one', () => {
    const old = 'vqa://settings/project/variables?var=OLD&scope=env:staging'
    expect(askedVariables(`[OLD](${old})`, link('OLD'))).toEqual([link('OLD')])
    expect(askedVariables('[A](<renshi://settings/project/variables?var=A&amp;scope=project>)', link('A', 'project'))).toEqual([link('A', 'project')])
  })

  it('leaves out other settings links, and links shown as code or bare words', () => {
    const text = [
      '[Staging](renshi://settings/project/environments?env=staging)',
      `\`${chip('IN_CODE')}\``,
      `\`\`\`\n${chip('IN_FENCE')}\n\`\`\``,
      settingsLink(link('BARE')),
      `[\`CODE_NAME\`](${settingsLink(link('CODE_NAME'))})`
    ].join('\n\n')
    expect(askedVariables(text, link('CODE_NAME'))).toEqual([link('CODE_NAME')])
  })
})

describe('variableRows', () => {
  it('shows a saved value when it is not secret, and never a secret', () => {
    const rows = variableRows(settings([v('BASE_URL', 'https://staging.example.test', false, 'Address'), v('TEST_PASSWORD', 'Fake-pass-1234')]), P, [link('BASE_URL'), link('TEST_PASSWORD')])
    expect(rows[0]).toMatchObject({ secret: false, set: true, own: true, saved: 'https://staging.example.test', description: 'Address' })
    expect(rows[1]).toMatchObject({ secret: true, set: true, saved: '' })
    expect(JSON.stringify(rows)).not.toContain('Fake-pass-1234')
  })

  it('counts a value from a wider scope as set, not as its own', () => {
    const [row] = variableRows(settings([v('A', '', false)], { shared: [v('A', 'wide', false)] }), P, [link('A')])
    expect(row).toMatchObject({ set: true, own: false, saved: 'wide' })
  })

  it('takes a variable or an environment that is gone as a secret without a value', () => {
    expect(variableRows(settings([]), P, [link('GONE')])[0]).toMatchObject({ secret: true, set: false, saved: '' })
    expect(variableRows(settings([v('A', 'x', false)]), P, [link('A', 'env:gone')])[0]).toMatchObject({ secret: false, set: false, saved: '' })
  })
})

describe('dialogTitle', () => {
  const project = settings([]).projects[P]
  it('names the environment the values are for', () => {
    expect(dialogTitle([link('A'), link('B')], project)).toEqual({ title: 'Variables for Staging', places: false })
    expect(dialogTitle([link('A', 'env:gone')], project)).toEqual({ title: 'Variables for Deleted environment', places: false })
  })
  it('is bare for every environment, and for several places, which each field then says', () => {
    expect(dialogTitle([link('A', 'project')], project)).toEqual({ title: 'Variables', places: false })
    expect(dialogTitle([link('A'), link('A', 'env:prod')], project)).toEqual({ title: 'Variables', places: true })
  })
})

describe('firstField', () => {
  const rows = (...set: boolean[]) => set.map((s, i) => ({ id: `r${i}`, set: s }) as AskedRow)
  it('is the clicked one when empty, else the first empty one, else the clicked one', () => {
    expect(firstField(rows(false, false), 'r1')).toBe('r1')
    expect(firstField(rows(true, false), 'r0')).toBe('r1')
    expect(firstField(rows(true, true), 'r1')).toBe('r1')
  })
})

describe('formState: what Save does', () => {
  const rows = variableRows(settings([v('BASE_URL', '', false), v('TEST_PASSWORD', '')]), P, [link('BASE_URL'), link('TEST_PASSWORD')])
  const all: Drafts = { [id('BASE_URL')]: 'https://staging.example.test', [id('TEST_PASSWORD')]: 'Fake-pass-1234' }

  it('continues once every value is in', () => {
    expect(formState(rows, {}, idle)).toEqual({ changes: [], canContinue: false })
    const partial = formState(rows, { [id('BASE_URL')]: 'x' }, idle)
    expect(partial.changes.map((c) => c.row.key)).toEqual(['BASE_URL'])
    expect(partial.canContinue).toBe(false)
    const full = formState(rows, all, idle)
    expect(full.changes.map((c) => c.value)).toEqual(['https://staging.example.test', 'Fake-pass-1234'])
    expect(full.canContinue).toBe(true)
  })

  it('only saves while the agent works, and from an old answer', () => {
    expect(formState(rows, all, { latest: true, running: true }).canContinue).toBe(false)
    expect(formState(rows, all, { latest: false, running: false }).canContinue).toBe(false)
  })

  it('only saves when nothing was missing', () => {
    const set = variableRows(settings([v('BASE_URL', 'old', false), v('TEST_PASSWORD', 'Fake-pass-1234')]), P, [link('BASE_URL'), link('TEST_PASSWORD')])
    expect(formState(set, {}, idle)).toEqual({ changes: [], canContinue: false })
    const edited = formState(set, { [id('BASE_URL')]: 'new', [id('TEST_PASSWORD')]: '' }, idle)
    expect(edited.changes.map((c) => c.row.key)).toEqual(['BASE_URL'])
    expect(edited.canContinue).toBe(false)
    expect(formState(set, { [id('BASE_URL')]: 'old' }, idle).changes).toEqual([])
  })

  it('a field emptied clears a value saved there, not an inherited one', () => {
    const links = [link('OWN'), link('WIDE')]
    const some = variableRows(settings([v('OWN', 'x', false)], { shared: [v('WIDE', 'y', false)] }), P, links)
    expect(formState(some, { [id('OWN')]: '', [id('WIDE')]: '' }, idle).changes).toEqual([{ row: some[0], value: '' }])
  })

  it('does not continue when a value is emptied while the missing one comes in', () => {
    const some = variableRows(settings([v('OWN', 'x', false), v('NEW', '')]), P, [link('OWN'), link('NEW')])
    expect(formState(some, { [id('OWN')]: '', [id('NEW')]: 'z' }, idle).canContinue).toBe(false)
    expect(formState(some, { [id('NEW')]: 'z' }, idle).canContinue).toBe(true)
  })

  it('carries on from a save that stopped half way, whichever value failed', () => {
    // BASE_URL was saved, then TEST_PASSWORD failed: pressing again saves the rest and continues.
    const links = [link('BASE_URL'), link('TEST_PASSWORD')]
    const saved = variableRows(settings([v('BASE_URL', 'b', false), v('TEST_PASSWORD', '')]), P, links)
    expect(formState(saved, { [id('TEST_PASSWORD')]: 'Fake-pass-1234' }, idle)).toMatchObject({ changes: [{ value: 'Fake-pass-1234' }], canContinue: true })
    // The missing one was saved and the edit of another failed.
    const edit = variableRows(settings([v('BASE_URL', 'b', false), v('TEST_PASSWORD', 'Fake-pass-1234')]), P, links)
    expect(formState(edit, { [id('BASE_URL')]: 'c' }, idle).canContinue).toBe(false)
    expect(formState(edit, { [id('BASE_URL')]: 'c' }, { ...idle, resuming: true }).canContinue).toBe(true)
  })
})

describe('askOf: what the dialog follows of the transcript', () => {
  const user = (id: string): TranscriptItem => ({ id, kind: 'user', text: 'Go', ts: 1 })
  const says = (id: string, text: string): TranscriptItem => ({ id, kind: 'assistant', text, ts: 1 })
  const set: TranscriptItem = { id: 'n1', kind: 'notice', level: 'info', resumed: true, text: 'Set: A', ts: 1 }
  const items = [user('u1'), says('a1', `${chip('A')} ${chip('B')}`)]
  const ask = (list: TranscriptItem[], itemId: string | null = 'a1') => JSON.parse(askOf(list, itemId, link('A'))) as Ask

  it('gives the answer’s variables, the latest until a turn opens after it', () => {
    expect(ask(items)).toEqual({ variables: [link('A'), link('B')], latest: true, turn: 'u1' })
    expect(ask([...items, user('u2')])).toMatchObject({ latest: false, turn: 'u2' })
    expect(ask([...items, set])).toMatchObject({ latest: false, turn: 'n1' })
  })

  it('stays the same string while other items stream in, or words that ask for nothing more', () => {
    const before = askOf(items, 'a1', link('A'))
    expect(askOf([...items, says('a2', 'Working')], 'a1', link('A'))).toBe(before)
    expect(askOf([items[0], says('a1', `${chip('A')} ${chip('B')} and more words`)], 'a1', link('A'))).toBe(before)
  })

  it('a chip outside an answer is alone, and nothing waits on it', () => {
    expect(ask(items, null)).toEqual({ variables: [link('A')], latest: false, turn: 'u1' })
  })
})

describe('withEntered: what the user entered since the agent asked', () => {
  const at = (key: string, scope: VariableScope = 'env:staging') => ({ key, scope })
  it('adds up values saved one at a time, once each, two scopes apart', () => {
    let entered = withEntered(undefined, 'u1', at('A'), 'one')
    entered = withEntered(entered, 'u1', at('A', 'env:prod'), 'two')
    entered = withEntered(entered, 'u1', at('A'), 'three')
    expect(entered).toEqual({ turn: 'u1', variables: [at('A', 'env:prod'), at('A')] })
    expect(JSON.stringify(entered)).not.toMatch(/one|two|three/)
  })
  it('drops an emptied one, and those of an earlier turn', () => {
    const entered = withEntered(withEntered(undefined, 'u1', at('A'), 'one'), 'u1', at('B'), 'two')
    expect(withEntered(entered, 'u1', at('A'), '').variables).toEqual([at('B')])
    expect(withEntered(entered, 'u2', at('C'), 'x')).toEqual({ turn: 'u2', variables: [at('C')] })
  })
})

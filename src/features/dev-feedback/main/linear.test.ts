import { describe, expect, it, vi } from 'vitest'
import { KEY_REFUSED, type LinearTicket } from '../shared'
import { linearConnect, linearOptions, linearPush, ticketDescription, type LinearDeps } from './linear'

type Call = { url: string; method: string; headers: Record<string, string>; body: string | Uint8Array; operation?: string; variables: Record<string, unknown> }
type Answer = { data?: unknown; errors?: unknown[]; status?: number } | Error

const label = (id: string, name: string, more: object = {}) => ({ id, name, color: '#123456', isGroup: false, groupType: null, parent: null, retiredBy: null, ...more })

const OPTIONS = {
  viewer: { id: 'me' },
  teams: {
    nodes: [
      {
        id: 'team',
        members: {
          nodes: [
            { id: 'zoe', name: 'Zoe', email: 'zoe@example.com', active: true, app: false },
            { id: 'me', name: 'Me', email: 'me@example.com', active: true, app: false },
            { id: 'gone', name: 'Gone', email: 'gone@example.com', active: false, app: false },
            { id: 'robot', name: 'Robot', email: 'robot@agentmail.to', active: true, app: false }
          ]
        }
      }
    ]
  },
  users: {
    nodes: [
      { id: 'old-agent', name: 'Old agent', createdAt: '2026-01-01T00:00:00Z', isAssignable: true, supportsAgentSessions: true },
      { id: 'new-agent', name: 'New agent', createdAt: '2026-02-01T00:00:00Z', isAssignable: true, supportsAgentSessions: true },
      { id: 'integration', name: 'Integration', createdAt: '2026-03-01T00:00:00Z', isAssignable: false, supportsAgentSessions: false }
    ]
  },
  issueLabels: {
    nodes: [
      label('type', 'Type', { isGroup: true, groupType: 'singleSelect' }),
      label('scope', 'Scope', { isGroup: true }),
      label('empty', 'Empty', { isGroup: true }),
      label('areas', 'Areas', { isGroup: true, groupType: 'multiSelect' }),
      label('bug', 'Bug', { parent: { id: 'type' } }),
      label('site', 'Site', { parent: { id: 'scope' } }),
      label('desktop', 'Desktop app', { parent: { id: 'scope' } }),
      label('chat', 'Chat', { parent: { id: 'areas' } }),
      label('idea', 'Idea'),
      label('old', 'Old', { retiredBy: { id: 'me' } })
    ]
  }
}

/** Linear as the answers given per operation; `PUT` is the file storage. */
function linear(answers: Record<string, Answer | Answer[]>, key: string | undefined = 'lin_api_key') {
  const calls: Call[] = []
  let saved = key
  const deps: LinearDeps = {
    fetch: async (url, init) => {
      const sent = typeof init.body === 'string' ? (JSON.parse(init.body) as { query: string; variables: Record<string, unknown> }) : undefined
      const operation = sent ? sent.query.match(/Feedback(\w+)/)?.[1] : 'PUT'
      calls.push({ url, method: init.method, headers: init.headers, body: init.body, operation, variables: sent?.variables ?? {} })
      const given = answers[operation ?? '']
      const answer = Array.isArray(given) ? given.shift() : given
      if (!answer) throw new Error(`No answer for ${operation}`)
      if (answer instanceof Error) throw answer
      return new Response(JSON.stringify(answer), { status: answer.status ?? 200 })
    },
    key: { get: () => saved, set: (next) => (saved = next) },
    readScreenshot: vi.fn(async () => new Uint8Array([1, 2, 3])),
    revision: async () => 'rc at 1a2b3c4'
  }
  return { deps, calls, saved: () => saved, called: (operation: string) => calls.filter((call) => call.operation === operation) }
}

const TARGET = { data: { viewer: { id: 'me' }, teams: { nodes: [{ id: 'team', projects: { nodes: [{ id: 'project' }] } }] } } }
const CREATED = { data: { issueCreate: { issue: { identifier: 'DUC-1', url: 'https://linear.app/x/issue/DUC-1' } } } }
const UPLOAD = { data: { fileUpload: { uploadFile: { uploadUrl: 'https://storage.example/put', assetUrl: 'https://uploads.linear.app/a.png', headers: [{ key: 'x-signed', value: 'yes' }] } } } }
const TICKET: LinearTicket = {
  id: '5c0b7f4e-0c0f-4a52-9a53-0d7b8d1c1c11',
  title: 'Too much space',
  notes: [{ feedback: 'Too much space', details: ['Component: App › Chat'] }],
  assignee: { id: 'new-agent', agent: true },
  priority: 2,
  labelIds: ['desktop']
}

describe('linearOptions', () => {
  it('offers the agents, the newest first and picked, then the people, you first', async () => {
    const result = await linearOptions(linear({ Options: { data: OPTIONS } }).deps)
    if (!('options' in result)) throw new Error('no options')
    expect(result.options.assignees.map(({ name, agent, you }) => [name, agent, you])).toEqual([
      ['New agent', true, false],
      ['Old agent', true, false],
      ['Me', false, true],
      ['Zoe', false, false]
    ])
    expect(result.options.assigneeId).toBe('new-agent')
  })

  it('groups the labels, leaves out retired ones and empty groups, and starts with the app’s label', async () => {
    const result = await linearOptions(linear({ Options: { data: OPTIONS } }).deps)
    if (!('options' in result)) throw new Error('no options')
    expect(result.options.labelGroups.map(({ name, single, labels }) => [name, single, labels.map((one) => one.name)])).toEqual([
      ['Scope', true, ['Desktop app', 'Site']],
      ['Type', true, ['Bug']],
      ['Areas', false, ['Chat']],
      [undefined, false, ['Idea']]
    ])
    expect(result.options.labelIds).toEqual(['desktop'])
  })

  it('asks for a key when there is none, and for another when Linear refuses it', async () => {
    const none = linear({}, '')
    expect(await linearOptions(none.deps)).toEqual({ key: 'missing' })
    expect(none.calls).toEqual([])
    const refused = { errors: [{ message: 'Authentication required', extensions: { type: 'authentication error' } }], status: 400 }
    expect(await linearOptions(linear({ Options: refused }).deps)).toEqual({ key: 'refused' })
    expect(await linearOptions(linear({ Options: { status: 401 } }).deps)).toEqual({ key: 'refused' })
  })

  it('says when Linear cannot be reached, without the request in the message', async () => {
    await expect(linearOptions(linear({ Options: new Error('connect ECONNREFUSED lin_api_key') }).deps)).rejects.toThrow(/^Linear did not answer\.$/)
  })
})

describe('linearConnect', () => {
  it('keeps a key Linear takes, and only that', async () => {
    const good = linear({ Options: { data: OPTIONS } }, '')
    expect(await linearConnect(good.deps, '  lin_new\n')).toHaveProperty('options')
    expect(good.saved()).toBe('lin_new')
    const bad = linear({ Options: { status: 401 } }, '')
    expect(await linearConnect(bad.deps, 'lin_bad')).toEqual({ key: 'refused' })
    expect(bad.saved()).toBe('')
    const broken = linear({}, '')
    expect(await linearConnect(broken.deps, 'two words')).toEqual({ key: 'refused' })
    expect(broken.calls).toEqual([])
  })
})

describe('linearPush', () => {
  it('delegates to an agent, and keeps the person who pushed as the assignee', async () => {
    const { deps, called } = linear({ Target: TARGET, Create: CREATED })
    expect(await linearPush(deps, TICKET)).toEqual({ identifier: 'DUC-1', url: 'https://linear.app/x/issue/DUC-1' })
    expect(called('Create')[0]?.variables.input).toMatchObject({
      id: TICKET.id,
      teamId: 'team',
      projectId: 'project',
      title: 'Too much space',
      priority: 2,
      labelIds: ['desktop'],
      assigneeId: 'me',
      delegateId: 'new-agent'
    })
  })

  it('assigns a person, or nobody, without any agent', async () => {
    const { deps, called } = linear({ Target: TARGET, Create: CREATED })
    await linearPush(deps, { ...TICKET, assignee: { id: 'zoe', agent: false } })
    await linearPush(deps, { ...TICKET, assignee: null })
    const [person, nobody] = called('Create').map((call) => call.variables.input as Record<string, unknown>)
    expect(person).toMatchObject({ assigneeId: 'zoe' })
    expect(person).not.toHaveProperty('delegateId')
    expect(nobody).toMatchObject({ assigneeId: null })
    expect(nobody).not.toHaveProperty('delegateId')
  })

  it('uploads the screenshots, the key never going to the storage, and shows them in the text', async () => {
    const { deps, called } = linear({ Target: TARGET, Upload: UPLOAD, PUT: { data: {} }, Create: CREATED })
    await linearPush(deps, { ...TICKET, notes: [{ feedback: 'Too much space', details: [], screenshot: '/repo/.dev-feedback/a.png' }] })
    expect(called('Upload')[0]?.variables).toEqual({ contentType: 'image/png', filename: 'note-1.png', size: 3 })
    const [put] = called('PUT')
    expect(put).toMatchObject({ url: 'https://storage.example/put', method: 'PUT', headers: { 'Content-Type': 'image/png', 'x-signed': 'yes' } })
    expect(put?.headers).not.toHaveProperty('Authorization')
    expect((called('Create')[0]?.variables.input as { description: string }).description).toContain('![Screenshot 1](https://uploads.linear.app/a.png)')
  })

  it('pushes a note whose screenshot is gone without it', async () => {
    const { deps, called } = linear({ Target: TARGET, Create: CREATED })
    deps.readScreenshot = async () => undefined
    await linearPush(deps, { ...TICKET, notes: [{ feedback: 'Too much space', details: [], screenshot: '/gone/.dev-feedback/a.png' }] })
    expect(called('Upload')).toEqual([])
    expect(called('Create')).toHaveLength(1)
  })

  it('creates no ticket when a screenshot does not upload', async () => {
    const { deps, called } = linear({ Target: TARGET, Upload: UPLOAD, PUT: { status: 403 } })
    await expect(linearPush(deps, { ...TICKET, notes: [{ feedback: 'x', details: [], screenshot: '/repo/.dev-feedback/a.png' }] })).rejects.toThrow('screenshot (403)')
    expect(called('Create')).toEqual([])
  })

  it('finds the ticket a lost answer already made, rather than making a second one', async () => {
    const issue = { identifier: 'DUC-2', url: 'https://linear.app/x/issue/DUC-2' }
    const { deps, called } = linear({ Target: TARGET, Create: new Error('timeout'), Issue: { data: { issue } } })
    expect(await linearPush(deps, TICKET)).toEqual(issue)
    expect(called('Issue')[0]?.variables).toEqual({ id: TICKET.id })
  })

  it('gives Linear’s own words when it refuses the ticket', async () => {
    const refused = { errors: [{ message: 'Argument Validation Error', extensions: { userPresentableMessage: 'The label is retired.' } }] }
    const missing = { errors: [{ message: 'Entity not found: Issue' }] }
    await expect(linearPush(linear({ Target: TARGET, Create: refused, Issue: missing }).deps, TICKET)).rejects.toThrow(/^Linear: The label is retired\.$/)
    await expect(linearPush(linear({ Target: { status: 401 } }).deps, TICKET)).rejects.toThrow(KEY_REFUSED)
  })
})

describe('ticketDescription', () => {
  it('folds under each note what the agent needs to find it', () => {
    const text = ticketDescription(
      [
        { feedback: 'First', details: ['Component: A'], image: 'https://x/1.png' },
        { feedback: 'Second', details: ['Element: <pre> "```"'] }
      ],
      'rc at 1a2b3c4'
    )
    expect(text).toBe(
      [
        '**1.** First',
        '![Screenshot 1](https://x/1.png)',
        '>>> Details for the agent',
        '```text\nComponent: A\nSeen on rc at 1a2b3c4\n```',
        '>>>',
        '**2.** Second',
        '>>> Details for the agent',
        "```text\nElement: <pre> \"'''\"\nSeen on rc at 1a2b3c4\n```",
        '>>>'
      ].join('\n\n')
    )
  })
})

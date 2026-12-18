import { describe, expect, it } from 'vitest'
import type { TranscriptItem } from '../../../../shared/core/transcript'
import {
  failedTools,
  fileLabel,
  formatDuration,
  groupTurns,
  lastAnswer,
  liveTail,
  runningSubagents,
  runningSubagentsKeeper,
  shortPath,
  subagentLabel,
  subagentReport,
  toolCopies,
  toolIntent,
  toolPayload,
  toolTarget,
  turnFolds,
  turnSummary,
  userMessageText,
  copiedIds,
  type ToolItem
} from './transcript'

// The rules of src/renderer/src/chat/transcript/CLAUDE.md, one block per bullet, named in its words.

let clock = 0
const at = () => (clock += 1000)
const user = (id: string, text = 'Do it'): TranscriptItem => ({ id, kind: 'user', text, ts: at() })
const say = (id: string, text = `${id} says`): TranscriptItem => ({ id, kind: 'assistant', text, ts: at() })
const call = (id: string, name = 'Read', extra: Partial<ToolItem> = {}): ToolItem => ({ id, kind: 'tool', name, input: {}, status: 'done', ts: at(), ...extra })
const end = (id: string, stopped?: true): TranscriptItem => ({ id, kind: 'turn-end', ts: at(), ...(stopped && { stopped }) })
const info = (id: string, text = 'FYI'): TranscriptItem => ({ id, kind: 'notice', level: 'info', text, ts: at() })
const error = (id: string, text = 'Boom'): TranscriptItem => ({ id, kind: 'notice', level: 'error', text, ts: at() })
const ids = (list: Array<{ id: string }>) => list.map((i) => i.id)

describe('a first message’s preparation', () => {
  const prep = [user('u1'), call('b1', 'New branch'), call('s1', 'Setup script')]
  it('stays in sight beside the fold, and is none of the agent’s calls', () => {
    const [turn] = groupTurns([...prep, call('t1'), say('a1'), end('e1')], false)
    expect(turn.preparation.map((t) => t.id)).toEqual(['b1', 's1'])
    expect(turn.body.map((e) => e.id)).toEqual(['t1'])
    expect(turnFolds(turn)).toBe(false)
    expect(turnSummary(turn).calls).toBe(1)
  })
  it('its failed setup script’s notice goes with its row, whatever the agent did since; another error does not', () => {
    const failed = [user('u1'), call('b1', 'New branch'), call('s1', 'Setup script', { status: 'error' }), error('e1')]
    const [turn] = groupTurns([...failed, info('n1'), call('t1'), error('e2'), say('a1'), end('e')], false)
    expect(turn.preparationError?.id).toBe('e1')
    expect(ids(turn.errors)).toEqual(['e1', 'e2'])
    expect(groupTurns([...prep, error('e3')], false)[0].preparationError).toBeUndefined()
  })
  it('an existing branch picked up is a preparation row too, with its setup script', () => {
    const [turn] = groupTurns([user('u1'), call('b1', 'Existing branch'), call('s1', 'Setup script'), call('t1'), end('e1')], false)
    expect(ids(turn.preparation)).toEqual(['b1', 's1'])
    expect(turn.body.map((e) => e.id)).toEqual(['t1'])
  })
  it('leaves the answer streaming outside the fold', () => {
    expect(groupTurns([...prep, say('a1')], true)[0].answer.map((a) => a.id)).toEqual(['a1'])
  })
  it('a setup script without a new branch (a new project’s setup session) is a row of the work, as ever', () => {
    const [turn] = groupTurns([user('u1'), call('s1', 'Setup script'), say('a1')], false)
    expect(turn.preparation).toEqual([])
    expect(turn.body.map((e) => e.id)).toEqual(['s1'])
  })
})

describe('Turns: groupTurns cuts the items into turns, from one user message to the next', () => {
  it('starts a turn at each user message', () => {
    const turns = groupTurns([user('u1'), say('a1'), end('e1'), user('u2'), say('a2')], true)
    expect(turns.map((t) => t.user?.id)).toEqual(['u1', 'u2'])
    expect(turns.map((t) => t.live)).toEqual([false, true])
  })

  it('items before the first user message form a turn without user', () => {
    const [first, second] = groupTurns([info('n0'), user('u1'), say('a1')], false)
    expect(first.user).toBeUndefined()
    expect(ids(first.items)).toEqual(['n0'])
    expect(second.user?.id).toBe('u1')
  })

  it('variables the user entered open a turn of their own, kept out of the fold', () => {
    const set: TranscriptItem = { id: 'n1', kind: 'notice', level: 'info', text: 'Set: BASE_URL, TEST_EMAIL', resumed: true, ts: at() }
    const turns = groupTurns([user('u1'), say('a1'), end('e1'), set, call('t1'), call('t2', 'Bash'), say('a2'), end('e2')], false)
    expect(turns).toHaveLength(2)
    const [, turn] = turns
    expect(turn.user).toBeUndefined()
    expect(turn.opening?.id).toBe('n1')
    expect(turn.start).toBe(set.ts)
    expect(turnFolds(turn)).toBe(true)
    expect(turn.body.map((e) => e.id)).toEqual(['t1', 't2'])
    expect(turn.size).toBe(2)
    expect(ids(turn.answer)).toEqual(['a2'])
    // Even when the turn before it has no end (Renshi quit while the agent worked).
    expect(groupTurns([user('u1'), say('a1'), set], true)).toHaveLength(2)
  })

  it('what the message told the agent stays in sight, whatever the turn holds', () => {
    const told: TranscriptItem = { id: 'n1', kind: 'notice', level: 'info', text: 'Updated for the agent: environment URL', told: true, ts: at() }
    const [turn] = groupTurns([user('u1'), told, info('n2'), call('t1'), say('a1'), end('e1')], false)
    expect(turn.told?.id).toBe('n1')
    expect(turn.body.map((e) => e.id)).toEqual(['n2', 't1'])
    expect(turn.size).toBe(2)
  })

  it('any other notice stays in its turn', () => {
    const [turn] = groupTurns([user('u1'), info('n1'), say('a1')], false)
    expect(turn.opening).toBeUndefined()
    expect(turn.body.map((e) => e.id)).toEqual(['n1'])
  })

  it("closes with one turn-end; Claude's CLI ending between turns adds no second turn", () => {
    const turns = groupTurns([user('u1'), say('a1'), end('e1'), end('e2')], false)
    expect(turns).toHaveLength(1)
    expect(turns[0].end?.id).toBe('e1')
    expect(ids(turns[0].items)).toEqual(['u1', 'a1', 'e1', 'e2'])
  })

  it('after a turn-end, anything else is a turn the agent started by itself', () => {
    const turns = groupTurns([user('u1'), say('a1'), end('e1'), say('a2'), call('t1'), end('e2')], false)
    expect(turns).toHaveLength(2)
    expect(turns[1].user).toBeUndefined()
    expect(ids(turns[1].items)).toEqual(['a2', 't1', 'e2'])
    expect(turns[1].end?.id).toBe('e2')
  })

  it('Stop before the agent got the message ends the turn unsent', () => {
    const [turn] = groupTurns([user('u1'), end('e1', true)], false)
    expect(turn.end?.stopped).toBe(true)
    expect(turn.body).toEqual([])
    expect(turnSummary(turn).verb).toBe('Stopped after')
  })

  it('calls cut off by Stop are marked stopped and are not failures', () => {
    const [turn] = groupTurns([user('u1'), call('t1', 'Bash', { status: 'error', stopped: true }), call('t2', 'Bash', { status: 'error' }), end('e1', true)], false)
    expect(ids(failedTools(turn))).toEqual(['t2'])
    expect(turnSummary(turn)).toMatchObject({ verb: 'Stopped after', calls: 2, failed: 1 })
  })
})

describe('Turns are reused while their items are unchanged', () => {
  it('keeps a finished turn when a new turn grows after it', () => {
    const items = [user('u1'), say('a1'), end('e1'), user('u2')]
    const [first] = groupTurns(items, true)
    const next = groupTurns([...items, say('a2')], true)
    expect(next[0]).toBe(first)
  })

  it('rebuilds the live turn when an item changes, and when it stops being live', () => {
    const items = [user('u1'), call('t1', 'Read', { status: 'running' })]
    const live = groupTurns(items, true)[0]
    expect(groupTurns(items, true)[0]).toBe(live)
    const done = groupTurns([items[0], { ...(items[1] as ToolItem), status: 'done' }], true)[0]
    expect(done).not.toBe(live)
    const finished = groupTurns(items, false)[0]
    expect(finished).not.toBe(live)
    expect(finished.live).toBe(false)
  })
})

describe('A subagent call that comes after its turn ended', () => {
  /** The turn the checks saw crash once (Claude, Haiku): a question, a subagent sent to the background, its call after the turn's end. */
  const items: TranscriptItem[] = [
    { id: 'u1', kind: 'user', text: 'Ask me, then launch a subagent', ts: 1000 },
    { id: 'ask', kind: 'tool', name: 'AskUserQuestion', input: {}, status: 'done', output: 'Red', ts: 2000 },
    { id: 'a1', kind: 'assistant', text: 'You picked Red. Launching the subagent.', ts: 3000 },
    { id: 'agent', kind: 'tool', name: 'Agent', input: { subagent_type: 'general-purpose', description: 'List test files' }, status: 'done', background: true, output: 'Async agent launched', ts: 4000 },
    { id: 'a2', kind: 'assistant', text: 'Agent launched. Waiting for results…', ts: 5000 },
    { id: 'end', kind: 'turn-end', ts: 5500 },
    { id: 'bash', kind: 'tool', name: 'Bash', input: { command: 'ls tests' }, status: 'done', output: 'login.spec.ts', parent: 'agent', ts: 6000 },
    { id: 'n1', kind: 'notice', level: 'info', text: 'List test files finished', ts: 7000 }
  ] as TranscriptItem[]

  it('goes under its subagent row, not into a turn of its own', () => {
    const [turn, after] = groupTurns(items, false)
    const agent = turn.body.find((e) => e.kind === 'tool' && e.tool.id === 'agent')
    expect(agent?.kind === 'tool' && agent.children?.map((c) => c.id)).toEqual(['bash'])
    expect(turn.end?.id).toBe('end')
    expect(turn.answer.map((a) => a.id)).toEqual(['a2'])
    // The agent's own notice afterwards is still a turn it started by itself.
    expect(after.user).toBeUndefined()
    expect(after.items.map((i) => i.id)).toEqual(['n1'])
    expect(after.body.map((e) => e.id)).toEqual(['n1'])
  })

  it('keeps a turn reused while nothing changed, and rebuilds it when its subagent gets a call', () => {
    const before = groupTurns(items.slice(0, 6), false)[0]
    expect(groupTurns(items.slice(0, 6), false)[0]).toBe(before)
    const [turn] = groupTurns(items, false)
    expect(turn).not.toBe(before)
    expect(groupTurns(items, false)[0]).toBe(turn)
  })

  it('a background subagent is not counted as running in the foreground', () => {
    expect(runningSubagents(items)).toEqual([])
  })

  it('a foreground subagent runs until its call returns', () => {
    const running = [user('u1'), call('ag', 'Agent', { status: 'running' }), call('c1', 'Read', { parent: 'ag' })]
    expect(ids(runningSubagents(running))).toEqual(['ag'])
    // Any running call with children counts, whatever its name (Copilot's agentId mapping).
    expect(ids(runningSubagents([call('x', 'custom', { status: 'running' }), call('c2', 'Read', { parent: 'x' })]))).toEqual(['x'])
  })

  it('a streamed item that starts or ends no subagent keeps the same list, so the composer does not re-render', () => {
    const running = runningSubagentsKeeper()
    const agent = call('ag', 'Agent', { status: 'running' })
    const first = running([user('u1'), agent])
    expect(ids(first)).toEqual(['ag'])
    expect(running([user('u1'), agent])).toBe(first)
    expect(running([user('u1'), agent, call('c1', 'Read', { parent: 'ag' }), say('a1')])).toBe(first)
    const done = running([user('u1'), { ...agent, status: 'done' }])
    expect(done).toEqual([])
    expect(running([user('u1'), { ...agent, status: 'done' }, say('a2')])).toBe(done)
  })

  it("names the subagent by type · task and reads its report without the CLI's frame", () => {
    expect(subagentLabel(call('a', 'Agent', { input: { subagent_type: 'Explore', description: 'Find tests' } }))).toEqual({ type: 'Explore', task: 'Find tests' })
    expect(subagentLabel(call('a', 'task', { input: { agent_type: 'general', name: 'n' } }))).toEqual({ type: 'general', task: 'n' })
    expect(subagentLabel(call('a', 'Agent'))).toEqual({ type: 'Agent', task: '' })
    expect(subagentReport('Done.\nThe report follows:\n  Line one\n\n  Line two\nagentId: 12\n<usage>x</usage>')).toBe('Line one\n\nLine two')
    expect(subagentReport('Found 3 files\nagentId: abc\n<usage>tokens</usage>')).toBe('Found 3 files')
  })
})

describe('Timeline: the live turn grows its TurnTimeline', () => {
  it('back-to-back browser calls are one BrowserStepsRow; anything between splits them', () => {
    const [turn] = groupTurns(
      [user('u1'), call('b1', 'browser_navigate'), call('b2', 'browser_click'), call('b3', 'browser_type'), say('n1'), call('b4', 'browser_click'), call('r1')],
      true
    )
    expect(turn.body.map((e) => e.kind)).toEqual(['browser-group', 'note', 'tool', 'tool'])
    const group = turn.body[0]
    expect(group.kind === 'browser-group' && ids(group.tools)).toEqual(['b1', 'b2', 'b3'])
    expect(group.id).toBe('b1')
    // Each browser step counts toward the fold.
    expect(turn.size).toBe(6)
  })

  it('the text between calls is a note; blank text is left out', () => {
    const [turn] = groupTurns([user('u1'), call('t1'), say('n1', 'Reading more'), say('blank', '  '), call('t2')], false)
    expect(turn.body.map((e) => `${e.kind}:${e.id}`)).toEqual(['tool:t1', 'note:n1', 'tool:t2'])
    expect(turn.notes).toBe(1)
  })

  it("a subagent's calls stay out of the timeline and go to their parent's entry", () => {
    const [turn] = groupTurns([user('u1'), call('ag', 'Agent'), call('c1', 'Read', { parent: 'ag' }), call('c2', 'Grep', { parent: 'ag' }), call('t2')], false)
    expect(ids(turn.body)).toEqual(['ag', 't2'])
    const agent = turn.body[0]
    expect(agent.kind === 'tool' && ids(agent.children ?? [])).toEqual(['c1', 'c2'])
    expect(turnSummary(turn).calls).toBe(2)
  })
})

describe('Fold: outside the fold, live or finished', () => {
  it('what the agent said before its first call is the lead; errors stay in sight', () => {
    for (const running of [true, false]) {
      const [turn] = groupTurns([user('u1'), say('lead'), call('t1'), error('err'), call('t2'), info('fyi')], running)
      expect(ids(turn.lead)).toEqual(['lead'])
      expect(ids(turn.errors)).toEqual(['err'])
      expect(turn.body.map((e) => `${e.kind}:${e.id}`)).toEqual(['tool:t1', 'tool:t2', 'notice:fyi'])
    }
  })

  it('a finished turn keeps its answer (the assistant items after its last call) outside', () => {
    const [turn] = groupTurns([user('u1'), call('t1'), say('mid'), call('t2'), say('ans1'), say('ans2'), end('e1')], false)
    expect(ids(turn.answer)).toEqual(['ans1', 'ans2'])
    expect(ids(turn.body)).toEqual(['t1', 'mid', 't2'])
  })

  it('a live turn keeps a message after its latest call in the fold; it does not count for folding', () => {
    const [turn] = groupTurns([user('u1'), call('t1'), say('after')], true)
    expect(turn.answer).toEqual([])
    expect(ids(turn.body)).toEqual(['t1', 'after'])
    expect(turn.size).toBe(1)
    expect(turn.notes).toBe(0)
    expect(turnFolds(turn)).toBe(false)
  })

  it('the same note becomes the answer once the turn ends', () => {
    const items = [user('u1'), call('t1'), say('after')]
    const [finished] = groupTurns([...items, end('e1')], false)
    expect(ids(finished.answer)).toEqual(['after'])
    expect(ids(finished.body)).toEqual(['t1'])
  })

  it('a turn with no call yet streams its answer outside, where it stays as the lead once a call comes', () => {
    const [streaming] = groupTurns([user('u1'), say('a1')], true)
    expect(ids(streaming.answer)).toEqual(['a1'])
    expect(streaming.body).toEqual([])
    const [withCall] = groupTurns([user('u1'), say('a1'), call('t1')], true)
    expect(ids(withCall.lead)).toEqual(['a1'])
    expect(withCall.answer).toEqual([])
  })
})

describe('Fold: the rest folds into TurnFold when it holds two items or a note (turnFolds)', () => {
  it('one call does not fold; two do; a note does', () => {
    expect(turnFolds(groupTurns([user('u1'), call('t1'), say('a')], false)[0])).toBe(false)
    expect(turnFolds(groupTurns([user('u1'), call('t1'), call('t2'), say('a')], false)[0])).toBe(true)
    expect(turnFolds(groupTurns([user('u1'), say('n0'), call('t1'), say('n1'), call('t2')], false)[0])).toBe(true)
    // An info notice counts as an item.
    expect(turnFolds(groupTurns([user('u1'), call('t1'), info('i1')], false)[0])).toBe(true)
  })

  it('a call with a page folds alone: its frame is outside', () => {
    expect(turnFolds(groupTurns([user('u1'), call('t1', 'mcp__m__search', { page: { server: 'm' } }), say('a')], true)[0])).toBe(true)
  })

  it('the same rule live and finished, so the block keeps its shape when the turn ends', () => {
    const items = [user('u1'), call('t1'), say('n1'), call('t2'), say('tail')]
    const live = groupTurns(items, true)[0]
    const finished = groupTurns([...items, end('e1')], false)[0]
    expect(turnFolds(live)).toBe(turnFolds(finished))
    expect([live.size, live.notes]).toEqual([finished.size, finished.notes])
  })
})

describe('Summaries (turnSummary)', () => {
  it('finished: "Worked for" the time from the user message to its end, calls of every kind, notes not counted', () => {
    const u = { id: 'u1', kind: 'user', text: 'x', ts: 0 } as TranscriptItem
    const [turn] = groupTurns(
      [u, call('t1', 'Bash', { ts: 1000 }), say('n'), call('b1', 'browser_click'), call('b2', 'browser_type'), call('t2', 'Edit', { status: 'error' }), { id: 'e', kind: 'turn-end', ts: 133_000 }],
      false
    )
    expect(turnSummary(turn)).toEqual({ verb: 'Worked for', duration: '2m 13s', calls: 4, failed: 1 })
  })

  it('a turn with no turn-end runs to its last item', () => {
    const [turn] = groupTurns([{ id: 'u1', kind: 'user', text: 'x', ts: 0 } as TranscriptItem, call('t1', 'Read', { ts: 40_000 })], true)
    expect(turnSummary(turn).duration).toBe('40s')
  })

  it('formatDuration: 40s, 2m 13s, 1h 05m', () => {
    expect(formatDuration(40_000)).toBe('40s')
    expect(formatDuration(-5)).toBe('0s')
    expect(formatDuration(59_499)).toBe('59s')
    expect(formatDuration(133_000)).toBe('2m 13s')
    expect(formatDuration(60_000)).toBe('1m 00s')
    expect(formatDuration(3_900_000)).toBe('1h 05m')
  })
})

describe('liveTail: while closed, only the latest note and the call it is on now', () => {
  it('keeps the latest note before the call, the call, and notices after it', () => {
    const [turn] = groupTurns([user('u1'), say('n1'), call('t1'), say('n2'), call('t2'), call('t3'), info('i1')], true)
    expect(ids(liveTail(turn.body))).toEqual(['n2', 't3', 'i1'])
  })

  it('keeps a note after the latest call, and a browser group as one row', () => {
    const [turn] = groupTurns([user('u1'), call('t1'), call('b1', 'browser_click'), call('b2', 'browser_type'), say('n1')], true)
    const tail = liveTail(turn.body)
    expect(tail.map((e) => `${e.kind}:${e.id}`)).toEqual(['browser-group:b1', 'note:n1'])
  })

  it('without a call, the last entry', () => {
    expect(liveTail([])).toEqual([])
  })
})

describe('A row says what the call did', () => {
  const cwd = '/Users/me/repo'
  const home = '/Users/me'

  it("a shell call's own description (toolIntent), else nothing", () => {
    expect(toolIntent('Bash', { command: 'ls', description: '  List   sibling repos ' })).toBe('List sibling repos')
    expect(toolIntent('Shell', { command: 'ls' })).toBeUndefined()
    expect(toolIntent('Read', { description: 'x' })).toBeUndefined()
    expect(toolIntent('Bash', null)).toBeUndefined()
  })

  it('files by name and folder (fileLabel), from the session folder when inside', () => {
    expect(fileLabel('/Users/me/repo/src/components/index.ts', cwd)).toBe('components/index.ts')
    expect(fileLabel('/Users/me/repo/README.md', cwd)).toBe('README.md')
    expect(fileLabel('/elsewhere/a/b/c.ts', cwd)).toBe('b/c.ts')
    expect(fileLabel('/Users/me/repo', cwd)).toBe('/Users/me/repo')
  })

  it('other targets through shortPath: relative to the worktree, else ~/, else as they are', () => {
    expect(shortPath('/Users/me/repo/src/a.ts', cwd, home)).toBe('src/a.ts')
    expect(shortPath('/Users/me/repo', `${cwd}/`, home)).toBe('.')
    expect(shortPath('/Users/me/other/x', cwd, home)).toBe('~/other/x')
    expect(shortPath('/Users/me', cwd, home)).toBe('~')
    expect(shortPath('/Users/meme/x', cwd, home)).toBe('/Users/meme/x')
    expect(shortPath('/tmp/x', '', '')).toBe('/tmp/x')
  })

  it('Windows paths: backslashes split, drive letters compared as written (C: and c: differ, today)', () => {
    const win = 'C:\\Users\\me\\repo'
    expect(shortPath('C:\\Users\\me\\repo\\src\\a.ts', win, 'C:\\Users\\me')).toBe('src\\a.ts')
    expect(shortPath('C:\\Users\\me\\notes.txt', win, 'C:\\Users\\me')).toBe('~/notes.txt')
    expect(fileLabel('C:\\Users\\me\\repo\\src\\components\\index.ts', win)).toBe('components/index.ts')
    expect(shortPath('c:\\Users\\me\\repo\\a.ts', win, '')).toBe('c:\\Users\\me\\repo\\a.ts')
  })

  it('toolTarget: a read or edit names its file, every file of Codex\'s "Edit files", a search its pattern then in <folder>', () => {
    expect(toolTarget(call('r', 'Read', { input: { file_path: `${cwd}/src/app/main.ts` } }), cwd, home)).toBe('app/main.ts')
    expect(toolTarget(call('e', 'Edit files', { input: { changes: [{ path: `${cwd}/a.ts` }, { path: `${cwd}/lib/b.ts` }, { kind: 'x' }] } }), cwd, home)).toBe('a.ts, lib/b.ts')
    expect(toolTarget(call('g', 'Grep', { input: { pattern: 'TODO', path: `${cwd}/src/lib` } }), cwd, home)).toBe('TODO in src/lib')
    expect(toolTarget(call('g', 'Grep', { input: { pattern: 'TODO', path: `${cwd}/` } }), cwd, home)).toBe('TODO')
    expect(toolTarget(call('b', 'Bash', { input: { command: `cat ${cwd}/x` } }), cwd, home)).toBe(`cat ${cwd}/x`)
    expect(toolTarget(call('w', 'WebFetch', { input: { url: 'https://example.com' } }), cwd, home)).toBe('https://example.com')
    expect(toolTarget(call('l', 'LS', { input: { path: `${home}/Downloads` } }), cwd, home)).toBe('~/Downloads')
  })
})

describe("toolPayload: a call's input and output, for reading", () => {
  it('an object becomes its fields; multi-line text a block; the file text highlighted as that file', () => {
    const payload = toolPayload({ file_path: '/r/a.ts', content: 'const a = 1\nconst b = 2', replace_all: false, command: 'ls\n-la', nested: { a: 1 }, empty: [] })
    expect(payload.kind).toBe('fields')
    if (payload.kind !== 'fields') return
    const byKey = Object.fromEntries(payload.fields.map((f) => [f.key, f]))
    expect(byKey.file_path).toEqual({ key: 'file_path', kind: 'inline', text: '/r/a.ts', json: false })
    expect(byKey.content).toMatchObject({ kind: 'block', language: 'typescript' })
    expect(byKey.replace_all).toEqual({ key: 'replace_all', kind: 'inline', text: 'false', json: true })
    expect(byKey.command).toMatchObject({ kind: 'block', language: 'bash' })
    expect(byKey.nested).toMatchObject({ kind: 'block', language: 'json', text: '{\n  "a": 1\n}' })
    expect(byKey.empty).toEqual({ key: 'empty', kind: 'inline', text: '[]', json: true })
  })

  it('a string holding JSON becomes its fields; other text stays text; arrays are pretty JSON', () => {
    expect(toolPayload('{"ok": true}')).toEqual({ kind: 'fields', fields: [{ key: 'ok', kind: 'inline', text: 'true', json: true }] })
    expect(toolPayload('{"cut": ')).toEqual({ kind: 'code', text: '{"cut": ', language: 'text' })
    expect(toolPayload('plain\noutput')).toEqual({ kind: 'code', text: 'plain\noutput', language: 'text' })
    expect(toolPayload([1, 2])).toEqual({ kind: 'code', text: '[\n  1,\n  2\n]', language: 'json' })
    expect(toolPayload(undefined)).toEqual({ kind: 'code', text: '', language: 'json' })
  })
})

describe('groupTurns cost', () => {
  it('stays linear: a live turn of 20,000 calls groups in under 50 ms', () => {
    const items: TranscriptItem[] = [user('u1')]
    for (let i = 0; i < 20_000; i++) items.push(call(`t${i}`, 'Read', { status: i === 19_999 ? 'running' : 'done' }))
    groupTurns(items, true)
    const started = performance.now()
    groupTurns(items, true)
    expect(performance.now() - started).toBeLessThan(50)
  })
})

describe('message actions (design 6f9yMfDJ)', () => {
  it('a row copies what it is about, then its output', () => {
    expect(toolCopies(call('t1', 'Bash', { input: { command: 'pnpm test' }, output: 'ok' }))).toEqual([
      { label: 'Copy command', text: 'pnpm test' },
      { label: 'Copy output', text: 'ok' }
    ])
    expect(toolCopies(call('t2', 'Read', { input: { file_path: '/repo/a.ts' } }))).toEqual([{ label: 'Copy path', text: '/repo/a.ts' }])
    expect(toolCopies(call('t3', 'WebFetch', { input: { url: 'https://example.com' } }))[0]).toEqual({ label: 'Copy URL', text: 'https://example.com' })
    expect(toolCopies(call('t4', 'browser_click', { input: { ref: 'e12' } }))[0]).toEqual({ label: 'Copy input', text: '{\n  "ref": "e12"\n}' })
  })

  it('Copy last answer: the last finished answer, never a stopped or failed one, up to its turn-end', () => {
    const items = [user('u1'), say('a1', 'First'), end('e1'), user('u2'), say('a2', 'Half'), end('e2', true)]
    expect(lastAnswer(items, false)).toEqual({ text: 'First', upTo: 'e1' })
    expect(lastAnswer([user('u1')], false)).toBeUndefined()
  })

  it('the live turn is not an answer yet', () => {
    const items = [user('u1'), say('a1', 'First'), end('e1'), user('u2'), say('a2', 'Streaming')]
    expect(lastAnswer(items, true)).toEqual({ text: 'First', upTo: 'e1' })
  })
})

describe('userMessageText and copiedIds', () => {
  it('writes a message with its attachments as titles', () => {
    const shot = { id: 's1', kind: 'upload', name: 'login.png' } as never
    expect(userMessageText({ id: 'u', kind: 'user', text: 'Check', ts: 1 })).toBe('Check')
    const text = userMessageText({ id: 'u', kind: 'user', text: 'Check', ts: 1, artifacts: [shot] })
    expect(text.startsWith('Check [')).toBe(true)
  })

  it("lists a branch's first items", () => {
    const items = [user('u1'), say('a1'), user('u2')]
    expect([...copiedIds(items, { from: 'c' as never, fromName: 'x', items: 2 })]).toEqual(['u1', 'a1'])
    expect(copiedIds(items, undefined).size).toBe(0)
  })
})

describe('what a newer Renshi saved', () => {
  it('an item keeps its place in the turn, as a quiet line', () => {
    const [turn] = groupTurns([user('u1'), call('t1'), { id: 'x', kind: 'hologram', ts: at() } as never, call('t2'), say('a1'), end('e')], false)
    expect(turn.body.map((e) => e.kind)).toEqual(['tool', 'notice', 'tool'])
    expect(turn.body[1]).toMatchObject({ id: 'x', item: { text: 'Needs a newer Renshi', level: 'info' } })
    expect(ids(turn.answer)).toEqual(['a1'])
  })
  it('a part of a message is copied as what it is', () => {
    expect(userMessageText({ id: 'u', kind: 'user', text: 'see', ts: 0, parts: [{ text: 'see ' }, { hologramId: 'x' } as never] })).toBe('see [Needs a newer Renshi]')
  })
})

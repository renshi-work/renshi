import { afterEach, describe, expect, it, vi } from 'vitest'
import { FAKE_PLAYWRIGHT, plan } from './fixtures/playwright'
import { fakeHost, fakeSession, type FakeSession } from './fixtures/session'
import { said } from './fixtures/tools'
import { createTesting } from './testing'
import { toolsOf } from './tools'

// Renshi gives `tool()` to the app's program; here it is what it is there for a page's or an agent's call: the definition.
vi.mock('@renshi/server', () => ({ tool: <Def>(def: Def) => def }))


const sessions: FakeSession[] = []
afterEach(async () => void (await Promise.all(sessions.splice(0).map((s) => s.dispose()))))

const pays = { file: 'tests/pay.spec.ts', line: 1, title: 'Pays', result: 'failed' as const }
const refunds = { file: 'tests/pay.spec.ts', line: 4, title: 'Refunds', describes: ['Money back'], tags: ['@smoke'] }

function project() {
  const session = fakeSession({ ...FAKE_PLAYWRIGHT, 'tests/pay.spec.ts': "test('Pays', () => {\n  one()\n})\ntest('Refunds', () => {})\n" })
  sessions.push(session)
  plan(session, { tests: [pays, refunds] })
  const testing = createTesting(fakeHost(session))
  const tools = toolsOf(() => testing)
  const agent = { session, caller: { kind: 'agent', chat: 'chat-1' } as const, signal: new AbortController().signal }
  const page = { ...agent, caller: { kind: 'page' } as const }
  return { session, testing, tools, agent, page }
}

describe("the agent's tools", () => {
  it('list the tests with their ids, and find them by words and tags', async () => {
    const { tools, agent } = project()
    const answer = await said(tools.list_test_cases, await tools.list_test_cases.run({ query: '@smoke' }, agent))
    expect(answer.text).toMatch(/^# Playwright tests \(playwright\.config\.ts\)\n1 of 2 tests match "@smoke"\./)
    expect(answer.text).toMatch(/- \w{24} · Money back › Refunds · tests\/pay\.spec\.ts:4 · @smoke$/m)
  })

  it('run a batch, wait for it, and tell each failure with what the person sees', async () => {
    const { tools, agent, session } = project()
    const { cases } = await tools.list_test_cases.run({}, agent)
    const result = await tools.run_tests.run({ caseIds: cases.tests.map((t) => t.id) }, agent)
    expect(result.view).toMatchObject({ number: 1, status: 'failed', startedBy: 'agent', counts: { total: 2, failed: 1, passed: 1 } })
    const answer = await said(tools.run_tests, result)
    // A slow machine adds how long it took (from 0.1 s).
    expect(answer.text).toMatch(/# Test batch 1: All tests. 1 of 2 failed\nStarted by an agent(, in [\d.]+ s)?\./)
    expect(answer.text).toContain('## The heading “Thank you” never appeared\n- Pays (tests/pay.spec.ts:1, id ')
    expect(answer.text).toContain(`- Everything Playwright printed: ${session.filesDir}/batches/`)
    expect(answer.open).toEqual({ label: 'Show in Testing', path: '/batches/1' })
    // The agent's batch runs on the session's environment, without a card.
    expect(session.asked.at(-1)?.environment).toBeUndefined()
  })

  it('refuse a run that names no test, or an environment the project does not have', async () => {
    const { tools, agent, session } = project()
    await expect(tools.run_tests.run({}, agent)).rejects.toThrow('Name the tests to run')
    session.environments = [{ id: 'local', name: 'Local', session: true }]
    await expect(tools.run_tests.run({ all: true, environment: 'Production' }, agent)).rejects.toThrow('This project has no environment "Production": Local.')
  })

  it('name another environment only when asked, so that Renshi asks the person', async () => {
    const { tools, agent, session } = project()
    session.environments = [
      { id: 'local', name: 'Local', session: true },
      { id: 'prod', name: 'Production' }
    ]
    const { view } = await tools.run_tests.run({ all: true, environment: 'production' }, agent)
    expect(view.environment).toEqual({ id: 'prod', name: 'Production' })
    expect(session.asked.at(-1)?.environment).toBe('prod')
  })

  it('give the page the batch at once, and read it, its list and one result later', async () => {
    const { tools, page, agent, testing, session } = project()
    const { view } = await tools.run_tests.run({ all: true }, page)
    expect(view).toMatchObject({ number: 1, status: 'starting', startedBy: 'person' })
    await testing.runs.wait(session.id, 1, 20_000)
    expect((await said(tools.list_test_batches, await tools.list_test_batches.run({}, agent))).text).toContain('- 1 · All tests · 1 of 2 failed · by the user')
    const read = await tools.read_test_batch.run({ batch: 1 }, agent)
    const id = read.view.results[0].id
    const one = await said(tools.read_test_result, await tools.read_test_result.run({ batch: 1, test: id }, agent))
    expect(one.text).toMatch(/^# Pays\ntests\/pay\.spec\.ts:1 · batch 1 · failed\nFailure: The heading “Thank you” never appeared/)
    expect(one.text).toContain("Code, tests/pay.spec.ts:1 (it failed at line 1)\n```\n   1 > test('Pays', () => {")
    expect(one.open).toEqual({ label: 'Show in Testing', path: `/batches/1/${id}` })
    await expect(tools.read_test_batch.run({ batch: 9 }, agent)).rejects.toThrow('There is no batch 9 in this session.')
  })

  it('work only in a session', async () => {
    const { tools, agent } = project()
    await expect(tools.list_test_batches.run({}, { ...agent, session: undefined })).rejects.toThrow('Testing works in a session')
  })
})

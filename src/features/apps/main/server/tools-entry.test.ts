import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { listTools, ownTool, runTool } from './tools-entry'

const signal = new AbortController().signal
const agent = { caller: { kind: 'agent', chat: 'c1' } as const, signal }
const page = { caller: { kind: 'page' } as const, signal }

const add = ownTool({
  title: 'Add',
  description: 'Adds two numbers.',
  input: z.object({ a: z.number(), b: z.number().default(1).describe('The second') }),
  readOnly: true,
  run: ({ a, b }) => ({ sum: a + b }),
  forAgent: ({ sum }) => ({ text: `It is ${sum}.` })
})

describe("an app's own tools", () => {
  it('lists the exports made with tool(), with their JSON Schema and when they ask', () => {
    const save = ownTool({ description: 'Saves.', input: z.object({ text: z.string() }), run: () => undefined })
    const run = ownTool({ description: 'Runs the tests.', input: z.object({}), asks: 'command', run: () => 1 })
    const { listing } = listTools({ tests: { add, save, run, helper: () => 1, LIMIT: 3 } })
    expect(listing.tests.problems).toEqual([])
    expect(listing.tests.tools).toEqual([
      {
        name: 'add',
        title: 'Add',
        description: 'Adds two numbers.',
        readOnly: true,
        asks: 'never',
        inputSchema: {
          type: 'object',
          properties: { a: { type: 'number' }, b: { type: 'number', default: 1, description: 'The second' } },
          required: ['a']
        }
      },
      { name: 'save', description: 'Saves.', asks: 'each', inputSchema: expect.objectContaining({ type: 'object', required: ['text'] }) },
      { name: 'run', description: 'Runs the tests.', asks: 'command', inputSchema: expect.objectContaining({ type: 'object' }) }
    ])
  })

  it('says what is wrong with each export the agents do not get, and lists the rest', () => {
    const plain = { description: 'Not marked.', input: z.object({}), run: () => 1 }
    const { listing } = listTools({
      tests: {
        add,
        plain,
        'bad-name': ownTool({ description: 'x', input: z.object({}), run: () => 1 }),
        silent: ownTool({ description: ' ', input: z.object({}), run: () => 1 }),
        loose: ownTool({ description: 'x', input: { _output: 1 } as never, run: () => 1 }),
        scalar: ownTool({ description: 'x', input: z.string(), run: () => 1 }),
        asking: ownTool({ description: 'x', input: z.object({}), asks: 'sometimes' as never, run: () => 1 }),
        routed: ownTool({ description: 'x', input: z.object({}), page: '/item/:id', run: () => 1 }),
        hidden: ownTool({ description: 'x', input: z.object({}), visibility: [], run: () => 1 }),
        fenced: ownTool({ description: 'x', input: z.object({}), untrusted: 'yes' as never, run: () => 1 })
      }
    })
    expect(listing.tests.tools.map((t) => t.name)).toEqual(['add'])
    expect(listing.tests.problems).toEqual([
      'plain is not made with tool() of @renshi/server: the agents do not get it.',
      'bad-name: a tool’s name is of letters, digits and _, at most 64.',
      'silent: it has no description: the agents read it to know when to call it.',
      "loose: its input is not a zod schema (import { z } from 'zod').",
      'scalar: its input must be a z.object(…).',
      "asking: asks is 'never', 'each', 'command' or 'always'.",
      "routed: page is a path of the app without params or a query ('/agent/review'): the page reads the call with useToolCall().",
      "hidden: visibility is a list of 'model' (the agent) and 'app' (the app's pages), not empty.",
      'fenced: untrusted is true or left out.'
    ])
  })

  it('refuses an input that does not fit before run, for an agent as for a page', async () => {
    let ran = 0
    const counted = ownTool({ description: 'x', input: z.object({ n: z.number().int() }), run: ({ n }) => (ran += n) })
    const { tools } = listTools({ tests: { counted } })
    for (const context of [agent, page]) await expect(runTool(tools, 'tests', 'counted', { n: 'two' }, context)).rejects.toThrow('The input does not fit: n: Invalid input: expected number, received string.')
    expect(ran).toBe(0)
    await expect(runTool(tools, 'tests', 'nope', {}, page)).rejects.toThrow('This app\'s server "tests" has no tool "nope".')
  })

  it('gives a page the data and an agent forAgent’s answer, else the data as JSON', async () => {
    const bare = ownTool({ description: 'x', input: z.object({}), run: () => ({ ok: true }) })
    const quiet = ownTool({ description: 'x', input: z.object({}), run: () => undefined })
    const { tools } = listTools({ tests: { add, bare, quiet } })
    expect(await runTool(tools, 'tests', 'add', { a: 2 }, page)).toEqual({ data: { sum: 3 } })
    expect(await runTool(tools, 'tests', 'add', { a: 2 }, agent)).toEqual({ answer: { text: 'It is 3.' } })
    expect(await runTool(tools, 'tests', 'bare', undefined, agent)).toEqual({ answer: { text: '{\n  "ok": true\n}' } })
    expect(await runTool(tools, 'tests', 'quiet', {}, agent)).toEqual({ answer: { text: 'Done.' } })
  })

  it('lists SDK 1.6’s page, visibility, untrusted and asks always', () => {
    const review = ownTool({ description: 'Shows drafts.', input: z.object({}), page: '/agent/review', untrusted: true, run: () => 1 })
    const send = ownTool({ description: 'Sends.', input: z.object({}), asks: 'always', visibility: ['app', 'app'], run: () => 1 })
    const { listing } = listTools({ mail: { review, send } })
    expect(listing.mail.problems).toEqual([])
    expect(listing.mail.tools).toEqual([
      expect.objectContaining({ name: 'review', asks: 'each', page: '/agent/review', untrusted: true }),
      expect.objectContaining({ name: 'send', asks: 'always', visibility: ['app'] })
    ])
  })

  it('refuses a tool to the caller its visibility leaves out, before run', async () => {
    let ran = 0
    const pageOnly = ownTool({ description: 'x', input: z.object({}), visibility: ['app'], run: () => ++ran })
    const agentOnly = ownTool({ description: 'x', input: z.object({}), visibility: ['model'], run: () => ++ran })
    const { tools } = listTools({ tests: { pageOnly, agentOnly } })
    await expect(runTool(tools, 'tests', 'pageOnly', {}, agent)).rejects.toThrow('The tool "pageOnly" is for the app\'s pages only.')
    await expect(runTool(tools, 'tests', 'agentOnly', {}, page)).rejects.toThrow('The tool "agentOnly" is for the agent only.')
    expect(ran).toBe(0)
    expect(await runTool(tools, 'tests', 'pageOnly', {}, page)).toEqual({ data: 1 })
  })

  it('gives the agent’s call of a tool with a page the data too, for the page in the chat', async () => {
    const shown = ownTool({ description: 'x', input: z.object({}), page: '/shown', run: () => ({ rows: [1, 2] }), forAgent: () => ({ text: 'Two rows.' }) })
    const { tools } = listTools({ tests: { shown } })
    expect(await runTool(tools, 'tests', 'shown', {}, agent)).toEqual({ answer: { text: 'Two rows.' }, data: { rows: [1, 2] } })
  })
})

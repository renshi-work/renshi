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
        asking: ownTool({ description: 'x', input: z.object({}), asks: 'always' as never, run: () => 1 })
      }
    })
    expect(listing.tests.tools.map((t) => t.name)).toEqual(['add'])
    expect(listing.tests.problems).toEqual([
      'plain is not made with tool() of @renshi/server: the agents do not get it.',
      'bad-name: a tool’s name is of letters, digits and _, at most 64.',
      'silent: it has no description: the agents read it to know when to call it.',
      "loose: its input is not a zod schema (import { z } from 'zod').",
      'scalar: its input must be a z.object(…).',
      "asking: asks is 'never', 'each' or 'command'."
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
})

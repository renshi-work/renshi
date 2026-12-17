import { describe, expect, it } from 'vitest'
import type { SessionConfigOption } from '@agentclientprotocol/sdk'
import { decide, diffInput, matchEffort, matchModel, permissionPrompt, stopReasonText, toolOutput, toolRow, writesConfig, type Decision } from './acp-tools'
import { DEEPSEEK } from './deepseek'

const names = DEEPSEEK.toolNames

describe('toolRow', () => {
  it("names DeepSeek's tools as Renshi's rows", () => {
    expect(toolRow({ title: 'bash', kind: 'other', rawInput: { command: 'ls', description: 'List' } }, names)).toEqual({
      name: 'Shell',
      input: { command: 'ls', description: 'List' }
    })
    expect(toolRow({ title: 'write', kind: 'other', rawInput: { file_path: '/a.txt', content: 'x' } }, names).name).toBe('Write')
    expect(toolRow({ title: 'todo_write', kind: 'other', rawInput: {} }, names).name).toBe('todo_write')
  })

  it("shows the app's own MCP tools by their bare name, others in full", () => {
    expect(toolRow({ title: 'mcp__qa__record_check', rawInput: { title: 't' } }, names)).toEqual({ name: 'record_check', input: { title: 't' } })
    expect(toolRow({ title: 'mcp__linear_globex__save_issue', rawInput: {} }, names).name).toBe('mcp__linear_globex__save_issue')
  })

  it("falls back to ACP's kind, and prefers the tool's programmatic name", () => {
    expect(toolRow({ title: 'Reading the config', kind: 'read', rawInput: { path: 'a.ts' } }, {})).toEqual({
      name: 'Read',
      input: { path: 'a.ts', file_path: 'a.ts' }
    })
    expect(toolRow({ title: 'Run tests', name: 'bash', kind: 'execute', rawInput: {} }, names).name).toBe('Shell')
    expect(toolRow({ title: 'Something', kind: 'other', locations: [{ path: '/x' }] }, {}).input).toEqual({ file_path: '/x' })
  })

  it('marks a shell call left running in the background', () => {
    expect(toolRow({ title: 'bash', rawInput: { command: 'npm run dev', run_in_background: true } }, names).background).toBe(true)
  })
})

describe('toolOutput and diffInput', () => {
  it('reads text content, else the raw output', () => {
    expect(toolOutput({ content: [{ type: 'content', content: { type: 'text', text: 'ok' } }] })).toEqual({ output: 'ok' })
    expect(toolOutput({ content: [], rawOutput: { exit: 0 } })).toEqual({ output: '{\n  "exit": 0\n}' })
    expect(toolOutput({})).toEqual({})
  })

  it('takes the images out of both', () => {
    const image = { type: 'image' as const, data: 'aW1n', mimeType: 'image/png' }
    expect(toolOutput({ content: [{ type: 'content', content: { type: 'text', text: 'ok' } }, { type: 'content', content: image }] })).toEqual({ output: 'ok', images: ['aW1n'] })
    const raw = toolOutput({ rawOutput: { content: [image] } })
    expect(raw.images).toEqual(['aW1n'])
    expect(raw.output).not.toContain('aW1n')
  })

  it("fills Edit's input from a diff when the agent gave none", () => {
    expect(diffInput({ path: 'a.ts' }, [{ type: 'diff', path: '/r/a.ts', oldText: 'a', newText: 'b' }])).toEqual({
      path: 'a.ts',
      file_path: '/r/a.ts',
      old_string: 'a',
      new_string: 'b'
    })
    expect(diffInput({ old_string: 'x', new_string: 'y' }, [{ type: 'diff', path: '/a', newText: 'b' }])).toBeUndefined()
  })
})

describe('decide', () => {
  const base: Decision = { mode: 'ask', ownTool: false, readRoots: ['/repo', '/app'], roots: ['/repo', '/app'], cwd: '/repo', turnRunning: true, remembered: false }
  const write = (file_path: string) => ({ name: 'Write', input: { file_path } })

  it("lets the app's tools, Full access and reads inside the folders through", () => {
    expect(decide({ name: 'record_check', input: {} }, { ...base, ownTool: true })).toBe('allow')
    expect(decide(write('/etc/x'), { ...base, mode: 'bypass' })).toBe('allow')
    expect(decide({ name: 'Read', input: { file_path: '/app/README.md' } }, base)).toBe('allow')
    expect(decide({ name: 'Grep', input: { pattern: 'x' } }, base)).toBe('allow')
  })

  it('asks before a read outside the folders', () => {
    expect(decide({ name: 'Read', input: { file_path: '/etc/passwd' } }, base)).toBe('ask')
    expect(decide({ name: 'Read', input: { file_path: '/repo/../etc/passwd' } }, base)).toBe('ask')
  })

  it('never lets an edit into the app repository without a profile', () => {
    expect(decide(write('/app/src/a.ts'), { ...base, mode: 'acceptEdits', roots: ['/repo'] })).toBe('ask')
  })

  it('accepts edits inside the folders in Auto-accept edits only', () => {
    expect(decide(write('/app/src/a.ts'), { ...base, mode: 'acceptEdits' })).toBe('allow')
    expect(decide(write('src/a.ts'), { ...base, mode: 'acceptEdits' })).toBe('allow')
    expect(decide(write('/repo/../etc/x'), { ...base, mode: 'acceptEdits' })).toBe('ask')
    expect(decide(write('/app/src/a.ts'), base)).toBe('ask')
  })

  it('never lets an edit into an agent’s config or the renshi plugin through unasked, nor remembers it', () => {
    const accept = { ...base, mode: 'acceptEdits' as const, plugin: '/data/agent-context/abc' }
    expect(decide(write('/repo/.github/mcp.json'), accept)).toBe('ask')
    expect(decide(write('.Claude/settings.local.json'), accept)).toBe('ask')
    expect(decide({ name: 'Edit', input: { file_path: '/app/AGENTS.md' } }, accept)).toBe('ask')
    expect(decide(write('/repo/CLAUDE.md'), { ...accept, remembered: true })).toBe('ask')
    expect(decide(write('/data/agent-context/abc/hooks/hooks.json'), { ...accept, remembered: true })).toBe('ask')
    expect(decide(write('/repo/.github/mcp.json'), { ...accept, mode: 'bypass' })).toBe('allow')
    expect(decide({ name: 'Read', input: { file_path: '/repo/.github/mcp.json' } }, accept)).toBe('allow')
    expect(writesConfig(write('/repo/.vscode/tasks.json'), accept)).toBe(true)
    expect(writesConfig(write('/repo/src/a.ts'), accept)).toBe(false)
  })

  it('rejects with no turn running, and allows what the user allowed for this chat', () => {
    expect(decide(write('/etc/x'), { ...base, turnRunning: false })).toBe('reject')
    expect(decide(write('/etc/x'), { ...base, remembered: true })).toBe('allow')
    expect(decide({ name: 'Shell', input: { command: 'rm -rf /tmp/x' } }, base)).toBe('ask')
  })
})

describe('permissionPrompt', () => {
  it('reads as the other agents\' prompts, with the reason as the description', () => {
    expect(permissionPrompt({ name: 'Shell', input: { command: 'ls ~', justification: 'Outside' } }, 'bash')).toEqual({
      name: 'Bash',
      input: { command: 'ls ~', justification: 'Outside', description: 'Outside' },
      remember: 'Bash:ls ~'
    })
    expect(permissionPrompt({ name: 'Write', input: { file_path: '/x' } }, 'write').remember).toBe('Edit:/x')
    expect(permissionPrompt({ name: 'WebFetch', input: { url: 'https://a.com/b' } }, 'web_fetch').remember).toBe('WebFetch:a.com')
    expect(permissionPrompt({ name: 'save_issue', input: {} }, 'mcp__linear__save_issue').name).toBe('mcp__linear__save_issue')
  })
})

describe('matchModel', () => {
  const value = (model: string) => JSON.stringify(['deepseek-official', model])
  const modelId = (v: string) => {
    const [provider, model] = JSON.parse(v) as [string, string]
    return provider === 'deepseek-official' ? model : undefined
  }
  const option = (current: string, choices: Array<[string, string]>): SessionConfigOption => ({
    id: 'model',
    name: 'Model',
    category: 'model',
    type: 'select',
    currentValue: value(current),
    options: [{ group: 'deepseek-official', name: 'DeepSeek', options: choices.map(([id, name]) => ({ value: value(id), name })) }]
  })

  it("finds the model in DeepSeek's grouped option", () => {
    const opt = option('deepseek-flash', [['deepseek-flash', 'DeepSeek-V4.1-Flash'], ['deepseek-v4-pro', 'DeepSeek-V4-Pro']])
    expect(matchModel(opt, 'deepseek-flash', modelId)).toEqual({ found: true, value: undefined })
    expect(matchModel(opt, 'deepseek-v4-pro', modelId)).toEqual({ found: true, value: value('deepseek-v4-pro') })
  })

  it('does not count the model it was started on, echoed back, as offered', () => {
    const opt = option('deepseek-chat', [['deepseek-chat', 'deepseek-chat'], ['deepseek-flash', 'DeepSeek-V4.1-Flash']])
    expect(matchModel(opt, 'deepseek-chat', modelId)).toEqual({ found: false, offered: ['deepseek-flash'] })
    // Alone (the account's list did not load), it is taken on trust.
    expect(matchModel(option('deepseek-flash', [['deepseek-flash', 'deepseek-flash']]), 'deepseek-flash', modelId)).toEqual({ found: true })
  })

  it('ignores models of another route', () => {
    const other = JSON.stringify(['deepseek-account', 'deepseek-flash'])
    const opt: SessionConfigOption = { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: other, options: [{ value: other, name: 'Flash' }] }
    expect(matchModel(opt, 'deepseek-flash', modelId)).toEqual({ found: false, offered: [] })
  })
})

describe('matchEffort', () => {
  const option = (current: string, values: string[]): SessionConfigOption => ({
    id: 'reasoning_effort',
    name: 'Reasoning effort',
    category: 'thought_level',
    type: 'select',
    currentValue: current,
    options: values.map((v) => ({ value: v, name: v }))
  })
  const dsh = (current: string) => option(current, ['off', 'low', 'high', 'max'])

  it('selects the level, or steps down to one offered', () => {
    expect(matchEffort(dsh('high'), 'high')).toEqual({ value: undefined, stepped: undefined, offered: ['off', 'low', 'high', 'max'] })
    expect(matchEffort(dsh('high'), 'max').value).toBe('max')
    expect(matchEffort(dsh('high'), 'medium')).toMatchObject({ value: 'low', stepped: 'low' })
    expect(matchEffort(dsh('max'), 'xhigh')).toMatchObject({ value: 'high', stepped: 'high' })
    expect(matchEffort(option('', ['', 'high']), 'minimal')).toMatchObject({ value: 'high', stepped: 'high' })
  })

  it('with nothing lower, takes the model’s default, else the first level', () => {
    expect(matchEffort(option('low', ['low', 'high', 'max']), 'off', 'high')).toMatchObject({ value: 'high', stepped: 'high' })
    expect(matchEffort(option('high', ['low', 'high', 'max']), 'off')).toMatchObject({ value: 'low', stepped: 'low' })
    expect(matchEffort(option('', []), 'high')).toEqual({ offered: [] })
  })
})

describe('stopReasonText', () => {
  it('words the early ends only', () => {
    expect(stopReasonText('end_turn', 'DeepSeek')).toBeUndefined()
    expect(stopReasonText('cancelled', 'DeepSeek')).toBeUndefined()
    expect(stopReasonText('max_tokens', 'DeepSeek')).toMatch(/^DeepSeek stopped/)
  })
})

import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { allowanceOf, sameAllowance } from './allowances'

let root: string
let cwd: string
beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-allowances-')))
  cwd = join(root, 'shop')
  mkdirSync(join(cwd, 'src'), { recursive: true })
  mkdirSync(join(root, 'elsewhere'))
  symlinkSync(join(root, 'elsewhere'), join(cwd, 'out'))
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const of = (tool: string, input?: unknown) => allowanceOf(tool, input, cwd)

describe('a shell command', () => {
  it.each([
    ['Bash', { command: ' npm test ', description: 'Runs the tests' }, 'npm test'],
    ['Shell', { command: 'npm test' }, 'npm test'],
    ['shell', { command: ['npm', 'test'] }, 'npm test'],
    ['PowerShell', { command: 'npm test' }, 'npm test'],
    ['shell', { command: ['rm', 'a b'] }, 'rm "a b"']
  ])('%s %j is that exact command', (tool, input, what) => expect(of(tool, input)).toEqual({ tool: 'Bash', what }))

  it.each([['no command', {}], ['an empty one', { command: ' ' }], ['nothing at all', undefined], ['an agent’s configuration', { command: 'echo x > .claude/settings.json' }]])(
    '%s is not allowed for good',
    (_, input) => expect(of('Bash', input)).toBeUndefined()
  )
})

describe('a file edit', () => {
  it.each([
    ['Edit', { file_path: 'src/a.ts' }],
    ['Write', { file_path: 'src/new/b.ts' }],
    ['MultiEdit', { path: 'src/a.ts', edits: [] }],
    ['NotebookEdit', { notebook_path: 'n.ipynb' }],
    ['Edit files', { changes: [{ path: 'src/a.ts' }, { path: 'src/b.ts' }] }],
    ['apply_patch', '*** Begin Patch\n*** Update File: src/a.ts\n*** Move to: src/b.ts\n*** End Patch']
  ])('%s inside the folder is every edit there', (tool, input) => expect(of(tool, input)).toEqual({ tool: 'Edit' }))

  it('an absolute path inside counts as inside', () => expect(of('Edit', { file_path: join(cwd, 'src/a.ts') })).toEqual({ tool: 'Edit' }))

  it('outside, it is that file', () => {
    const outside = { tool: 'Edit', what: join(root, 'elsewhere/a.ts') }
    expect(of('Edit', { file_path: '../elsewhere/a.ts' })).toEqual(outside)
    // Through a link of the folder too.
    expect(of('Write', { file_path: 'out/a.ts' })).toEqual(outside)
    expect(of('Edit', { file_path: '~/.zshrc' })).toEqual({ tool: 'Edit', what: '~/.zshrc' })
  })

  it('one file outside among several names them all', () =>
    expect(of('Edit files', { changes: [{ path: 'src/a.ts' }, { path: '../b.ts' }] })).toEqual({ tool: 'Edit', what: [join(root, 'b.ts'), join(cwd, 'src/a.ts')].join('\n') }))

  it.each([
    ['no path', {}],
    ['one it cannot read among several', { changes: [{ path: 'src/a.ts' }, {}] }],
    ['a patch that names no file', { file_path: 'src/a.ts', patch: 'something' }],
    ['an agent’s configuration', { file_path: '.claude/settings.json' }],
    ['instructions deeper in the folder', { file_path: join('src', 'CLAUDE.md') }]
  ])('%s is not allowed for good', (_, input) => expect(of('Edit', input)).toBeUndefined())
})

describe('the other tools', () => {
  it.each([
    ['a site', 'WebFetch', { url: 'https://docs.acme.dev/a?b=1' }, { tool: 'WebFetch', what: 'docs.acme.dev' }],
    ['a site at a port', 'WebFetch', { url: 'http://localhost:3000/' }, { tool: 'WebFetch', what: 'localhost:3000' }],
    ['a connector’s tool', 'mcp__linear__save_issue', { title: 'x' }, { tool: 'mcp__linear__save_issue' }],
    ['the project’s code', 'mcp__qa__run_tests', { change: 'Edited a.ts' }, { tool: 'mcp__qa__run_tests' }],
    ['a browser of the user’s', 'mcp__qa__switch_browser', { change: 'Open as Admin', a: 1 }, { tool: 'mcp__qa__switch_browser', what: '{"a":1,"change":"Open as Admin"}' }],
    ['a setting', 'mcp__settings__change_setting', { change: 'Theme' }, { tool: 'mcp__settings__change_setting', what: '{"change":"Theme"}' }],
    ['any other tool', 'Read', { file_path: '/etc/hosts' }, { tool: 'Read', what: '{"file_path":"/etc/hosts"}' }],
    ['a tool with no input', 'ExitPlanMode', undefined, { tool: 'ExitPlanMode' }]
  ])('%s', (_, tool, input, expected) => expect(of(tool, input)).toEqual(expected))

  it('an address that cannot be read is not allowed for good', () => expect(of('WebFetch', { url: 'not one' })).toBeUndefined())
})

it('matches only the same thing', () => {
  expect(sameAllowance({ tool: 'Bash', what: 'npm test' }, { tool: 'Bash', what: 'npm test' })).toBe(true)
  expect(sameAllowance({ tool: 'Bash', what: 'npm test' }, { tool: 'Bash', what: 'npm test && rm -rf x' })).toBe(false)
  expect(sameAllowance({ tool: 'Edit' }, { tool: 'Edit', what: '/etc/hosts' })).toBe(false)
})

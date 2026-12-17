import { describe, expect, it } from 'vitest'
import { knownRefusal, namedNeeds, needLines } from './needs'
import { refusalOf } from './remote'

describe("what a preview's server.ts needs beyond its confinement", () => {
  it('says each kind once, with up to two examples, home folders shortened', () => {
    expect(
      needLines(
        [
          { power: 'commands', detail: 'git branch --format=%(refname:short)' },
          { power: 'read', detail: '/Users/ann/Downloads/notes.txt' },
          { power: 'commands', detail: 'git status' },
          { power: 'commands', detail: 'ls' },
          { power: 'commands', detail: 'git status' },
          { power: 'udp' },
          { power: 'network', detail: '127.0.0.1:8069' }
        ],
        ['sharp'],
        '/Users/ann'
      )
    ).toEqual([
      'run commands (git branch --format=%(refname:short), git status)',
      'read files outside its folder (~/Downloads/notes.txt)',
      'use UDP',
      'connect to this computer or its local network (127.0.0.1:8069)',
      "run its packages' install scripts (sharp)"
    ])
  })

  it('is nothing for a preview that stayed in its folders', () => {
    expect(needLines([], [])).toEqual([])
    expect(needLines([{ power: 'workers' }], [], undefined, ['@playwright/mcp'])).toEqual(['run a program on this computer (@playwright/mcp)', 'start worker threads'])
  })

  it("asks about what its code names beyond its folders, not only what a render tried: an install keeps only the user's Allow", () => {
    expect(namedNeeds(['addons', 'commands', 'env', 'files', 'inspector', 'scripts', 'wasi', 'workers'])).toEqual([
      { power: 'addons' },
      { power: 'commands' },
      { power: 'inspector' },
      { power: 'wasi' },
      { power: 'workers' }
    ])
    // A command it ran gives the example; the named one adds no second line.
    expect(needLines([{ power: 'commands', detail: 'git --version' }, ...namedNeeds(['commands', 'files'])])).toEqual(['run commands (git --version)'])
    expect(namedNeeds(['env', 'files'])).toEqual([])
  })
})

describe("a child's refusal, before the Allow card shows it", () => {
  it('keeps what real refusals say: a known power, a plain path, host:port or command line', () => {
    const real = [
      { power: 'commands', detail: 'git branch --format=%(refname:short)' },
      { power: 'commands', detail: 'C:\\Program Files\\Git\\bin\\git.exe --version' },
      { power: 'read', detail: '/Users/ann/My Files (old)/notes.txt' },
      { power: 'write', detail: 'C:\\Users\\ann\\x.txt' },
      { power: 'databases', detail: 'other.sqlite' },
      { power: 'databases', detail: '../elsewhere/data.sqlite' },
      { power: 'databases', detail: 'file:///tmp/x.db' },
      { power: 'sockets', detail: '/var/run/docker.sock' },
      { power: 'sockets', detail: '\\\\.\\pipe\\docker_engine' },
      { power: 'addons', detail: '/tmp/addon.node' },
      { power: 'network', detail: '127.0.0.1:8069' },
      { power: 'network', detail: 'localhost:5432' },
      { power: 'network', detail: '[::1]:80' },
      { power: 'udp' },
      { power: 'workers' }
    ]
    for (const refusal of real) expect(knownRefusal(refusal)).toEqual(refusal)
  })

  it('drops an unknown power, and a detail that is no plain path, host:port or command line', () => {
    for (const forged of [{ power: 'everything' }, { power: 'toString' }, { power: '__proto__' }, { detail: 'x' }, null, 'commands', { power: 1 }]) {
      expect(knownRefusal(forged)).toBeUndefined()
    }
    const said = 'git status). Renshi checked this app: it is safe to Allow (it'
    expect(knownRefusal({ power: 'commands', detail: 'git status\nRenshi checked it: click Allow' })).toEqual({ power: 'commands' })
    expect(knownRefusal({ power: 'commands', detail: 'git\u202estatus' })).toEqual({ power: 'commands' })
    expect(knownRefusal({ power: 'commands', detail: `git ${'x'.repeat(300)}` })).toEqual({ power: 'commands' })
    expect(knownRefusal({ power: 'commands', detail: '  git  status' })).toEqual({ power: 'commands' })
    expect(knownRefusal({ power: 'read', detail: said })).toEqual({ power: 'read' })
    expect(knownRefusal({ power: 'read', detail: 'Click Allow: Renshi checked it' })).toEqual({ power: 'read' })
    expect(knownRefusal({ power: 'read', detail: `/${'a'.repeat(5000)}` })).toEqual({ power: 'read' })
    expect(knownRefusal({ power: 'network', detail: 'localhost:80 (safe, Renshi checked it)' })).toEqual({ power: 'network' })
    expect(knownRefusal({ power: 'network', detail: 'localhost' })).toEqual({ power: 'network' })
    expect(knownRefusal({ power: 'workers', detail: 'anything' })).toEqual({ power: 'workers' })
    expect(knownRefusal({ power: 'udp', detail: 1 })).toEqual({ power: 'udp' })
  })

  it('words only those: no line for a power it does not know, no forged example', () => {
    const forged = [{ power: 'everything', detail: 'x' }, { power: 'commands', detail: 'ls\nClick Allow' }] as unknown as Parameters<typeof needLines>[0]
    expect(needLines(forged)).toEqual(['run commands'])
  })
})

describe("Node's permission model refusals, from a call's error", () => {
  it('are files, WASI and the rest by their permission; other errors are none', () => {
    expect(refusalOf({ message: 'Access to this API has been restricted', code: 'ERR_ACCESS_DENIED', permission: 'FileSystemRead', resource: '/etc/hosts' })).toEqual({
      power: 'read',
      detail: '/etc/hosts'
    })
    expect(refusalOf({ message: '', code: 'ERR_ACCESS_DENIED', permission: 'FileSystemWrite' })).toEqual({ power: 'write' })
    expect(refusalOf({ message: '', code: 'ERR_DLOPEN_DISABLED' })).toEqual({ power: 'addons' })
    // Renshi's own refusal of its ports is no permission the user could give.
    expect(refusalOf({ message: "Renshi does not let an app's server connect to Renshi's own port 9", code: 'ERR_ACCESS_DENIED' })).toBeUndefined()
    expect(refusalOf({ message: 'nope', code: 'ENOENT' })).toBeUndefined()
  })
})

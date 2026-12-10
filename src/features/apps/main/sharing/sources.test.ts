import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const userData = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({ app: { getPath: () => userData.dir, getAppPath: () => userData.dir, isPackaged: false, getVersion: () => '0' } }))
userData.dir = mkdtempSync(join(tmpdir(), 'renshi-app-sources-'))

const { appOfFiles, artifactApp, setArtifactApp } = await import('./sources')

describe('app-sources.json that cannot be read', () => {
  it('is kept aside, and recording a new source leaves the copy alone', () => {
    const file = join(userData.dir, 'app-sources.json')
    writeFileSync(file, '{"artifact:s1:a1": {"app": "you/board", "base": "abc1')
    setArtifactApp({ sessionId: 's2', artifactId: 'a2' }, { app: 'you/other', base: 'def' })
    const [copy] = readdirSync(userData.dir).filter((f) => f.startsWith('app-sources.json.corrupt-'))
    expect(copy).toBeDefined()
    expect(readFileSync(join(userData.dir, copy!), 'utf8')).toBe('{"artifact:s1:a1": {"app": "you/board", "base": "abc1')
    expect(artifactApp({ sessionId: 's2', artifactId: 'a2' })).toMatchObject({ app: 'you/other', base: 'def' })
  })
})

describe('the installed app a folder the agent wrote holds (appOfFiles)', () => {
  const owned = [
    { id: 'you/ado', name: 'ADO' },
    { id: 'acme/board', name: 'Board' },
    { id: 'you/board', name: 'Board' }
  ]

  it('is the one its package.json names, when the user may change it', () => {
    expect(appOfFiles({ id: 'you/ado', name: 'ADO' }, owned)).toBe('you/ado')
    expect(appOfFiles({ id: 'acme/board', name: 'Board' }, owned)).toBe('acme/board')
  })

  it('is no app when that id is not one the user may change, or not installed', () => {
    expect(appOfFiles({ id: 'vqa/linear', name: 'ADO' }, owned)).toBeUndefined()
    expect(appOfFiles({ id: 'you/gone', name: 'ADO' }, owned)).toBeUndefined()
  })

  it('without an id, is the only one of its name', () => {
    expect(appOfFiles({ name: 'ADO' }, owned)).toBe('you/ado')
    expect(appOfFiles({ name: 'Board' }, owned)).toBeUndefined()
    expect(appOfFiles({ name: 'Sprint bugs' }, owned)).toBeUndefined()
    expect(appOfFiles({ name: 'ADO' }, [])).toBeUndefined()
  })
})

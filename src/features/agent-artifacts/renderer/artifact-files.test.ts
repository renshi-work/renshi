import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArtifactFile, ArtifactWriteResult } from '../shared'

const client = vi.hoisted(() => {
  const read = vi.fn()
  const writeText = vi.fn()
  const anything: unknown = new Proxy(() => undefined, { get: () => anything })
  vi.stubGlobal('window', { api: new Proxy({}, { get: (_, name) => (name === 'agentArtifacts' ? { read, writeText } : anything) }), addEventListener: () => undefined })
  return { read, writeText }
})
const { artifactFileId, artifactsAdapter } = await import('./artifact-files')

describe('the artifacts as open files', () => {
  const adapter = artifactsAdapter('s1')
  const text = (text: string, mtime: number): ArtifactFile => ({ kind: 'text', text, mtime, size: text.length })
  beforeEach(() => void vi.clearAllMocks())

  it('names a file by its artifact and its path, "" for one at the top', async () => {
    client.read.mockResolvedValue(text('a', 12.25))
    expect(await adapter.read(artifactFileId('a1', 'src/a b.ts'))).toEqual({ kind: 'text', text: 'a', version: '12.25', size: 1 })
    expect(client.read).toHaveBeenCalledWith('s1', 'a1', 'src/a b.ts')
    await adapter.read(artifactFileId('a1', ''))
    expect(client.read).toHaveBeenLastCalledWith('s1', 'a1', '')
  })

  it('saves against the time it was read at, exactly, and 0 for a deleted file', async () => {
    client.writeText.mockResolvedValue({ mtime: 1765800000123.5 } satisfies ArtifactWriteResult)
    expect(await adapter.write!('a1/a.ts', 'b', '1765800000000.25')).toEqual({ ok: true, version: '1765800000123.5' })
    expect(client.writeText).toHaveBeenCalledWith('s1', 'a1', 'a.ts', 'b', 1765800000000.25)
    await adapter.write!('a1/a.ts', 'b', null)
    expect(client.writeText).toHaveBeenLastCalledWith('s1', 'a1', 'a.ts', 'b', 0)
  })

  it('gives what the agent wrote when it was first', async () => {
    client.writeText.mockResolvedValue({ mtime: 9, conflict: true } satisfies ArtifactWriteResult)
    client.read.mockResolvedValue(text('theirs', 9))
    expect(await adapter.write!('a1/', 'mine', '5')).toEqual({ ok: false, by: 'agent', disk: { kind: 'text', text: 'theirs', version: '9', size: 6 } })
  })
})

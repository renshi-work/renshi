import '../test-window-api'
import { describe, expect, it } from 'vitest'
import type { SessionData } from '../../../shared/core/sessions'
import { revealTarget } from './reveal'

const data = {
  meta: { cwd: '/repo/' },
  agentArtifacts: [{ id: 'doc' }],
  artifacts: [
    { kind: 'artifact-ref', id: 'ref', artifactId: 'doc', file: 'notes/a.md' },
    { kind: 'artifact-ref', id: 'whole', artifactId: 'doc', file: '' },
    { kind: 'test-batch', id: 'batch' },
    { kind: 'test-cases', id: 'cases' },
    { kind: 'download', id: 'dl' },
    { kind: 'upload', id: 'up' },
    { kind: 'file-ref', id: 'inside', type: 'file', path: '/repo/src/a.ts', file: 'src/a.ts' },
    { kind: 'file-ref', id: 'outside', type: 'file', path: '/app/src/a.ts', file: 'app/src/a.ts' },
    { kind: 'file-ref', id: 'folder', type: 'folder', path: '/repo/src', file: 'src' },
    { kind: 'upload-ref', id: 'part', uploadId: 'up', file: '' },
    { kind: 'screenshot', id: 'shot' }
  ]
} as unknown as SessionData

describe('revealTarget', () => {
  it('shows an agent artifact in Artifacts, with what to open inside it when asked', () => {
    expect(revealTarget({ id: 'doc' }, data)).toEqual({ tab: 'artifacts', item: { id: 'doc', file: undefined } })
    expect(revealTarget({ id: 'doc', file: '' }, data)).toEqual({ tab: 'artifacts', item: { id: 'doc', file: '' } })
    expect(revealTarget({ id: 'ref' }, data)).toEqual({ tab: 'artifacts', item: { id: 'doc', file: 'notes/a.md' } })
    expect(revealTarget({ id: 'whole' }, data)).toEqual({ tab: 'artifacts', item: { id: 'doc', file: undefined } })
  })

  it('shows each Attachable in its tab', () => {
    expect(revealTarget({ id: 'batch' }, data)).toEqual({ tab: 'batches', item: { id: 'batch' } })
    expect(revealTarget({ id: 'cases' }, data)).toEqual({ tab: 'tests' })
    expect(revealTarget({ id: 'dl' }, data)).toEqual({ tab: 'downloads', item: { id: 'dl' } })
    expect(revealTarget({ id: 'up' }, data)).toEqual({ tab: 'uploads', item: { id: 'up' } })
    expect(revealTarget({ id: 'part' }, data)).toEqual({ tab: 'uploads', item: { id: 'up', file: '' } })
    expect(revealTarget({ id: 'shot' }, data)).toEqual({ tab: 'captures', item: { id: 'shot' } })
    expect(revealTarget({ id: 'gone' }, data)).toBeNull()
  })

  it('selects a referenced file in Files only when it is a file of the session folder', () => {
    expect(revealTarget({ id: 'inside' }, data)).toEqual({ tab: 'files', item: { id: 'src/a.ts' } })
    expect(revealTarget({ id: 'outside' }, data)).toEqual({ tab: 'files', item: undefined })
    expect(revealTarget({ id: 'folder' }, data)).toEqual({ tab: 'files', item: undefined })
  })
})

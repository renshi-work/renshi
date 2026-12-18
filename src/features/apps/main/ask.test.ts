import { describe, expect, it, vi } from 'vitest'
import type { AppObject } from '../shared'
import { askAgent } from './ask'

const object: AppObject = {
  title: '12 selected',
  text: '',
  set: { of: 'selection', count: 12, at: 1, rows: [] },
  source: { kind: 'installation', installationId: 'mail-1' }
}

function host() {
  const attach = vi.fn(() => 'item-1')
  const sendOwn = vi.fn(async () => {})
  return { attach, sendOwn, host: { sessionApps: () => ({ attach }), sendOwn } }
}

describe('Ask agent (apps.ask)', () => {
  it('keeps the item in the session, out of the draft, and sends it with the words on their own', async () => {
    const t = host()
    await askAgent(t.host, 'c1' as never, object, '  Which are unpaid? ')
    expect(t.attach).toHaveBeenCalledWith('c1', object, undefined, { draft: false })
    expect(t.sendOwn).toHaveBeenCalledWith('c1', [{ artifactId: 'item-1' }, { text: ' Which are unpaid?' }])
  })

  it('sends the words alone, or the item alone', async () => {
    const t = host()
    await askAgent(t.host, 'c1' as never, null, 'Hello')
    expect(t.sendOwn).toHaveBeenLastCalledWith('c1', [{ text: 'Hello' }])
    await askAgent(t.host, 'c1' as never, object, '')
    expect(t.sendOwn).toHaveBeenLastCalledWith('c1', [{ artifactId: 'item-1' }])
  })

  it('refuses nothing to send, and a file', async () => {
    const t = host()
    await expect(askAgent(t.host, 'c1' as never, null, ' ')).rejects.toThrow('Write a message')
    await expect(askAgent(t.host, 'c1' as never, { ...object, file: { name: 'a.pdf', data: 'AA==' } }, 'x')).rejects.toThrow('file')
    expect(t.sendOwn).not.toHaveBeenCalled()
  })
})

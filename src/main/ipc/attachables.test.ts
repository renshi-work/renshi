import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Attachable } from '../../shared/attachables'
import type { ChatId } from '../../shared/core/ids'
import { attachablesHandlers, type AttachablesLedger, type AttachablesResolvers } from './attachables'

const chat = 'c1' as ChatId

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'renshi-attachables-ipc-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** A screenshot's folder under a session files folder (served files must stay inside `.renshi`). */
const shotDir = () => join(root, '.renshi', 'sessions', 's1', 'screenshots', 'a1')

/** A ledger whose calls are recorded; `require` gives a screenshot in `shotDir`, else throws. */
function fakeLedger(calls: string[]): AttachablesLedger {
  const shot = { kind: 'screenshot', id: 'a1', dir: shotDir(), createdAt: 0 } as unknown as Attachable
  return {
    attach: vi.fn((chatId: ChatId, id: string, attached: boolean) => (calls.push(`attach ${chatId} ${id} ${attached}`), true)),
    hold: vi.fn((ids: Iterable<string>) => void calls.push(`hold ${[...ids].join(',')}`)),
    delete: vi.fn((id: string) => (calls.push(`delete ${id}`), undefined)),
    require: (id: string) => {
      if (id !== 'a1') throw new Error('That artifact was deleted.')
      return shot
    }
  }
}

function resolvers(calls: string[]): AttachablesResolvers {
  const ledger = fakeLedger(calls)
  return {
    ledgerOf: (id) => (calls.push(`session ${id}`), ledger),
    ledgerOfChat: (id) => (calls.push(`chat ${id}`), ledger),
    releaseClipboards: () => void calls.push('release'),
    reveal: (a) => void calls.push(`reveal ${a.id}`)
  }
}

describe('attachablesHandlers', () => {
  it("reaches the chat's or session's ledger through the resolvers", async () => {
    const calls: string[] = []
    const handlers = attachablesHandlers(resolvers(calls))
    await handlers.attach(chat, 'a1', true)
    await handlers.delete('s1', 'a1')
    await handlers.reveal('s1', 'a1')
    expect(calls).toEqual(['chat c1', 'attach c1 a1 true', 'session s1', 'delete a1', 'session s1', 'reveal a1'])
  })

  it("releases every session's clipboard once the chat is found, then holds the new copy", async () => {
    const calls: string[] = []
    const handlers = attachablesHandlers(resolvers(calls))
    await handlers.hold(chat, ['a1', 'a2'])
    expect(calls).toEqual(['chat c1', 'release', 'hold a1,a2'])
    const gone = attachablesHandlers({
      ...resolvers(calls),
      ledgerOfChat: () => {
        throw new Error('That chat is closed or no longer exists.')
      }
    })
    await expect(gone.hold(chat, ['a3'])).rejects.toThrow('That chat is closed or no longer exists.')
    expect(calls).toEqual(['chat c1', 'release', 'hold a1,a2'])
  })

  it('gives an image of a kept or sent one as a data URL, and null for a deleted one or a missing file', async () => {
    mkdirSync(shotDir(), { recursive: true })
    writeFileSync(join(shotDir(), 'step-1.png'), Buffer.from([137, 80, 78, 71]))
    const handlers = attachablesHandlers(resolvers([]))
    expect(await handlers.image('s1', 'a1', 'step-1.png')).toBe(`data:image/png;base64,${Buffer.from([137, 80, 78, 71]).toString('base64')}`)
    expect(await handlers.image('s1', 'a1', 'step-2.png')).toBeNull()
    expect(await handlers.image('s1', 'gone', 'step-1.png')).toBeNull()
  })

  it('refuses every call while the window is closed', async () => {
    const closed = () => {
      throw new Error('The window is closed.')
    }
    const handlers = attachablesHandlers({ ledgerOf: closed, ledgerOfChat: closed, releaseClipboards: closed, reveal: closed })
    await expect(handlers.attach(chat, 'a1', false)).rejects.toThrow('The window is closed.')
    await expect(handlers.reveal('s1', 'a1')).rejects.toThrow('The window is closed.')
  })
})

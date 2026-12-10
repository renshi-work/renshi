import { describe, expect, it } from 'vitest'
import { MAX_OPEN_CHATS } from '../../../shared/chats'
import type { ChatId } from '../../../shared/core/ids'
import type { ChatMeta } from '../../../shared/core/sessions'
import { chatsFull, chatTargetKey, severalChats, type ChatTargets } from './chat-targets'

const chat = (n: number) => ({ id: `c${n}` as ChatId, slot: n, name: `Chat ${n}` }) as ChatMeta

const targets = (count: number): ChatTargets => {
  const chats = Array.from({ length: count }, (_, i) => chat(i + 1))
  return { chats, current: chats[0].id, show: () => {}, newChat: () => {} }
}

const enter = (mods: Partial<Record<'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey', boolean>>, key = 'Enter') =>
  ({ key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods }) as KeyboardEvent

describe('severalChats', () => {
  it('names the default chat only when another open chat could be meant', () => {
    expect(severalChats(null)).toBe(false)
    expect(severalChats(targets(1))).toBe(false)
    expect(severalChats(targets(2))).toBe(true)
  })
})

describe('chatsFull', () => {
  it('is full at the cap of open chats', () => {
    expect(chatsFull(targets(MAX_OPEN_CHATS - 1))).toBe(false)
    expect(chatsFull(targets(MAX_OPEN_CHATS))).toBe(true)
  })
})

describe('chatTargetKey', () => {
  it('reads ⌘↵ / Ctrl+Enter as the default chat, with Shift the menu, with Alt a new chat', () => {
    expect(chatTargetKey(enter({ metaKey: true }))).toBe('default')
    expect(chatTargetKey(enter({ ctrlKey: true }))).toBe('default')
    expect(chatTargetKey(enter({ metaKey: true, shiftKey: true }))).toBe('menu')
    expect(chatTargetKey(enter({ ctrlKey: true, altKey: true }))).toBe('new')
  })

  it('ignores Enter without ⌘ / Ctrl and other keys', () => {
    expect(chatTargetKey(enter({}))).toBeNull()
    expect(chatTargetKey(enter({ shiftKey: true }))).toBeNull()
    expect(chatTargetKey(enter({ metaKey: true }, 'a'))).toBeNull()
  })
})

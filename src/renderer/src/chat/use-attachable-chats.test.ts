import { describe, expect, it } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { ChatMeta, SessionMeta } from '../../../shared/core/sessions'
import { NO_PROJECT } from '../../../shared/core/no-project'
import { attachableChats } from './use-attachable-chats'

const chat = (id: string, more: Partial<ChatMeta> = {}) => ({ id: id as ChatId, slot: 1, name: `Chat ${id}`, status: 'idle', ...more }) as ChatMeta
const session = (id: string, updatedAt: number, chats: ChatMeta[], more: Partial<SessionMeta> = {}) =>
  ({ id, title: `Session ${id}`, project: '/work/shop', updatedAt, chats, activeChat: chats[0].id, ...more }) as SessionMeta
const PROJECTS = [{ path: '/work/shop', name: 'Shop' }]

describe('attachableChats (what an app lists under "Chats in progress")', () => {
  it('the open chats, latest sessions first; "Session › Chat" only with several open; the project by its name', () => {
    const one = session('a', 1, [chat('a1')])
    const two = session('b', 2, [chat('b1'), chat('b2'), chat('b3', { closedAt: 5 })], { project: NO_PROJECT })
    expect(attachableChats([one, two], PROJECTS).map((c) => [c.id, c.name, c.session, c.project])).toEqual([
      ['b1', 'Session b › Chat b1', 'b', 'No project'],
      ['b2', 'Session b › Chat b2', 'b', 'No project'],
      ['a1', 'Session a', 'a', 'Shop']
    ])
  })

  it('each with its dot: at work, waiting on the user (approval, question, paused queue), stopped, done unseen, at rest', () => {
    const chats = [
      chat('run', { status: 'running' }),
      chat('ask', { waiting: true, waitingFor: 'question' }),
      chat('paused', { queued: 2, queuePaused: true }),
      chat('err', { status: 'error' }),
      chat('done', { unread: true }),
      chat('rest')
    ]
    expect(attachableChats([session('s', 1, chats)], PROJECTS).map((c) => [c.id, c.status])).toEqual([
      ['run', 'running'],
      ['ask', 'waiting'],
      ['paused', 'waiting'],
      ['err', 'error'],
      ['done', 'done'],
      ['rest', 'idle']
    ])
  })

  it('the chat on screen first and marked; settled sessions left out, unless on screen', () => {
    const settled = session('old', 9, [chat('old1'), chat('old2')], { settledAt: 8 })
    const list = attachableChats([session('a', 1, [chat('a1')]), settled, session('b', 2, [chat('b1')])], PROJECTS, 'old2' as ChatId)
    expect(list.map((c) => [c.id, c.onScreen])).toEqual([
      ['old2', true],
      ['b1', false],
      ['a1', false]
    ])
  })

  it('at most 12, the chat on screen kept even when it is older', () => {
    const many = Array.from({ length: 14 }, (_, i) => session(`s${i}`, 100 - i, [chat(`s${i}c`)]))
    const list = attachableChats(many, PROJECTS, 's13c' as ChatId)
    expect(list).toHaveLength(12)
    expect(list[0].id).toBe('s13c')
    expect(list.at(-1)!.id).toBe('s10c')
  })

  it('the new session page on screen first, marked as a draft: its chat is the unsent message', () => {
    const page = session('d', 0, [chat('d1')], { title: 'New session', draft: { separate: false, git: true } })
    const list = attachableChats([session('a', 1, [chat('a1')])], PROJECTS, 'd1' as ChatId, page)
    expect(list.map((c) => [c.id, c.name, c.project, c.onScreen, c.draft])).toEqual([
      ['d1', 'New session', 'Shop', true, true],
      ['a1', 'Session a', 'Shop', false, undefined]
    ])
  })
})

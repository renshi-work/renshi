import { describe, expect, it } from 'vitest'
import type { Attachable } from './attachables'
import { FIXTURES } from './attachables/test-fixtures'
import { NEW_APP_TITLE, NEW_SESSION_TITLE, SETTLE_AFTER_MS, chatBarLayout, chatTargetName, chatClosable, chatEmpty, chatUnsentBranch, needsYou, sessionBlank, sessionMovable, sessionStarted, settleRefusal, shouldAutoSettle } from './chats'
import type { ChatId } from './core/ids'
import type { ChatMeta, SessionMeta } from './core/sessions'

const chatId = 'c1' as ChatId
const chat: ChatMeta = {
  id: chatId,
  sessionId: 's1',
  name: 'Chat 1',
  autoName: true,
  slot: 1,
  provider: 'claude',
  permissionMode: 'ask',
  status: 'idle',
  createdAt: 0,
  lastActiveAt: 0
}
const meta: SessionMeta = { id: 's1', title: NEW_SESSION_TITLE, project: '/repo', cwd: '/repo', createdAt: 0, updatedAt: 0, chats: [chat], activeChat: chatId }
const session = (artifacts: Attachable[]) => ({ meta, findings: [], artifacts, agentArtifacts: [], chats: { [chatId]: { items: [] } } })
const fixture = (id: string) => FIXTURES.find((a) => a.id === id)!

describe('sessionMovable', () => {
  it('a blank session moves', () => {
    expect(sessionMovable(session([]))).toBe(true)
    expect(sessionBlank(session([]))).toBe(true)
  })
  it('"New app" is a placeholder title too: still blank', () => {
    expect(sessionBlank({ ...session([]), meta: { ...meta, title: NEW_APP_TITLE } })).toBe(true)
  })
  it("apps' items in its unsent first message move with it, but it is no longer blank", () => {
    const item = { ...fixture('issue'), sent: undefined } as Attachable
    expect(sessionMovable(session([item]))).toBe(true)
    expect(sessionBlank(session([item]))).toBe(false)
  })
  it('a draft moves whatever is attached, but not while it is being created', () => {
    const draft = { ...session(FIXTURES), meta: { ...meta, draft: { separate: true, git: true } } }
    expect(sessionMovable(draft)).toBe(true)
    expect(sessionMovable({ ...draft, meta: { ...draft.meta, chats: [{ ...chat, status: 'running' }] } })).toBe(false)
  })
  it('a sent app item keeps it in place', () => {
    expect(sessionMovable(session([{ ...fixture('issue'), sent: true } as Attachable]))).toBe(false)
  })
  it('comments on its folder\'s files keep it in place', () => {
    const commented = { ...session([]), fileComments: [{}] }
    expect(sessionMovable(commented)).toBe(false)
    expect(sessionBlank(commented)).toBe(false)
  })
  it('files the user edited in its folder keep it in place', () => {
    const edited = { ...session([]), meta: { ...meta, filesEdited: true as const } }
    expect(sessionMovable(edited)).toBe(false)
    expect(sessionBlank(edited)).toBe(false)
  })
  it('any other kind keeps it in place', () => {
    for (const a of FIXTURES.filter((x) => x.kind !== 'app-item')) expect(sessionMovable(session([a])), a.id).toBe(false)
  })
})

describe('chatClosable', () => {
  it('the last open chat and a running one stay', () => {
    expect(chatClosable(chat, 1)).toBe(false)
    expect(chatClosable(chat, 2)).toBe(true)
    expect(chatClosable({ ...chat, status: 'running' }, 3)).toBe(false)
  })
})

describe('chatBarLayout', () => {
  const chats = (n: number) => Array.from({ length: n }, (_, i) => ({ ...chat, id: `c${i + 1}` as ChatId, slot: i + 1 }))
  const closed = [{ ...chat, id: 'c9' as ChatId, slot: 9, closedAt: 1 }]
  it('one chat: no pills, the New chat button', () => {
    expect(chatBarLayout(chats(1), [])).toEqual({ pills: false, newChat: true, plus: false, full: false, closedChats: false })
    expect(chatBarLayout(chats(1), closed)).toMatchObject({ pills: false, newChat: true, closedChats: true })
  })
  it('two chats: pills and the bare +', () => {
    expect(chatBarLayout(chats(2), [])).toEqual({ pills: true, newChat: false, plus: true, full: false, closedChats: false })
    expect(chatBarLayout(chats(2), closed).closedChats).toBe(true)
  })
  it('six chats: full, the + stays', () => {
    expect(chatBarLayout(chats(6), [])).toEqual({ pills: true, newChat: false, plus: true, full: true, closedChats: false })
    expect(chatBarLayout(chats(6), closed)).toMatchObject({ full: true, closedChats: true })
  })
})

describe('sessionStarted', () => {
  it('a renamed session with no message has not started, though it no longer moves', () => {
    const renamed = { ...session([]), meta: { ...meta, title: 'Checkout' } }
    expect(sessionMovable(renamed)).toBe(false)
    expect(sessionStarted(renamed)).toBe(false)
  })
  it('a user message or an agent that ran starts it', () => {
    const sent = { ...session([]), chats: { [chatId]: { items: [{ id: 'u1', kind: 'user' as const, text: 'Go', ts: 0 }] } } }
    expect(sessionStarted(sent)).toBe(true)
    expect(sessionStarted({ ...session([]), meta: { ...meta, chats: [{ ...chat, providerSessionId: 'x' }] } })).toBe(true)
  })
})

describe('shouldAutoSettle', () => {
  const now = 100 * SETTLE_AFTER_MS
  const s = (patch: Partial<SessionMeta> = {}, chatPatch: Partial<ChatMeta> = {}): SessionMeta => ({
    ...meta,
    updatedAt: now,
    activityAt: now,
    chats: [{ ...chat, ...chatPatch }],
    ...patch
  })

  it('settles after 14 quiet days, counted from the last activity (else the last change)', () => {
    expect(shouldAutoSettle(s({ activityAt: now - SETTLE_AFTER_MS }), now)).toBe(true)
    expect(shouldAutoSettle(s({ activityAt: now - SETTLE_AFTER_MS + 1 }), now)).toBe(false)
    expect(shouldAutoSettle(s({ activityAt: undefined, updatedAt: now - SETTLE_AFTER_MS }), now)).toBe(true)
    // A recent change does not count when the activity is old: streaming and showing a chat move `updatedAt`.
    expect(shouldAutoSettle(s({ activityAt: now - SETTLE_AFTER_MS, updatedAt: now }), now)).toBe(true)
  })
  it('leaves a merged or closed pull request alone: that settles on the change itself (Session.pullRequestSeen)', () => {
    expect(shouldAutoSettle(s({ pullRequest: 'merged' }), now)).toBe(false)
    expect(shouldAutoSettle(s({ pullRequest: 'closed' }), now)).toBe(false)
  })
  it('never while a chat is unread, works, needs the user or holds a queue, nor when it is settled already', () => {
    const old = { activityAt: 0 }
    expect(shouldAutoSettle(s(old, { unread: true }), now)).toBe(false)
    expect(shouldAutoSettle(s(old, { status: 'running' }), now)).toBe(false)
    expect(shouldAutoSettle(s(old, { waiting: true }), now)).toBe(false)
    expect(shouldAutoSettle(s(old, { status: 'error' }), now)).toBe(false)
    expect(shouldAutoSettle(s(old, { queued: 2, queuePaused: true }), now)).toBe(false)
    expect(shouldAutoSettle(s({ ...old, settledAt: 1 }), now)).toBe(false)
    // A closed chat's state does not hold it.
    expect(shouldAutoSettle(s(old, { unread: true, closedAt: 1 }), now)).toBe(true)
    expect(shouldAutoSettle(s(old, { status: 'error', closedAt: 1 }), now)).toBe(true)
  })
})

describe('needsYou and settleRefusal', () => {
  const s = (chatPatch: Partial<ChatMeta> = {}): SessionMeta => ({ ...meta, chats: [{ ...chat, ...chatPatch }] })

  it('needs the user for an approval, a question or an error, in an open chat only', () => {
    expect(needsYou(s({ waiting: true, waitingFor: 'approval' }))).toBe(true)
    expect(needsYou(s({ waiting: true, waitingFor: 'question' }))).toBe(true)
    expect(needsYou(s({ status: 'error' }))).toBe(true)
    expect(needsYou(s({ status: 'running' }))).toBe(false)
    expect(needsYou(s({ unread: true }))).toBe(false)
    expect(needsYou(s({ queued: 1, queuePaused: true }))).toBe(false)
    expect(needsYou(s({ status: 'error', closedAt: 1 }))).toBe(false)
  })
  it('refuses to settle a session that needs the user, works or holds a queue', () => {
    expect(settleRefusal(s())).toBeUndefined()
    expect(settleRefusal(s({ unread: true }))).toBeUndefined()
    expect(settleRefusal(s({ status: 'error' }))).toMatch(/Answer/)
    expect(settleRefusal(s({ waiting: true, waitingFor: 'question' }))).toMatch(/Answer/)
    expect(settleRefusal(s({ status: 'running' }))).toMatch(/Wait/)
    expect(settleRefusal(s({ queued: 2, queuePaused: true }))).toMatch(/queued/)
  })
})

describe('chatUnsentBranch', () => {
  const branch = { from: 'c0' as ChatId, fromName: 'Chat 0', items: 2 }
  const copied = [
    { id: 'u1', kind: 'user' as const, text: 'Check', ts: 1 },
    { id: 'a1', kind: 'assistant' as const, text: 'Done', ts: 2 }
  ]

  it('holds for a branch with only its copied turns, even an Edit on the first message', () => {
    expect(chatUnsentBranch({ ...chat, branch }, { items: copied })).toBe(true)
    expect(chatUnsentBranch({ ...chat, branch: { ...branch, items: 0 } }, { items: [] })).toBe(true)
  })

  it('fails once the agent carried on with variables the user entered, not for another notice', () => {
    const notice = { id: 'n1', kind: 'notice' as const, level: 'info' as const, text: 'Set: TEST_EMAIL', ts: 3 }
    expect(chatUnsentBranch({ ...chat, branch }, { items: [...copied, { ...notice, resumed: true }] })).toBe(false)
    expect(chatUnsentBranch({ ...chat, branch }, { items: [...copied, notice] })).toBe(true)
    // One copied from the source chat is not this chat's.
    expect(chatUnsentBranch({ ...chat, branch: { ...branch, items: 3 } }, { items: [...copied, { ...notice, resumed: true }] })).toBe(true)
  })

  it('fails once a message was sent, for a chat not branched, a closed or a running one', () => {
    expect(chatUnsentBranch({ ...chat, branch }, { items: [...copied, { id: 'u2', kind: 'user', text: 'More', ts: 3 }] })).toBe(false)
    expect(chatUnsentBranch(chat, { items: [] })).toBe(false)
    expect(chatUnsentBranch({ ...chat, branch, closedAt: 1 }, { items: copied })).toBe(false)
    expect(chatUnsentBranch({ ...chat, branch, status: 'running' }, { items: copied })).toBe(false)
  })
})

describe('chatEmpty', () => {
  it('holds for a fresh chat, never for a branch, even one with nothing copied', () => {
    expect(chatEmpty(chat, { items: [] })).toBe(true)
    expect(chatEmpty({ ...chat, branch: { from: 'c0' as ChatId, fromName: 'Chat 0', items: 0 } }, { items: [] })).toBe(false)
  })
})

describe('chatTargetName', () => {
  it("is the session's title, with the chat's name only while several chats are open", () => {
    const meta = (chats: Partial<ChatMeta>[]) => ({ title: 'Guest checkout', chats }) as SessionMeta
    expect(chatTargetName(meta([{ name: 'Chat 1' }]), { name: 'Chat 1' })).toBe('Guest checkout')
    expect(chatTargetName(meta([{ name: 'Chat 1' }, { name: 'Repro', closedAt: 1 }]), { name: 'Chat 1' })).toBe('Guest checkout')
    expect(chatTargetName(meta([{ name: 'Chat 1' }, { name: 'Repro' }]), { name: 'Repro' })).toBe('Guest checkout › Repro')
  })
})

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import { ChatResults } from './chat-results'
import { resultsHandlers } from './handlers'
import { ResultPages } from './pages'
import { ResultStore } from './store'

/** What the window asks of a chat's pages: a kept page registered again (the tool never called), closed on unmount. */

let dir: string
let store: ResultStore
let pages: ResultPages
const chatId = 's1-c1' as ChatId

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'renshi-result-handlers-'))
  store = new ResultStore(dir)
  pages = new ResultPages()
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function handlers() {
  const results = new ChatResults({ source: () => undefined, store: () => store, mark: () => {}, track: () => {} })
  return resultsHandlers({ chat: () => ({ sessionId: 's1', results }), pages })
}

describe('resultsHandlers', () => {
  it('registers a kept page with its input and result, from what was kept alone', async () => {
    store.savePage('toolu_1', { server: 'mobbin', uri: 'ui://mobbin/a.html', input: { query: 'tasks' } }, { html: '<p>a</p>', csp: { resourceDomains: ['https://mobbin.com'] } })
    store.saveResult('toolu_1', { content: [{ type: 'text', text: '8' }] })
    store.saveHeight('toolu_1', 300)
    const opened = await handlers().open({ chatId, callId: 'toolu_1' })
    expect(opened).toEqual({
      page: { url: expect.stringMatching(/^renshi-result:\/\/r[0-9a-f]{40}\/[0-9a-f-]+$/), sites: ['mobbin.com'] },
      server: 'mobbin',
      input: { query: 'tasks' },
      result: { content: [{ type: 'text', text: '8' }] },
      height: 300,
      tools: []
    })
    const url = 'page' in opened ? opened.page.url : ''
    expect(pages.has(url)).toBe(true)
    // Kept from before: shown again, so its pictures are judged.
    expect(pages.judgesPictures(url)).toBe(true)
    handlers().close(url)
    expect(pages.has(url)).toBe(false)
  })

  it('says a call has no page kept, and a page whose chat closed stops answering', async () => {
    expect(await handlers().open({ chatId, callId: 'toolu_9' })).toEqual({ failed: 'missing' })
    store.savePage('toolu_1', { server: 'mobbin', uri: 'ui://mobbin/a.html', input: {} }, { html: '<p>a</p>' })
    const opened = await handlers().open({ chatId, callId: 'toolu_1' })
    pages.revokeOwned({ sessionId: 's1', chatId })
    expect(pages.has('page' in opened ? opened.page.url : '')).toBe(false)
    expect(await handlers().result({ chatId, callId: 'toolu_1' })).toBeNull()
  })

  it('shows no more the page of a call whose pictures expired: its saved images stand for it', async () => {
    store.savePage('toolu_1', { server: 'mobbin', uri: 'ui://mobbin/a.html', input: {} }, { html: '<p>a</p>' })
    handlers().failed({ chatId, callId: 'toolu_1', reason: 'offline' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(await handlers().open({ chatId, callId: 'toolu_1' })).toMatchObject({ server: 'mobbin' })
    handlers().failed({ chatId, callId: 'toolu_1', reason: 'expired' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(await handlers().open({ chatId, callId: 'toolu_1' })).toEqual({ failed: 'expired' })
  })
})

describe("SDK 1.6: an app's own tool's call", () => {
  const APP = { holder: 'mail-1', path: '/agent/review' as const, tool: 'draft_replies' }

  it('opens as the app’s page, registering nothing, and says when it ended and what run gave', async () => {
    store.saveApp('toolu_2', { server: 'mail_mail', app: APP, input: { thread: 't1' } })
    expect(await handlers().open({ chatId, callId: 'toolu_2' })).toEqual({ app: APP, server: 'mail_mail', input: { thread: 't1' } })
    store.saveData('toolu_2', { drafts: 3 }, 1000)
    store.saveResult('toolu_2', { content: [], isError: true })
    expect(await handlers().open({ chatId, callId: 'toolu_2' })).toEqual({ app: APP, server: 'mail_mail', input: { thread: 't1' }, data: { drafts: 3 }, ended: true, failed: true })
  })

  it('passes a page’s message and words to its chat, within their limits, and refuses a chat that takes none', async () => {
    const results = new ChatResults({ source: () => undefined, store: () => store, mark: () => {}, track: () => {} })
    const sent: string[] = []
    const told: string[] = []
    const withPage = resultsHandlers({
      chat: () => ({ sessionId: 's1', results, send: async (callId, text) => void sent.push(`${callId}: ${text}`), context: async (callId, text) => void told.push(`${callId}: ${text}`) }),
      pages
    })
    await withPage.send({ chatId, callId: 'toolu_2', text: '  Make it shorter  ' })
    await withPage.context({ chatId, callId: 'toolu_2', text: '4 of 8 sent' })
    expect(sent).toEqual(['toolu_2: Make it shorter'])
    expect(told).toEqual(['toolu_2: 4 of 8 sent'])
    await expect(withPage.send({ chatId, callId: 'toolu_2', text: 'x'.repeat(4001) })).rejects.toThrow('1 to 4000')
    await expect(withPage.send({ chatId, callId: 'toolu_2', text: '  ' })).rejects.toThrow('1 to 4000')
    await expect(withPage.context({ chatId, callId: 'toolu_2', text: 'x'.repeat(2001) })).rejects.toThrow('at most 2000')
    await expect(handlers().send({ chatId, callId: 'toolu_2', text: 'hi' })).rejects.toThrow('takes no message')
  })
})

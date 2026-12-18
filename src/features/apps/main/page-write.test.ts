import { describe, expect, it } from 'vitest'
import type { WriteRequest } from '@renshi/app-sdk'
import type { AppSource, WriteOutcome } from '../shared'
import { WRITING_AGENT_SETTING } from '../shared'
import { cancelWrite, writeForPage, WRITES_AT_ONCE, WRITES_PER_PAGE, type PageWriteHost } from './page-write'

const MAIL: AppSource = { kind: 'installation', installationId: 'mail-1' }

function fakeHost(patch: { write?: boolean; chosen?: string; answer?: (options: Parameters<PageWriteHost['write']>[1]) => Promise<WriteOutcome> } = {}) {
  const asked: Array<{ request: WriteRequest; options: Parameters<PageWriteHost['write']>[1] }> = []
  const texts: Array<{ write: string; text: string }> = []
  const host: PageWriteHost = {
    manifest: () => ({ name: 'Mail', ...(patch.write !== false && { write: true }) }),
    settings: () => ({
      apps: [{ id: 'mail-1', ...(patch.chosen && { settings: { app: { [WRITING_AGENT_SETTING]: patch.chosen } } }) }] as never,
      appPreviews: {}
    }),
    write: async (request, options) => {
      asked.push({ request, options })
      return patch.answer ? patch.answer(options) : { ok: true, html: '<p>Hi</p>', agent: 'Claude Code' }
    },
    writeText: (event) => void texts.push(event)
  }
  return { host, asked, texts }
}

const request = (patch: Partial<WriteRequest> = {}): WriteRequest => ({ instruction: 'Shorter', text: '<p>Hello there</p>', format: 'html', ...patch })

describe('writeForPage', () => {
  it('writes for an app with write, with the agent its setting names and its name as the source', async () => {
    const { host, asked } = fakeHost({ chosen: 'copilot' })
    expect(await writeForPage(host, MAIL, request(), 'w1')).toEqual({ ok: true, html: '<p>Hi</p>', agent: 'Claude Code' })
    expect(asked[0].options).toMatchObject({ provider: 'copilot', source: 'Mail' })
    expect(asked[0].request).toEqual(request())
  })

  it('leaves the agent to Renshi when the setting names none', async () => {
    const { host, asked } = fakeHost()
    await writeForPage(host, MAIL, request(), 'w1')
    expect(asked[0].options.provider).toBeUndefined()
  })

  it('refuses an app whose manifest does not ask for it', async () => {
    const { host, asked } = fakeHost({ write: false })
    expect(await writeForPage(host, MAIL, request(), 'w1')).toMatchObject({ ok: false, code: 'not-allowed' })
    expect(asked).toEqual([])
  })

  it('refuses what is over the limits, or no instruction', async () => {
    const { host, asked } = fakeHost()
    expect(await writeForPage(host, MAIL, request({ text: 'x'.repeat(20_001) }), 'w1')).toMatchObject({ ok: false, code: 'too-long' })
    expect(await writeForPage(host, MAIL, request({ context: [{ label: 'Email', text: 'x'.repeat(39_999) }] }), 'w1')).toMatchObject({ ok: false, code: 'too-long' })
    expect(await writeForPage(host, MAIL, request({ instruction: '  ' }), 'w1')).toMatchObject({ ok: false, code: 'failed' })
    expect(asked).toEqual([])
  })

  it('sends the answer so far under the write’s name, and stops it when canceled', async () => {
    let signal: AbortSignal | undefined
    const { host, texts } = fakeHost({
      answer: (options) => {
        signal = options.signal
        options.onText('<p>Hi')
        return new Promise((resolve) => options.signal.addEventListener('abort', () => resolve({ ok: false, code: 'canceled', message: 'Stopped.' })))
      }
    })
    const outcome = writeForPage(host, MAIL, request(), 'page-1:7')
    await Promise.resolve()
    expect(texts).toEqual([{ write: 'page-1:7', text: '<p>Hi' }])
    cancelWrite('page-1:7')
    expect(signal?.aborted).toBe(true)
    expect(await outcome).toMatchObject({ ok: false, code: 'canceled' })
    // Nothing more goes out once canceled; a name not running is ignored.
    cancelWrite('page-1:7')
  })

  it('runs at most two writes of one page at once, and four in all', async () => {
    const { host } = fakeHost({
      answer: (options) => new Promise((resolve) => options.signal.addEventListener('abort', () => resolve({ ok: false, code: 'canceled', message: 'Stopped.' })))
    })
    const names = ['page-a:1', 'page-a:2', 'page-b:1']
    const running = names.map((name) => writeForPage(host, MAIL, request(), name))
    await Promise.resolve()
    expect(WRITES_PER_PAGE).toBe(2)
    // One page's third waits for one of its own to end, though there is room.
    expect(await writeForPage(host, MAIL, request(), 'page-a:3')).toMatchObject({ ok: false, message: 'This page is already writing: wait for it to end.' })
    names.push('page-b:2')
    running.push(writeForPage(host, MAIL, request(), 'page-b:2'))
    await Promise.resolve()
    expect(names.length).toBe(WRITES_AT_ONCE)
    expect(await writeForPage(host, MAIL, request(), 'page-c:1')).toMatchObject({ ok: false, message: 'Too many writes at once: wait for one to end.' })
    // One of its own ended: the page's next one runs (canceled here, so it ran).
    cancelWrite('page-a:1')
    await running[0]
    const third = writeForPage(host, MAIL, request(), 'page-a:3')
    await Promise.resolve()
    cancelWrite('page-a:3')
    expect(await third).toMatchObject({ code: 'canceled' })
    for (const name of names) cancelWrite(name)
    await Promise.all(running)
  })
})

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { codexContextUsage, lastTokenCount } from './codex-usage'

const tokenCount = (used: number, window: number) =>
  JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { total_tokens: used }, total_token_usage: { total_tokens: used * 3 }, model_context_window: window } } })

/** A rollout as Codex writes it: session meta, messages, a token_count after each model call. */
const ROLLOUT = [
  JSON.stringify({ type: 'session_meta', payload: { id: 'thread-1' } }),
  JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user' } }),
  tokenCount(12_000, 272_000),
  JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'assistant' } }),
  tokenCount(18_500, 272_000),
  // Cut off mid-write.
  '{"type":"event_msg","payload":{"type":"token_count","info":{"last_tok'
].join('\n')

describe('Codex context usage', () => {
  it('reads the last complete token_count of a rollout', () => {
    expect(lastTokenCount(ROLLOUT)).toEqual({ used: 18_500, window: 272_000 })
    expect(lastTokenCount(JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: null } }))).toBeNull()
    expect(lastTokenCount('')).toBeNull()
  })

  let home: string | undefined
  afterEach(() => home && rmSync(home, { recursive: true, force: true }))

  it('finds the thread’s rollout in CODEX_HOME, compressed or not', async () => {
    home = mkdtempSync(join(tmpdir(), 'renshi-codex-'))
    const day = join(home, 'sessions', '2026', '12', '05')
    mkdirSync(day, { recursive: true })
    writeFileSync(join(day, 'rollout-2026-12-05T10-00-00-thread-1.jsonl'), ROLLOUT)
    writeFileSync(join(day, 'rollout-2026-12-05T11-00-00-thread-2.jsonl.zst'), zstdCompressSync(Buffer.from(tokenCount(900, 128_000))))
    expect(await codexContextUsage('thread-1', { CODEX_HOME: home })).toEqual({ used: 18_500, window: 272_000 })
    expect(await codexContextUsage('thread-2', { CODEX_HOME: home })).toEqual({ used: 900, window: 128_000 })
    expect(await codexContextUsage('thread-3', { CODEX_HOME: home })).toBeNull()
  })
})

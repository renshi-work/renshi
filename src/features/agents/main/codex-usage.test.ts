import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { codexTurnFacts, compactedSince, lastTokenCount } from './codex-usage'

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

  it('finds a compaction of the turn that ended, not of an earlier one', () => {
    const at = (time: string, type: string, payload: object = {}) => JSON.stringify({ timestamp: time, type, payload })
    const text = [
      at('2026-12-05T10:00:00.000Z', 'compacted', { message: '', replacement_history: [] }),
      at('2026-12-05T10:05:00.000Z', 'response_item', { type: 'message', text: 'the "compacted" record' }),
      '{"timestamp":"2026-12-05T10:06:00.000Z","type":"compacted","payl'
    ].join('\n')
    expect(compactedSince(text, Date.parse('2026-12-05T09:59:00Z'))).toBe(true)
    expect(compactedSince(text, Date.parse('2026-12-05T10:04:00Z'))).toBe(false)
  })

  let home: string | undefined
  afterEach(() => home && rmSync(home, { recursive: true, force: true }))

  it('finds the thread’s rollout in CODEX_HOME, compressed or not', async () => {
    home = mkdtempSync(join(tmpdir(), 'renshi-codex-'))
    const day = join(home, 'sessions', '2026', '12', '05')
    mkdirSync(day, { recursive: true })
    writeFileSync(join(day, 'rollout-2026-12-05T10-00-00-thread-1.jsonl'), ROLLOUT)
    writeFileSync(join(day, 'rollout-2026-12-05T11-00-00-thread-2.jsonl.zst'), zstdCompressSync(Buffer.from(tokenCount(900, 128_000))))
    expect(await codexTurnFacts('thread-1', { CODEX_HOME: home }, 0)).toEqual({ usage: { used: 18_500, window: 272_000 }, compacted: false })
    expect(await codexTurnFacts('thread-2', { CODEX_HOME: home }, 0)).toEqual({ usage: { used: 900, window: 128_000 }, compacted: false })
    expect(await codexTurnFacts('thread-3', { CODEX_HOME: home }, 0)).toEqual({ usage: null, compacted: false })
  })
})

import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { zstdDecompress } from 'node:zlib'
import type { ContextUsage } from '../../../shared/core/agents'

const unzstd = promisify(zstdDecompress)

/**
 * `codex exec --json` only reports per-turn token totals (summed over every model call),
 * not how full the context window is. Codex writes that to the thread's rollout file
 * (`$CODEX_HOME/sessions/YYYY/MM/DD/rollout-…-<thread id>.jsonl[.zst]`) as `token_count`
 * events: `last_token_usage` is the last call, `model_context_window` the window. Nor does it say that the thread was
 * compacted: the rollout has a `compacted` record of each time (read in Codex 0.130 to 0.175's files and 0.175's source).
 */
const paths = new Map<string, string>()

async function newestFirst(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir)).sort().reverse()
  } catch {
    return []
  }
}

async function findRollout(sessionsDir: string, threadId: string): Promise<string | null> {
  for (const year of await newestFirst(sessionsDir)) {
    for (const month of await newestFirst(join(sessionsDir, year))) {
      for (const day of await newestFirst(join(sessionsDir, year, month))) {
        const dir = join(sessionsDir, year, month, day)
        const file = (await newestFirst(dir)).find((f) => f.includes(threadId) && /\.jsonl(\.zst)?$/.test(f))
        if (file) return join(dir, file)
      }
    }
  }
  return null
}

async function readRollout(path: string): Promise<string> {
  const data = await readFile(path)
  return path.endsWith('.zst') ? (await unzstd(data)).toString('utf8') : data.toString('utf8')
}

/** What the rollout tells of a turn that ended: how full the context is, and whether it was compacted since `since` (the turn's start). */
export async function codexTurnFacts(threadId: string, env: Record<string, string>, since: number): Promise<{ usage: ContextUsage | null; compacted: boolean }> {
  const sessionsDir = join(env.CODEX_HOME || join(homedir(), '.codex'), 'sessions')
  let text: string | null = null
  // The file can be compressed once the thread is closed, so a cached path may have moved.
  for (const path of [paths.get(threadId), null]) {
    const found = path ?? (await findRollout(sessionsDir, threadId))
    if (!found) continue
    try {
      text = await readRollout(found)
      paths.set(threadId, found)
      break
    } catch {
      paths.delete(threadId)
    }
  }
  return text ? { usage: lastTokenCount(text), compacted: compactedSince(text, since) } : { usage: null, compacted: false }
}

/** Whether a rollout's text has a compaction at or after `since` (ms): its records are in order, each with its time. */
export function compactedSince(text: string, since: number): boolean {
  return text.split('\n').some((line) => {
    if (!line.includes('"compacted"')) return false
    try {
      const record = JSON.parse(line)
      return record?.type === 'compacted' && Date.parse(record.timestamp) >= since
    } catch {
      return false
    }
  })
}

/** The context window's use from a rollout's text: its last complete `token_count` event. */
export function lastTokenCount(text: string): ContextUsage | null {
  const lines = text.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"token_count"')) continue
    try {
      const info = JSON.parse(lines[i])?.payload?.info
      const used = info?.last_token_usage?.total_tokens
      const window = info?.model_context_window
      if (typeof used === 'number' && typeof window === 'number' && window > 0) return { used, window }
    } catch {
      // A line cut off mid-write: look further back.
    }
  }
  return null
}

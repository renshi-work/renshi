/**
 * The Codex turns running now, and the hold a workspace switch puts on new ones: a turn keeps the credentials it started
 * with, so the switch waits for the running ones and the next start in the new workspace.
 */

let running = 0
let held: Promise<void> | undefined
const watchers = new Set<() => void>()

/** The next change of `running`, or `signal` aborting. */
function change(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      watchers.delete(done)
      signal.removeEventListener('abort', done)
      resolve()
    }
    watchers.add(done)
    signal.addEventListener('abort', done, { once: true })
  })
}

const aborted = (signal: AbortSignal) => new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }))

/** Resolves once no switch is under way (at once, most of the time), or when `signal` aborts. */
export async function codexFree(signal: AbortSignal): Promise<void> {
  while (held && !signal.aborted) await Promise.race([held, aborted(signal)])
}

/** A chat's turn starts, once no switch is under way; the function returned says it ended. */
export async function startCodexTurn(signal: AbortSignal): Promise<() => void> {
  while (held && !signal.aborted) await codexFree(signal)
  // Counted in the same step as the last look at `held`: a switch sees it.
  running++
  for (const tell of [...watchers]) tell()
  let ended = false
  return () => {
    if (ended) return
    ended = true
    running--
    for (const tell of [...watchers]) tell()
  }
}

/** Holds the turns that start from now on until the function returned is called. One switch at a time. */
export function holdCodexTurns(): () => void {
  let release = () => {}
  const hold = new Promise<void>((resolve) => (release = resolve))
  held = hold
  return () => {
    if (held === hold) held = undefined
    release()
  }
}

/**
 * Waits for the running turns (`onWait` gets how many, each time it changes and 0 at the end; turns started meanwhile go through), then
 * holds new ones. Rejects when `signal` aborts first.
 */
export async function holdWhenIdle(signal: AbortSignal, onWait: (turns: number) => void): Promise<() => void> {
  while (running) {
    onWait(running)
    await change(signal)
    signal.throwIfAborted()
  }
  onWait(0)
  return holdCodexTurns()
}

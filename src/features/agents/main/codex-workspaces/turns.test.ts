import { describe, expect, it } from 'vitest'
import { holdWhenIdle, startCodexTurn } from './turns'

const never = new AbortController().signal
const tick = () => new Promise((resolve) => setImmediate(resolve))

describe('a switch and the running Codex turns', () => {
  it('waits for every turn to end, then holds new ones until it is done', async () => {
    const first = await startCodexTurn(never)
    const waits: number[] = []
    let release: (() => void) | undefined
    void holdWhenIdle(never, (turns) => waits.push(turns)).then((r) => (release = r))
    // One started while the switch only waits goes through, and is waited for too.
    const second = await startCodexTurn(never)
    await tick()
    first()
    first()
    await tick()
    expect(release).toBeUndefined()
    second()
    await tick()
    expect(waits).toEqual([1, 2, 1, 0])
    expect(release).toBeDefined()

    let started = false
    const third = startCodexTurn(never).then((end) => ((started = true), end))
    await tick()
    expect(started).toBe(false)
    release!()
    ;(await third)()
    expect(started).toBe(true)
  })

  it('is given up without holding anything', async () => {
    const end = await startCodexTurn(never)
    const stop = new AbortController()
    const hold = holdWhenIdle(stop.signal, () => {})
    stop.abort()
    await expect(hold).rejects.toThrow()
    end()
    ;(await startCodexTurn(never))()
  })

  it('lets go of a held turn the user stops', async () => {
    const release = await holdWhenIdle(never, () => {})
    const stop = new AbortController()
    const turn = startCodexTurn(stop.signal)
    stop.abort()
    ;(await turn)()
    release()
  })
})

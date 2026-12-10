import { once } from 'node:events'
import { describe, expect, it } from 'vitest'
import { groupSpawn, isWindows, killGroup } from '.'

/** Whether a process is alive (signal 0 only checks). */
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe('process groups', () => {
  it.skipIf(isWindows)('stopping a group ends what its leader started, not only the leader', async () => {
    const child = groupSpawn('sh', ['-c', 'sleep 60 & echo $!; sleep 60 & echo $!; wait'], { stdio: ['ignore', 'pipe', 'ignore'] })
    let out = ''
    child.stdout?.on('data', (chunk: Buffer) => (out += chunk.toString()))
    await expect.poll(() => out.trim().split('\n').length, { timeout: 5000 }).toBe(2)
    const sleeps = out.trim().split('\n').map(Number)
    expect(sleeps.every(alive)).toBe(true)

    const closed = once(child, 'close')
    killGroup(child, 'SIGTERM')
    await closed
    await expect.poll(() => sleeps.filter(alive), { timeout: 5000 }).toEqual([])
  })
})

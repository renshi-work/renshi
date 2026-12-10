import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TerminalEvents } from '../shared'
import { terminalHandlers } from './handlers'
import { FLUSH_BYTES, FLUSH_MS, RUNNING_MS, SCROLLBACK, TerminalManager, type Pty, type PtyProcess } from './terminals'

/** A pseudo-terminal that prints what the test tells it to and records what it was asked. */
class FakeProcess implements PtyProcess {
  written: string[] = []
  sizes: [number, number][] = []
  killed = false
  /** The foreground process, as node-pty names it. */
  process = 'zsh'
  private dataCb: (data: string) => void = () => {}
  private exitCb: (e: { exitCode: number }) => void = () => {}
  constructor(
    readonly file: string,
    readonly options: { cwd: string; env: Record<string, string> }
  ) {}
  onData(cb: (data: string) => void) {
    this.dataCb = cb
  }
  onExit(cb: (e: { exitCode: number }) => void) {
    this.exitCb = cb
  }
  write(data: string) {
    this.written.push(data)
  }
  resize(cols: number, rows: number) {
    this.sizes.push([cols, rows])
  }
  kill() {
    this.killed = true
  }
  print(data: string) {
    this.dataCb(data)
  }
  exit(exitCode: number) {
    this.exitCb({ exitCode })
  }
}

function setup() {
  const processes: FakeProcess[] = []
  const pty: Pty = {
    shell: async (command) => ({ command: '/bin/zsh', args: command ? ['-lc', command] : ['-l'] }),
    spawn(file, _args, options) {
      const p = new FakeProcess(file, options)
      processes.push(p)
      return p
    }
  }
  const heard: string[] = []
  const events: { [K in keyof TerminalEvents]: (payload: TerminalEvents[K]) => void } = {
    data: ({ terminalId, data }) => heard.push(`${terminalId} data ${data}`),
    exit: ({ terminalId, code }) => heard.push(`${terminalId} exit ${code}`),
    running: ({ terminalId, running }) => heard.push(`${terminalId} running ${running ?? '-'}`)
  }
  const terminals = new TerminalManager(pty, events)
  return { terminals, processes, heard }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('terminals', () => {
  it('starts a shell in the session folder with its variables, named after the shell or the command it runs', async () => {
    const { terminals, processes } = setup()
    const shell = await terminals.create('s1', '/work/copy', { API_URL: 'http://localhost' })
    const run = await terminals.create('s1', '/work/copy', {}, 'pnpm dev')
    expect(shell).toEqual({ id: 't1', sessionId: 's1', title: 'zsh', command: undefined, running: undefined })
    expect(run).toMatchObject({ id: 't2', title: 'pnpm dev', command: 'pnpm dev', running: 'pnpm dev' })
    expect(processes[0].options).toMatchObject({ cwd: '/work/copy', env: { API_URL: 'http://localhost', TERM: 'xterm-256color' } })
  })

  it('keeps the output so a view can redraw it, passes it on live, and keeps only the last 256 KB', async () => {
    const { terminals, processes, heard } = setup()
    const { id } = await terminals.create('s1', '/w', {})
    processes[0].print('$ ls\r\n')
    processes[0].print('a.ts\r\n')
    vi.advanceTimersByTime(FLUSH_MS)
    expect(terminals.output(id)).toBe('$ ls\r\na.ts\r\n')
    expect(heard).toEqual(['t1 data $ ls\r\na.ts\r\n'])
    processes[0].print('x'.repeat(SCROLLBACK))
    vi.advanceTimersByTime(FLUSH_MS)
    expect(terminals.output(id)).toHaveLength(SCROLLBACK)
    expect(terminals.output(id).startsWith('x')).toBe(true)
    expect(terminals.output('t9')).toBe('')
  })

  it('passes output on once per frame: 100 chunks in 10 ms are one event with all the text', async () => {
    const { terminals, processes, heard } = setup()
    await terminals.create('s1', '/w', {})
    for (let i = 0; i < 100; i++) {
      processes[0].print(`${i};`)
      if (i % 10 === 9) vi.advanceTimersByTime(1)
    }
    expect(heard).toEqual([])
    vi.advanceTimersByTime(FLUSH_MS)
    expect(heard).toEqual([`t1 data ${Array.from({ length: 100 }, (_, i) => `${i};`).join('')}`])
  })

  it('flushes early once 64 KB wait', async () => {
    const { terminals, processes, heard } = setup()
    await terminals.create('s1', '/w', {})
    processes[0].print('a'.repeat(FLUSH_BYTES - 1))
    expect(heard).toHaveLength(0)
    processes[0].print('bc')
    expect(heard).toHaveLength(1)
    expect(heard[0]).toHaveLength('t1 data '.length + FLUSH_BYTES + 1)
  })

  it('keeps the last 256 KB of many chunks, whatever their sizes', async () => {
    const { terminals, processes } = setup()
    const { id } = await terminals.create('s1', '/w', {})
    let all = ''
    for (let i = 0; i < 400; i++) {
      const chunk = `${i}:`.padEnd(1000 + (i % 7) * 300, String.fromCharCode(97 + (i % 26)))
      all += chunk
      processes[0].print(chunk)
      if (i % 3 === 0) vi.advanceTimersByTime(FLUSH_MS)
    }
    vi.advanceTimersByTime(FLUSH_MS)
    expect(terminals.output(id)).toBe(all.slice(-SCROLLBACK))
  })

  it('a view reading the output mid-frame gets the rest from the next event, never the same text twice', async () => {
    const { terminals, processes, heard } = setup()
    const { id } = await terminals.create('s1', '/w', {})
    processes[0].print('one ')
    vi.advanceTimersByTime(FLUSH_MS)
    processes[0].print('two')
    const redrawn = terminals.output(id)
    vi.advanceTimersByTime(FLUSH_MS)
    expect(redrawn + heard.at(-1)!.slice('t1 data '.length)).toBe('one two')
  })

  it('sends what is pending before the exit', async () => {
    const { terminals, processes, heard } = setup()
    const { id } = await terminals.create('s1', '/w', {})
    processes[0].print('bye\r\n')
    processes[0].exit(0)
    expect(heard).toEqual(['t1 data bye\r\n', 't1 exit 0'])
    expect(terminals.output(id)).toBe('bye\r\n')
    vi.advanceTimersByTime(FLUSH_MS)
    expect(heard).toHaveLength(2)
  })

  it('a closed shell sends nothing more', async () => {
    const { terminals, processes, heard } = setup()
    const { id } = await terminals.create('s1', '/w', {})
    processes[0].print('late')
    terminals.close(id)
    vi.advanceTimersByTime(FLUSH_MS)
    expect(heard).toEqual([])
  })

  it('stops taking keys and sizes once the shell exited, and still lists it with its code', async () => {
    const { terminals, processes, heard } = setup()
    const { id } = await terminals.create('s1', '/w', {})
    terminals.write(id, 'ls\r')
    terminals.resize(id, 120, 30)
    terminals.resize(id, 0, 30)
    processes[0].exit(2)
    terminals.write(id, 'more\r')
    terminals.resize(id, 80, 24)
    expect(processes[0].written).toEqual(['ls\r'])
    expect(processes[0].sizes).toEqual([[120, 30]])
    expect(heard).toEqual(['t1 exit 2'])
    expect(terminals.list('s1')).toEqual([{ id, sessionId: 's1', title: 'zsh', command: undefined, exited: 2 }])
    terminals.close(id)
    expect(processes[0].killed).toBe(false)
  })

  it('tells what runs in a shell besides it, once per change, and nothing once it exited', async () => {
    const { terminals, processes, heard } = setup()
    const { id } = await terminals.create('s1', '/w', {})
    vi.advanceTimersByTime(RUNNING_MS)
    expect(heard).toEqual([])
    processes[0].process = '/usr/local/bin/node'
    vi.advanceTimersByTime(RUNNING_MS * 3)
    expect(heard).toEqual(['t1 running node'])
    expect(terminals.list('s1')[0].running).toBe('node')
    processes[0].process = '-zsh'
    vi.advanceTimersByTime(RUNNING_MS)
    expect(heard).toEqual(['t1 running node', 't1 running -'])
    processes[0].process = 'vim'
    processes[0].exit(0)
    vi.advanceTimersByTime(RUNNING_MS)
    expect(heard).toEqual(['t1 running node', 't1 running -', 't1 exit 0'])
    expect(terminals.list('s1')[0]).toMatchObject({ id, running: undefined })
  })

  it("Run's shell runs its command while it lives, where the OS names only the shell (Windows)", async () => {
    const { terminals, processes, heard } = setup()
    await terminals.create('s1', '/w', {}, 'pnpm dev')
    processes[0].process = 'node'
    vi.advanceTimersByTime(RUNNING_MS)
    expect(terminals.list('s1')[0].running).toBe('pnpm dev')
    expect(heard).toEqual([])
  })

  it('stops looking once no shell is left', async () => {
    const { terminals } = setup()
    const { id } = await terminals.create('s1', '/w', {})
    expect(vi.getTimerCount()).toBe(1)
    void terminals.close(id)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("closes one shell, a deleted session's shells, or all of them at quit", async () => {
    const { terminals, processes } = setup()
    await terminals.create('s1', '/w', {})
    await terminals.create('s1', '/w', {})
    await terminals.create('s2', '/w', {})
    terminals.close('t1')
    expect(processes.map((p) => p.killed)).toEqual([true, false, false])
    terminals.closeSession('s1')
    expect(terminals.list('s1')).toEqual([])
    expect(terminals.list('s2')).toHaveLength(1)
    terminals.closeAll()
    expect(processes.every((p) => p.killed)).toBe(true)
    expect(terminals.list('s2')).toEqual([])
  })

  it("waits for a deleted session's shells to exit, 2 s at most, so its folder can go", async () => {
    const { terminals, processes } = setup()
    await terminals.create('s1', '/w', {})
    await terminals.create('s1', '/w', {})
    let closed = false
    const closing = terminals.closeSession('s1').then(() => (closed = true))
    await Promise.resolve()
    expect(processes.map((p) => p.killed)).toEqual([true, true])
    processes[0].exit(0)
    await vi.advanceTimersByTimeAsync(100)
    expect(closed).toBe(false)
    processes[1].exit(0)
    await vi.advanceTimersByTimeAsync(0)
    expect(closed).toBe(true)

    // A shell that never reports its exit holds the delete 2 s, no more.
    await terminals.create('s2', '/w', {})
    let hung = false
    const hanging = terminals.closeSession('s2').then(() => (hung = true))
    await vi.advanceTimersByTimeAsync(1999)
    expect(hung).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(hung).toBe(true)
    await Promise.all([closing, hanging])
    // Nothing to wait for: at once.
    await expect(terminals.closeSession('s3')).resolves.toBeUndefined()
  })

  it('handlers start a shell where the session works, refusing a session that is gone', async () => {
    const { terminals, processes } = setup()
    const handlers = terminalHandlers({
      terminals,
      place(sessionId) {
        if (sessionId !== 's1') throw new Error('This session no longer exists.')
        return { cwd: '/w/s1', env: { RENSHI_ENVIRONMENT: 'Staging' } }
      }
    })
    const info = await handlers.create('s1', 'pnpm test')
    expect(processes[0].options).toMatchObject({ cwd: '/w/s1', env: { RENSHI_ENVIRONMENT: 'Staging' } })
    expect(handlers.list('s1')).toEqual([info])
    expect(() => handlers.create('s2')).toThrow('This session no longer exists.')
  })
})

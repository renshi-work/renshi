import { basename } from 'node:path'
import type { Emitter } from '../../../shared/ipc-contract'
import type { TerminalEvents, TerminalInfo } from '../shared'

/**
 * Shells for the Terminal pill. Each runs in its session's folder and lives until it exits or the session is
 * deleted; its recent output is kept so the pill can redraw it after the view was closed or the session switched.
 */

/** How much of a shell's output is kept for a view that (re)attaches. */
export const SCROLLBACK = 256 * 1024

/** Output is passed on once per frame: what a shell prints within this many ms goes as one `data` event. */
export const FLUSH_MS = 16

/** ...or as soon as this much waits (a shell printing a large file). */
export const FLUSH_BYTES = 64 * 1024

/** How often what runs in each live shell is looked at (`TerminalInfo.running`). */
export const RUNNING_MS = 1000

/** A running pseudo-terminal (node-pty's `IPty`, as much of it as the manager uses). */
export interface PtyProcess {
  /** The name of its foreground process (macOS, Linux); the shell's own on Windows, which does not tell. */
  readonly process: string
  onData(cb: (data: string) => void): void
  onExit(cb: (e: { exitCode: number }) => void): void
  write(data: string): void
  resize(cols: number, rows: number): void
  kill(): void
}

/** Where shells come from: the user's shell, and a pseudo-terminal running it (node-pty in the app, a fake in tests). */
export interface Pty {
  /** The user's interactive shell (a login shell on macOS and Linux, PowerShell on Windows), running `command` if given. */
  shell(command?: string): Promise<{ command: string; args: string[] }>
  spawn(file: string, args: string[], options: { cols: number; rows: number; cwd: string; env: Record<string, string> }): PtyProcess
}

interface Terminal {
  info: TerminalInfo
  process: PtyProcess
  /** Output passed on so far, the last `SCROLLBACK` of it, in chunks (trimmed from the front, joined when read). */
  kept: string[]
  keptLength: number
  /** Printed since the last flush: neither passed on nor kept yet, so a view reading `output()` meanwhile gets it once, from the event. */
  pending: string
  timer?: ReturnType<typeof setTimeout>
  /** Resolves when the shell reported its exit. */
  exited: Promise<void>
  /** The shell's own process name: a foreground process of another name runs in it. */
  shellName: string
}

/** A process name as a bare command: no folder, no login dash, no `.exe`. */
const processName = (name: string) => basename(name).replace(/^-/, '').replace(/\.exe$/i, '')

/** How long deleting a session waits for its shells to exit (on Windows a shell's handle keeps git from removing the folder). */
export const CLOSE_WAIT_MS = 2000

export class TerminalManager {
  private terminals = new Map<string, Terminal>()
  private next = 1
  private watch?: ReturnType<typeof setInterval>

  constructor(
    private pty: Pty,
    private events: Emitter<TerminalEvents>
  ) {}

  async create(sessionId: string, cwd: string, env: Record<string, string>, command?: string): Promise<TerminalInfo> {
    const shell = await this.pty.shell(command)
    const id = `t${this.next++}`
    const proc = this.pty.spawn(shell.command, shell.args, {
      cols: 100,
      rows: 24,
      cwd,
      env: { ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor' }
    })
    const shellName = processName(shell.command)
    const info: TerminalInfo = { id, sessionId, title: command ?? shellName, command, running: command }
    let exited!: () => void
    const terminal: Terminal = {
      info,
      process: proc,
      kept: [],
      keptLength: 0,
      pending: '',
      exited: new Promise<void>((resolve) => (exited = resolve)),
      shellName
    }
    this.terminals.set(id, terminal)
    this.watch ??= setInterval(() => this.lookAtRunning(), RUNNING_MS)
    proc.onData((data) => {
      terminal.pending += data
      if (terminal.pending.length >= FLUSH_BYTES) this.flush(terminal)
      else terminal.timer ??= setTimeout(() => this.flush(terminal), FLUSH_MS)
    })
    proc.onExit(({ exitCode }) => {
      this.flush(terminal)
      terminal.info.exited = exitCode
      // The exit event says it: nothing runs in an exited shell.
      terminal.info.running = undefined
      exited()
      this.events.exit({ terminalId: id, code: exitCode })
    })
    return info
  }

  /** What runs in each live shell, an event for each change; the watch stops with no live shell left. */
  private lookAtRunning() {
    let live = 0
    for (const t of this.terminals.values()) {
      if (t.info.exited !== undefined) continue
      live++
      let name: string | undefined
      try {
        name = processName(t.process.process)
      } catch {
        /* the process went in between */
      }
      // Run's shell says its command (it ends with it); another, its foreground process unless that is the shell itself.
      const running = t.info.command ?? (name && name !== t.shellName ? name : undefined)
      if (running === t.info.running) continue
      t.info.running = running
      this.events.running({ terminalId: t.info.id, running })
    }
    if (!live) this.stopWatch()
  }

  private stopWatch() {
    clearInterval(this.watch)
    this.watch = undefined
  }

  /** Passes on what waits as one event, and keeps it. Nothing for a shell already closed. */
  private flush(terminal: Terminal) {
    clearTimeout(terminal.timer)
    terminal.timer = undefined
    const data = terminal.pending
    if (!data || this.terminals.get(terminal.info.id) !== terminal) return
    terminal.pending = ''
    terminal.kept.push(data)
    terminal.keptLength += data.length
    while (terminal.keptLength - terminal.kept[0].length >= SCROLLBACK) terminal.keptLength -= terminal.kept.shift()!.length
    this.events.data({ terminalId: terminal.info.id, data })
  }

  list(sessionId: string): TerminalInfo[] {
    return [...this.terminals.values()].filter((t) => t.info.sessionId === sessionId).map((t) => t.info)
  }

  /** Output so far, for a view that (re)attaches. */
  output(id: string): string {
    const t = this.terminals.get(id)
    if (!t) return ''
    const output = t.kept.join('').slice(-SCROLLBACK)
    t.kept = output ? [output] : []
    t.keptLength = output.length
    return output
  }

  write(id: string, data: string) {
    const t = this.terminals.get(id)
    if (t && t.info.exited === undefined) t.process.write(data)
  }

  resize(id: string, cols: number, rows: number) {
    const t = this.terminals.get(id)
    if (!t || t.info.exited !== undefined || cols < 1 || rows < 1) return
    try {
      t.process.resize(cols, rows)
    } catch {
      /* the process exited in between */
    }
  }

  /** Kills the shell; resolves once it exited. */
  close(id: string): Promise<void> {
    const t = this.terminals.get(id)
    if (!t) return Promise.resolve()
    clearTimeout(t.timer)
    this.terminals.delete(id)
    if (!this.terminals.size) this.stopWatch()
    if (t.info.exited === undefined) t.process.kill()
    return t.exited
  }

  /** A deleted session's shells: resolves once they exited, or after `CLOSE_WAIT_MS`. */
  async closeSession(sessionId: string): Promise<void> {
    const exits = this.list(sessionId).map((t) => this.close(t.id))
    if (!exits.length) return
    let timer: NodeJS.Timeout | undefined
    await Promise.race([Promise.all(exits), new Promise<void>((resolve) => (timer = setTimeout(resolve, CLOSE_WAIT_MS)))])
    clearTimeout(timer)
  }

  closeAll() {
    for (const id of [...this.terminals.keys()]) void this.close(id)
  }
}

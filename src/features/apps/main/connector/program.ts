import type { ChildProcess } from 'node:child_process'
import { existsSync, openSync, readFileSync, readSync, closeSync, realpathSync } from 'node:fs'
import { join, sep } from 'node:path'
import { ReadBuffer, serializeMessage } from '@modelcontextprotocol/sdk/shared/stdio.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import type { JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js'
import { groupRuns, groupSpawn, killGroup, killGroupLater } from '../../../../main/platform'
import type { AppPackageServerDef } from '../../shared'

/**
 * A program of an npm package, run with Renshi's own Node (Electron with ELECTRON_RUN_AS_NODE, as `server/process.ts`
 * does) and spoken to over stdio. Not the SDK's `StdioClientTransport`: that one ends the program alone, where what the
 * program started (a browser) has to end with it.
 */

/** The last of what it printed on stderr, enough to say why it did not start. */
const STDERR_KEPT = 8 * 1024
/** How long a program asked to end (its input closed) may take before it is told, then made to. */
const GRACE_MS = 2_000
const KILL_AFTER_S = 3

/** The programs that run now, for `endPrograms`. */
const running = new Set<Program>()

/** Quitting: every program ends now, what resists a few seconds after Renshi is gone. */
export function endPrograms() {
  for (const program of running) program.kill()
}

export interface ProgramOptions {
  /** The .js file to run. */
  file: string
  args: string[]
  env: Record<string, string>
  cwd: string
}

export class Program implements Transport {
  onclose?: () => void
  onerror?: (error: Error) => void
  onmessage?: (message: JSONRPCMessage) => void
  private child: ChildProcess | undefined
  private printed = ''
  private readonly buffer = new ReadBuffer()
  private readonly gone: Promise<void>
  private setGone!: () => void

  constructor(private readonly options: ProgramOptions) {
    this.gone = new Promise((resolve) => (this.setGone = resolve))
  }

  /** The last of what it printed on stderr. */
  get stderr() {
    return this.printed
  }

  /** The code it ended with; null for a signal, undefined while it runs. */
  get exitCode(): number | null | undefined {
    const { child } = this
    return child && (child.exitCode !== null || child.signalCode !== null) ? child.exitCode : undefined
  }

  start(): Promise<void> {
    const { file, args, env, cwd } = this.options
    const child = groupSpawn(process.execPath, [file, ...args], { cwd, env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    this.child = child
    running.add(this)
    child.stderr!.setEncoding('utf8').on('data', (text: string) => (this.printed = (this.printed + text).slice(-STDERR_KEPT)))
    child.stdout!.on('data', (chunk: Buffer) => this.read(chunk))
    for (const stream of [child.stdin!, child.stdout!, child.stderr!]) stream.on('error', (err) => this.onerror?.(err))
    child.once('exit', () => {
      // What it started does not outlive it.
      if (groupRuns(child)) this.kill()
      // Its last words may still be on their way; a process it left may hold the pipes open for ever.
      const ended = () => {
        clearTimeout(timer)
        child.off('close', ended)
        this.over()
      }
      const timer = setTimeout(ended, 500)
      child.once('close', ended)
    })
    return new Promise((resolve, reject) => {
      child.once('spawn', resolve)
      child.once('error', (err) => {
        reject(err)
        if (child.pid === undefined) this.over()
      })
    })
  }

  private over() {
    if (!running.delete(this)) return
    this.setGone()
    this.onclose?.()
  }

  private read(chunk: Buffer) {
    try {
      this.buffer.append(chunk)
    } catch (err) {
      // More than any answer without an end of line.
      this.onerror?.(err as Error)
      this.kill()
      return
    }
    for (;;) {
      try {
        const message = this.buffer.readMessage()
        if (!message) return
        this.onmessage?.(message)
      } catch (err) {
        // A line that is no message (a program that logs on stdout): the next ones are read.
        this.onerror?.(err as Error)
      }
    }
  }

  send(message: JSONRPCMessage): Promise<void> {
    return new Promise((resolve, reject) => {
      const stdin = this.child?.stdin
      if (!stdin?.writable) return reject(new Error('It is not running.'))
      stdin.write(serializeMessage(message), (err) => (err ? reject(err) : resolve()))
    })
  }

  /** Its input closed, as MCP asks to end a server; told to end after a moment, then made to. Resolves once it is gone. */
  async close(): Promise<void> {
    if (!this.child || !running.has(this)) return
    this.child.stdin?.end()
    const timer = setTimeout(() => this.kill(), GRACE_MS)
    await this.gone
    clearTimeout(timer)
  }

  kill() {
    if (!this.child) return
    killGroup(this.child)
    killGroupLater(this.child, KILL_AFTER_S)
  }
}

/** The file of a package's program in `modules` (a node_modules folder): the one `def.bin` names, else its only one, else the one named as it. */
export function programFile(modules: string, def: Pick<AppPackageServerDef, 'package' | 'bin'>): string {
  const folder = join(modules, def.package)
  if (!existsSync(join(folder, 'package.json'))) throw new Error(`The package ${def.package} is not installed.`)
  const { bin } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { bin?: unknown }
  const own = def.package.split('/').at(-1)!
  const bins = new Map(
    typeof bin === 'string' ? [[own, bin]] : Object.entries(bin && typeof bin === 'object' ? bin : {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  )
  if (!bins.size) throw new Error(`The package ${def.package} has no program to run.`)
  const name = def.bin ?? (bins.size === 1 ? [...bins.keys()][0] : own)
  const path = bins.get(name)
  const names = [...bins.keys()].join(', ')
  if (!path) throw new Error(def.bin ? `The package ${def.package} has no program "${def.bin}": it has ${names}.` : `The package ${def.package} has several programs (${names}): say which in "bin".`)
  let file: string
  try {
    file = realpathSync(join(folder, path))
  } catch {
    throw new Error(`The package ${def.package} does not have the file of its program ${name}.`)
  }
  if (!file.startsWith(realpathSync(folder) + sep)) throw new Error(`The program ${name} is outside its package ${def.package}.`)
  if (!/\.[cm]?js$/i.test(file) && !/^#!.*\bnode\b/.test(firstLine(file))) throw new Error(`The program ${name} of ${def.package} is not a Node program.`)
  return file
}

function firstLine(file: string): string {
  const fd = openSync(file, 'r')
  try {
    const start = Buffer.alloc(200)
    return start.toString('utf8', 0, readSync(fd, start, 0, start.length, 0)).split('\n', 1)[0]
  } finally {
    closeSync(fd)
  }
}

/** The line of a program's stderr that says why it ended: its last error's message, else its last words. */
export function lastWords(stderr: string): string | undefined {
  const lines = stderr
    // eslint-disable-next-line no-control-regex -- terminal colours
    .replace(/\u001b\[[\d;?]*[a-z]/gi, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    // Not a stack's frames, the object Node prints after an error, nor its version.
    .filter((line) => line && !/^(?:at\s|node:internal|Node\.js v\d|[{}[\]^~]+,?$|\w+: .*,$|code: ')/.test(line))
  const error = lines.findLast((line) => /^(?:Uncaught |\[)?[A-Z]?\w*(?:Error|Exception)\b.*?: ./.test(line))
  return (error ?? lines.at(-1))?.replace(/^(?:Uncaught )?Error(?: \[\w+\])?: /, '')
}

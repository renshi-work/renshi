import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { tmpdir } from 'node:os'
import { killTree, spawnable } from '../../../main/platform'
import { isWebUrl } from '../../../shared/core/links'
import { configSecrets, type ReportedServer } from './runner'

/** The Codex CLI as a chat runs it. */
export interface CodexCli {
  executable: string
  env: Record<string, string>
  cwd: string
}

interface ListedServer {
  name: string
  enabled?: boolean
  auth_status?: string
  transport?: { url?: string; command?: string; args?: unknown; env?: unknown; http_headers?: unknown }
}

function listIn({ executable, env }: CodexCli, cwd: string): Promise<ListedServer[] | undefined> {
  const s = spawnable(executable, ['mcp', 'list', '--json'])
  return new Promise((resolve) => {
    execFile(
      s.command,
      s.args,
      { cwd, env, timeout: 15_000, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: s.windowsVerbatimArguments },
      (err, stdout) => {
        try {
          const servers = JSON.parse(stdout) as ListedServer[]
          resolve(!err && Array.isArray(servers) ? servers.filter((server) => typeof server?.name === 'string') : undefined)
        } catch {
          resolve(undefined)
        }
      }
    )
  })
}

/**
 * The user's MCP servers as `codex mcp list --json` gives them, none started. The list names no origin: what the
 * session's folder has and a neutral one lacks (or has otherwise) comes from the project's `.codex/config.toml`, which
 * Codex reads only in a folder it trusts. Codex tells no connection, only that a sign-in is missing. Undefined when it
 * cannot be read.
 */
export async function codexMcpList(cli: CodexCli): Promise<ReportedServer[] | undefined> {
  const [here, elsewhere] = await Promise.all([listIn(cli, cli.cwd), listIn(cli, tmpdir())])
  if (!here || !elsewhere) return undefined
  const user = new Map(elsewhere.map((s) => [s.name, JSON.stringify(s)]))
  return here.map((s) => {
    const { url, command, args, env, http_headers: headers } = s.transport ?? {}
    const secrets = configSecrets({ args, env, headers })
    return {
      name: s.name,
      status: s.enabled === false ? 'off' : s.auth_status === 'not_logged_in' ? 'needs-sign-in' : 'unknown',
      from: user.get(s.name) === JSON.stringify(s) ? 'user' : 'project',
      ...(url && { url }),
      ...(command && { command }),
      ...(secrets.length && { secrets })
    }
  })
}

/** How long Codex may take to give the address, and how long it waits for the user to sign in. */
const ADDRESS_MS = 15_000
const LOGIN_MS = 10 * 60_000

/** The sign-ins waiting for the user, by folder and server: a second one to the same server replaces the first. */
const waiting = new Map<string, ChildProcess>()
process.once('exit', () => waiting.forEach((child) => child.kill()))

/**
 * Starts `codex mcp login` for a server, no browser of its own: the address the user signs in at. The process stays,
 * listening for the answer, until it comes (`onSignedIn`). Its input stays open: without one Codex stops at once.
 */
export function codexSignInUrl({ executable, env, cwd }: CodexCli, name: string, onSignedIn: () => void): Promise<string> {
  const key = `${cwd}\n${name}`
  const before = waiting.get(key)
  if (before) killTree(before)
  const s = spawnable(executable, ['mcp', 'login', '--no-browser', '--', name])
  const child = spawn(s.command, s.args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, windowsVerbatimArguments: s.windowsVerbatimArguments })
  waiting.set(key, child)
  child.stdin.on('error', () => {})
  return new Promise((resolve, reject) => {
    let out = ''
    let errors = ''
    const noAddress = setTimeout(() => end(new Error('Codex gave no sign-in page.')), ADDRESS_MS)
    const tooLong = setTimeout(() => killTree(child), LOGIN_MS)
    tooLong.unref()
    const end = (error: Error) => {
      clearTimeout(noAddress)
      reject(error)
      killTree(child)
    }
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      out = (out + chunk).slice(-20_000)
      // Whole: followed by a space or the line's end (a chunk may stop in its middle).
      const url = /https?:\/\/\S+(?=\s)/.exec(out)?.[0]
      if (!url || !isWebUrl(url)) return
      clearTimeout(noAddress)
      resolve(url)
    })
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (errors = (errors + chunk).slice(-4_000)))
    child.once('error', end)
    child.once('close', (code) => {
      clearTimeout(noAddress)
      clearTimeout(tooLong)
      if (waiting.get(key) === child) waiting.delete(key)
      const said = errors.split('\n').map((line) => line.trim()).filter((line) => line && !/^WARN/i.test(line))
      reject(new Error((said.find((line) => line.startsWith('Error:')) ?? said.at(-1))?.replace(/^Error:\s*/, '') || 'Codex gave no sign-in page.'))
      if (code === 0) onSignedIn()
    })
  })
}

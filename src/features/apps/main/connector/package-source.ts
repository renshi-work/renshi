import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js'
import { ErrorCode, McpError, type CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { errorMessage } from '../../../../shared/core/errors'
import { type AppPackageServerDef, previewSource } from '../../shared'
import { appPackages, runPackageScripts } from '../build/packages'
import { appVersion } from '../electron'
import { appsHost } from '../host'
import { appDataDir, holderFolder, holderScope } from '../keys/holders'
import { filledEnv, redact } from '../server/fetch'
import { trustedCode } from '../server/server'
import { lastWords, Program, programFile } from './program'
import { CALL_TIMEOUT_MS, CONNECT_TIMEOUT_MS, CONNECTOR_CAPABILITIES, listTools, SourceError, type ToolSource } from './tool-source'

/** A session's program with no call for this long ends; its next call starts another. */
export const PROGRAM_IDLE_MS = 5 * 60_000

/** A program at work, its MCP session open. */
interface Running {
  client: Client
  program: Program
  calls: number
  idle?: NodeJS.Timeout
}

/**
 * An npm package of the app as an MCP server: its program, from the app's installed `dependencies` (nothing is downloaded
 * to start it), one per session that calls it, as such a server keeps what it does (a browser, a connection) to itself.
 * Listing its tools starts one for that alone. Only for an app the user let run (`trustedCode`): an installation, or a
 * preview once its Allow was given. Its keys are filled in here, and kept out of its answers and its errors.
 */
export async function packageSource(holderId: string, def: AppPackageServerDef): Promise<ToolSource> {
  const folder = holderFolder(holderId)
  const preview = previewSource(holderId)
  const source = preview ?? { kind: 'installation' as const, installationId: holderId }
  if (!trustedCode(source, folder)) {
    throw new SourceError(
      preview ? 'It needs your OK to run a program on this computer: the agent asks for it when it checks the app' : 'This app was installed without your OK to run a program on this computer',
      true
    )
  }
  const { file, env, secrets } = await prepared()
  const cwd = join(appDataDir(source), 'files')
  /** What its errors may not show: the keys, and the variables they are in. */
  const hidden = [...secrets.map(([value]) => value), ...Object.values(env).filter((value) => secrets.some(([secret]) => value.includes(secret)))]
  const sessions = new Map<string, Promise<Running>>()
  const open = new Set<Running>()
  let closed = false

  async function prepared() {
    const packages = await installed()
    try {
      return { file: programFile(packages.modules, def), ...filledEnv(def.env, def.package, holderScope(holderId)) }
    } catch (err) {
      throw new SourceError(sentence(errorMessage(err)), true)
    }
  }

  async function installed() {
    try {
      const packages = await appPackages(folder)
      if (packages) await runPackageScripts(dirname(packages.manifest))
      if (packages) return packages
    } catch (err) {
      throw new SourceError(appsHost().cleanError(errorMessage(err)) ?? 'Its packages could not be installed', true)
    }
    throw new SourceError(`The package ${def.package} is not installed`, true)
  }

  /** An error as the card, the chat's list and the agent get it: one line, without keys, addresses or folders. */
  const said = (text: string | undefined) => sentence(appsHost().cleanError(text, hidden) ?? '') || undefined

  function whyNot(err: unknown, program: Program): string {
    if (program.exitCode !== undefined) return said(lastWords(program.stderr)) ?? (program.exitCode === null ? 'It was ended as it started' : `It ended at once (code ${program.exitCode})`)
    if (timedOut(err)) return `It did not answer within ${CONNECT_TIMEOUT_MS / 1000} seconds`
    return said(errorMessage(err)) ?? 'It did not start'
  }

  async function start(): Promise<Running> {
    if (closed) throw stopped()
    mkdirSync(cwd, { recursive: true })
    const program = new Program({ file, args: def.args ?? [], env: { ...getDefaultEnvironment(), ...env }, cwd })
    const client = new Client({ name: 'Renshi', version: appVersion() }, { capabilities: CONNECTOR_CAPABILITIES })
    const run: Running = { client, program, calls: 0 }
    open.add(run)
    const onclose = client.onclose
    client.onclose = () => {
      onclose?.()
      open.delete(run)
    }
    try {
      await client.connect(program, { timeout: CONNECT_TIMEOUT_MS })
    } catch (err) {
      const why = whyNot(err, program)
      void program.close()
      throw new SourceError(why, true)
    }
    if (closed) {
      void program.close()
      throw stopped()
    }
    return run
  }

  /** The session's program, started on its first call; the chats of a session share it. */
  function runningFor(sessionId: string): Promise<Running> {
    const current = sessions.get(sessionId)
    if (current) return current
    const next = start()
    sessions.set(sessionId, next)
    const forget = () => {
      if (sessions.get(sessionId) === next) sessions.delete(sessionId)
    }
    next.then((run) => {
      const onclose = run.client.onclose
      run.client.onclose = () => {
        onclose?.()
        forget()
      }
      // Gone before anyone heard.
      if (!open.has(run)) forget()
    }, forget)
    return next
  }

  function end(sessionId: string) {
    const current = sessions.get(sessionId)
    sessions.delete(sessionId)
    void current?.then(stop, () => {})
  }

  function stop(run: Running): Promise<void> {
    clearTimeout(run.idle)
    return run.program.close()
  }

  return {
    steady: true,
    async list() {
      const run = await start()
      try {
        return await listTools(run.client)
      } catch (err) {
        throw new SourceError(whyNot(err, run.program), true)
      } finally {
        void stop(run)
      }
    },
    async call(name, args, { sessionId, signal }) {
      const run = await runningFor(sessionId)
      clearTimeout(run.idle)
      run.calls++
      try {
        const answer = (await run.client.callTool({ name, arguments: args }, undefined, { signal, timeout: CALL_TIMEOUT_MS })) as CallToolResult
        return withoutKeys(answer, secrets)
      } catch (err) {
        if (signal.aborted) throw new SourceError('The call was stopped')
        if (timedOut(err)) {
          end(sessionId)
          throw new SourceError(`No answer within ${CALL_TIMEOUT_MS / 60_000} minutes: it was stopped, the next call starts it again`)
        }
        if (run.program.exitCode !== undefined) {
          const words = said(lastWords(run.program.stderr))
          throw new SourceError(`It stopped during the call${words ? ` (${words})` : ''}; the next call starts it again`)
        }
        throw new SourceError(redact(errorMessage(err), secrets))
      } finally {
        if (!--run.calls && open.has(run)) run.idle = setTimeout(() => end(sessionId), PROGRAM_IDLE_MS)
      }
    },
    // A page of the program's (MCP Apps) is read from the session's program, as its calls run there.
    async read(uri, sessionId) {
      const run = await runningFor(sessionId)
      try {
        return withoutKeys(await run.client.readResource({ uri }, { timeout: CONNECT_TIMEOUT_MS }), secrets)
      } catch (err) {
        throw new SourceError(redact(errorMessage(err), secrets))
      }
    },
    endSession: end,
    async close() {
      closed = true
      sessions.clear()
      await Promise.all([...open].map(stop))
    }
  }
}

/** Its source was closed (a key changed, the app was updated or removed) as it was asked. */
const stopped = () => new SourceError('It was just stopped or changed: call the tool again')

/** Without its full stop: what shows it says more around it. */
const sentence = (text: string) => text.replace(/\.$/, '')

const timedOut = (err: unknown) => err instanceof McpError && err.code === (ErrorCode.RequestTimeout as number)

/** An answer with `{{NAME}}` where it repeats a key: in its texts, not in pictures and files (base64). */
function withoutKeys<T>(answer: T, secrets: [value: string, placeholder: string][]): T {
  if (!secrets.length) return answer
  const clean = (value: unknown, key?: string): unknown => {
    if (typeof value === 'string') return key === 'data' || key === 'blob' ? value : redact(value, secrets)
    if (Array.isArray(value)) return value.map((item) => clean(item))
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, clean(item, name)]))
    return value
  }
  return clean(answer) as T
}

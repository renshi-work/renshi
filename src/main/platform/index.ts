import { execFile, spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { accessSync, constants, existsSync, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, extname, join, resolve } from 'node:path'
import type { ProviderId, ToolId } from '../../shared/core/agents'
import { batchSpawn } from './cmd'
import { AGENT_PACKAGES, updateArgs } from './update-command'
import { compareVersions, parseVersion } from './versions'

export * from './json-file'
export { AGENT_PACKAGES } from './update-command'
export * from './keychain'
export * from './locked'
export * from './paths'
export * from './versions'

/**
 * Everything that differs between macOS, Windows and Linux when the app looks for or runs
 * command-line tools. Other main modules go through here instead of testing `process.platform`.
 */

export const isMac = process.platform === 'darwin'
export const isWindows = process.platform === 'win32'
export const isLinux = process.platform === 'linux'

/** "macOS", "Windows" or "Linux", for the agent's briefing and install hints. */
export function osName(): string {
  return isMac ? 'macOS' : isWindows ? 'Windows' : 'Linux'
}

function run(cmd: string, args: string[], timeout: number): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, encoding: 'utf8', windowsHide: true }, (err, stdout) => resolve({ ok: !err, out: stdout ?? '' }))
  })
}

/**
 * Whether the screen may be recorded by a process of this app started now. macOS gives a running app the answer it
 * had at launch until it is reopened, so a new process (`osascript`, counted as this app's) asks instead. Elsewhere true.
 */
export async function screenRecordingAllowedNow(): Promise<boolean> {
  if (!isMac) return true
  const script = 'ObjC.import("CoreGraphics"); ObjC.bindFunction("CGPreflightScreenCaptureAccess", ["bool", []]); $.CGPreflightScreenCaptureAccess()'
  const { ok, out } = await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script], 5_000)
  return ok && out.trim() === 'true'
}

// ---- PATH ----------------------------------------------------------------------

/**
 * macOS and Linux: apps started from the Dock, Finder or a desktop launcher get a minimal PATH,
 * so adopt the login shell's. Windows: the process keeps the PATH it was started with, so a tool
 * installed while the app runs is only seen after re-reading the user and machine PATH from the
 * registry.
 */
async function readPath(): Promise<string | undefined> {
  if (isWindows) {
    const read = async (key: string) => {
      const { ok, out } = await run('reg', ['query', key, '/v', 'Path'], 5_000)
      return ok ? /Path\s+REG_(?:EXPAND_)?SZ\s+(.*)/i.exec(out)?.[1]?.trim() : undefined
    }
    const [machine, user] = await Promise.all([
      read('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'),
      read('HKCU\\Environment')
    ])
    if (!machine && !user) return undefined
    const expand = (value: string) => value.replace(/%([^%]+)%/g, (whole, name: string) => process.env[name] ?? whole)
    return [machine, user].filter(Boolean).map((p) => expand(p!)).join(delimiter)
  }
  const shell = process.env.SHELL || (isMac ? '/bin/zsh' : '/bin/bash')
  const { ok, out } = await run(shell, ['-ilc', 'printf "__PATH__%s__END__" "$PATH"'], 8_000)
  return ok ? /__PATH__(.*)__END__/s.exec(out)?.[1] : undefined
}

let pathReady: Promise<void> | null = null

/** Resolves once the user's PATH has been adopted (started at launch, never blocks the window). */
export function adoptUserPath(): Promise<void> {
  if (!pathReady) pathReady = refreshPath()
  return pathReady
}

/** Reads the user's PATH again (a tool may have been installed since), keeping entries only this process had. */
export async function refreshPath(): Promise<void> {
  const fresh = await readPath()
  if (!fresh) return
  const entries = fresh.split(delimiter).filter(Boolean)
  for (const old of (process.env.PATH ?? '').split(delimiter)) {
    if (old && !entries.includes(old)) entries.push(old)
  }
  process.env.PATH = entries.join(delimiter)
  pathReady = Promise.resolve()
}

// ---- Finding tools ---------------------------------------------------------------

/** Folders installers commonly use but that may be missing from the PATH the app was given. */
function knownDirs(): string[] {
  const home = homedir()
  const shared = [join(home, '.local', 'bin'), join(home, '.claude', 'local'), join(home, '.bun', 'bin'), join(home, '.npm-global', 'bin')]
  if (isWindows) {
    const local = process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local')
    const roaming = process.env.APPDATA ?? join(home, 'AppData', 'Roaming')
    const programs = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramW6432].filter((p): p is string => !!p)
    return [
      ...shared,
      join(roaming, 'npm'),
      join(local, 'Programs', 'Git', 'cmd'),
      join(local, 'Microsoft', 'WinGet', 'Links'),
      join(local, 'pnpm'),
      join(home, 'scoop', 'shims'),
      ...programs.flatMap((p) => [join(p, 'Git', 'cmd'), join(p, 'nodejs')])
    ]
  }
  const unix = ['/usr/local/bin', '/usr/bin', '/bin']
  return isMac ? [...shared, '/opt/homebrew/bin', ...unix] : [...shared, ...unix, '/snap/bin', '/home/linuxbrew/.linuxbrew/bin']
}

/** File names a command can have: on Windows `name.exe`, `name.cmd`… (PATHEXT), elsewhere the name itself. */
function fileNames(name: string): string[] {
  if (!isWindows || extname(name)) return [name]
  const exts = (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((e) => e.toLowerCase())
  return exts.map((ext) => `${name}${ext}`)
}

/** An executable file. Off Windows the execute bit counts: a broken npm install leaves a non-executable stub on the PATH. */
export function isFile(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false
    if (!isWindows) accessSync(path, constants.X_OK)
    return true
  } catch {
    // Windows: app execution aliases (WindowsApps\wt.exe, winget links) are reparse points stat cannot follow.
    if (!isWindows) return false
    try {
      return !lstatSync(path).isDirectory()
    } catch {
      return false
    }
  }
}

/** Every executable called `name` in the PATH, then in the usual install folders, one per real file. */
export async function findAllOnPath(name: string): Promise<string[]> {
  await adoptUserPath()
  const dirs = [...(process.env.PATH ?? '').split(delimiter), ...knownDirs()].filter(Boolean)
  const found: string[] = []
  const seen = new Set<string>()
  for (const dir of dirs) {
    for (const file of fileNames(name)) {
      const path = join(dir, file)
      if (!isFile(path)) continue
      let real = path
      try {
        real = realpathSync(path)
      } catch {
        // keep the path itself
      }
      if (seen.has(real)) continue
      seen.add(real)
      found.push(path)
    }
  }
  return found
}

/** The first executable called `name` in the PATH, then in the usual install folders. */
export async function findOnPath(name: string): Promise<string | undefined> {
  return (await findAllOnPath(name))[0]
}

/**
 * The agent install to run: people often have several (native installer, Homebrew, npm under
 * nvm…) and the PATH's first is not always current or even complete. The newest one that
 * answers `--version` wins; the PATH order breaks ties and is the fallback when none answers.
 */
async function newestInstall(name: string): Promise<string | undefined> {
  const all = await findAllOnPath(name)
  if (all.length < 2) return all[0]
  const versions = await Promise.all(
    all.map(async (path) => {
      let s: Spawnable
      try {
        s = spawnable(path, ['--version'])
      } catch {
        return undefined // a shim cmd.exe cannot run safely (a quote, ^ or % in its path): as one that does not answer
      }
      const { ok, out } = await new Promise<{ ok: boolean; out: string }>((done) => {
        execFile(s.command, s.args, { timeout: 10_000, encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: s.windowsVerbatimArguments }, (err, stdout) =>
          done({ ok: !err, out: stdout ?? '' })
        )
      })
      return ok ? parseVersion(out) : undefined
    })
  )
  let best: number | undefined
  versions.forEach((v, i) => {
    if (v && (best === undefined || compareVersions(v, versions[best]!) > 0)) best = i
  })
  return all[best ?? 0]
}

let toolOverride: (id: ToolId) => string | undefined = () => undefined

/**
 * Where the user pointed each tool (Settings → executables). Main registers it at startup (index.ts), so this folder
 * never reads the settings.
 */
export function setToolOverrides(resolver: (id: ToolId) => string | undefined): void {
  toolOverride = resolver
}

/** Each tool's executable name on the PATH (DeepSeek's CLI is `dsh`). */
export const TOOL_BINARIES: Record<ToolId, string> = { git: 'git', claude: 'claude', codex: 'codex', copilot: 'copilot', deepseek: 'dsh' }

/** Where a tool is: the override set in Settings when there is one, else the newest agent install / git on the PATH. */
export async function locateTool(id: ToolId): Promise<{ path?: string; missingOverride?: string }> {
  const override = toolOverride(id)?.trim()
  if (override) return existsSync(override) ? { path: override } : { missingOverride: override }
  const name = TOOL_BINARIES[id]
  return { path: id === 'git' ? await findOnPath(name) : await newestInstall(name) }
}

/** The tool's path, or its bare name (left to the PATH) when it was not found. */
export async function toolPath(id: ToolId): Promise<string> {
  return (await locateTool(id)).path ?? TOOL_BINARIES[id]
}

// ---- Install hints ---------------------------------------------------------------

/** How to install each tool on this OS, shown by the startup checks and in Settings. */
export function installCommand(id: ToolId): string {
  switch (id) {
    case 'git':
      return isMac ? 'xcode-select --install' : isWindows ? 'winget install --id Git.Git -e' : 'sudo apt install git (or your distribution’s package manager)'
    case 'claude':
      return isWindows ? 'irm https://claude.ai/install.ps1 | iex' : 'curl -fsSL https://claude.ai/install.sh | bash'
    case 'codex':
      return 'npm install -g @openai/codex'
    case 'copilot':
      return 'npm install -g @github/copilot'
    case 'deepseek':
      return 'npm install -g @deepseek-ai/dsh'
  }
}

/**
 * How to update the agent installed at `path`: by what installed that copy (Homebrew, npm…), else the install command,
 * which for Claude Code's own installer updates it in place. Another copy would leave this one old.
 */
export function updateCommand(id: ProviderId, path: string): string {
  let file = path
  try {
    file = cmdShimTarget(path) ?? realpathSync(path)
  } catch {
    // keep the path itself
  }
  const args = updateArgs(file, AGENT_PACKAGES[id])
  if (!args) return installCommand(id)
  // Plain words stay unquoted, as the user would type them (PowerShell reads a bare @ as its own).
  return !isWindows && args.every((arg) => /^[\w@./:-]+$/.test(arg)) ? args.join(' ') : shellInvocation(args[0], args.slice(1))
}

/** `engines.node` of the npm package `name` whose files hold `path` (an agent's executable); undefined when it is not one. */
export function packageNodeRange(path: string, name: string): string | undefined {
  try {
    let dir = dirname(cmdShimTarget(path) ?? realpathSync(path))
    while (dir !== dirname(dir)) {
      const file = join(dir, 'package.json')
      if (existsSync(file)) {
        const pkg = JSON.parse(readFileSync(file, 'utf8')) as { name?: string; engines?: { node?: string } }
        if (pkg.name === name) return pkg.engines?.node
      }
      dir = dirname(dir)
    }
  } catch {
    // not readable: not known
  }
  return undefined
}

/** How to install the GitHub CLI (optional: pull requests and cloning with the user's sign-in). */
export function ghInstallHint(): string {
  return isMac ? 'brew install gh' : isWindows ? 'winget install --id GitHub.cli' : 'see cli.github.com'
}

/** The OS file manager's name, for "Open in" and "Show in …" labels. */
export function fileManagerName(): string {
  return isMac ? 'Finder' : isWindows ? 'File Explorer' : 'Files'
}

// ---- Spawning --------------------------------------------------------------------

const isBatch = (path: string) => isWindows && /\.(cmd|bat)$/i.test(path)

export interface Spawnable {
  command: string
  args: string[]
  /** Pass on to spawn/execFile: the command line is already quoted for cmd.exe. */
  windowsVerbatimArguments?: boolean
}

/**
 * What to spawn to run `command` with `args`. On Windows, Node refuses to start a `.cmd` or `.bat` without a shell (npm
 * installs every CLI as such a shim), so those run through `cmd.exe /d /q /e:on /v:off /s /c` with cross-spawn 8's
 * escaping (`batchSpawn`, adapted in `cmd.ts`): quoted so both of a batch file's parses keep each argument whole,
 * `%VAR%` never expanded, and a line break (cmd.exe would end the line there) or a path cmd.exe would read otherwise
 * refused with a TypeError. Anything else, and every command on macOS and Linux, is returned unchanged.
 */
export function spawnable(command: string, args: readonly string[]): Spawnable {
  if (!isBatch(command)) return { command, args: [...args] }
  return { ...batchSpawn(command, args), windowsVerbatimArguments: true }
}

/**
 * The program an npm/pnpm `.cmd` shim starts (a `.js` script or an `.exe`), read from the shim
 * itself; undefined when `path` is not a shim or its target is missing. Windows only.
 */
export function cmdShimTarget(path: string): string | undefined {
  if (!isBatch(path)) return undefined
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    return undefined
  }
  for (const [, rel] of text.matchAll(/"%~?dp0%?\\?([^"%]+)"/gi)) {
    if (/(^|\\)node(\.exe)?$/i.test(rel)) continue
    const target = resolve(dirname(path), rel)
    if (isFile(target)) return target
  }
  return undefined
}

/**
 * What to spawn to run the program file at `path` with `args`. On Windows an npm shim's own script runs with node
 * directly (no cmd.exe quoting, no 8191-character line limit), else it goes through cmd.exe (`spawnable`).
 */
export async function programSpawn(path: string, args: readonly string[]): Promise<Spawnable> {
  const script = cmdShimTarget(path)
  const node = script && /\.[cm]?js$/i.test(script) ? await findOnPath('node') : undefined
  return script && node ? { command: node, args: [script, ...args] } : spawnable(path, args)
}

/**
 * Stops a process and everything it started. Windows has no signals: the tree is ended with
 * `taskkill /T /F` (a `.cmd` shim's cmd.exe would otherwise leave its node child running).
 */
export function killTree(child: ChildProcess, signal: NodeJS.Signals = 'SIGTERM'): void {
  if (child.exitCode !== null || child.signalCode !== null) return
  if (isWindows && child.pid) {
    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {})
    return
  }
  child.kill(signal)
}

/**
 * Spawns a process in its own process group off Windows (`detached`), so `killGroup` reaches everything it starts: a
 * test runner's workers and their browsers, the `npm install` of a setup script.
 */
export function groupSpawn(command: string, args: readonly string[], options: SpawnOptions): ChildProcess {
  return spawn(command, args, { ...options, detached: !isWindows })
}

/**
 * Signals the group of a `groupSpawn` child: what Ctrl-C in a terminal reaches. Tried even when the leader exited, since
 * its group can outlive it. Windows has no groups or signals: the tree ends with `taskkill /T /F`.
 */
export function killGroup(child: ChildProcess, signal: NodeJS.Signals = 'SIGTERM'): void {
  if (isWindows || !child.pid) return killTree(child, signal)
  try {
    process.kill(-child.pid, signal)
  } catch {
    // No group left (or not ours): the leader alone, if it still runs.
    killTree(child, signal)
  }
}

/** Whether anything of a `groupSpawn` child's group still runs, its leader or not (Windows: the child itself). */
export function groupRuns(child: ChildProcess): boolean {
  if (isWindows || !child.pid) return child.exitCode === null && child.signalCode === null
  try {
    process.kill(-child.pid, 0)
    return true
  } catch {
    return false
  }
}

/**
 * SIGKILL to what is left of a `groupSpawn` child's group after `seconds`, from a small process of its own: it happens
 * also when this one is gone by then (the app quits). It ends as soon as the group has. Nothing on Windows, where
 * `killGroup` ends the tree at once.
 */
export function killGroupLater(child: ChildProcess, seconds: number): void {
  if (isWindows || !child.pid || !groupRuns(child)) return
  const script = 'n=0; while [ "$n" -lt "$2" ]; do sleep 1; kill -s 0 -- "-$1" 2>/dev/null || exit 0; n=$((n+1)); done; kill -s KILL -- "-$1" 2>/dev/null'
  const watcher = spawn('/bin/sh', ['-c', script, 'sh', String(child.pid), String(seconds)], { detached: true, stdio: 'ignore' })
  watcher.on('error', () => {})
  watcher.unref()
}

// ---- Shells ----------------------------------------------------------------------

/** The user's shell: $SHELL on macOS and Linux, PowerShell 7 (`pwsh`) or else Windows PowerShell on Windows. */
export async function userShell(): Promise<string> {
  if (isWindows) return (await findOnPath('pwsh')) ?? 'powershell.exe'
  return process.env.SHELL || (isMac ? '/bin/zsh' : '/bin/bash')
}

/** PowerShell's -EncodedCommand argument: no quoting rules to get wrong, multi-line scripts work. */
const encoded = (script: string) => Buffer.from(script, 'utf16le').toString('base64')

/**
 * Runs `script` non-interactively in the user's shell (setup scripts): `$SHELL -c` on macOS and
 * Linux, PowerShell without its profile on Windows.
 */
export async function shellScript(script: string): Promise<{ command: string; args: string[] }> {
  const shell = await userShell()
  if (isWindows) return { command: shell, args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded(script)] }
  return { command: shell, args: ['-c', script] }
}

/**
 * An interactive shell for a terminal view, running `command` when given: a login shell on
 * macOS and Linux, PowerShell (with the user's profile) on Windows.
 */
export async function interactiveShell(command?: string): Promise<{ command: string; args: string[] }> {
  const shell = await userShell()
  if (isWindows) return { command: shell, args: command ? ['-NoLogo', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded(command)] : ['-NoLogo'] }
  return { command: shell, args: command ? ['-l', '-i', '-c', command] : ['-l'] }
}

/** Single-quoted for a POSIX shell. */
export const shQuote = (text: string) => `'${text.replace(/'/g, "'\\''")}'`

/** Single-quoted for PowerShell. */
export const psQuote = (text: string) => `'${text.replace(/'/g, "''")}'`

/** A command line printing the file at `path`, for the system shell a CLI runs its helpers with: `/bin/sh`, cmd on Windows. */
export function printFileCommand(path: string): string {
  return isWindows ? `type "${path}"` : `cat ${shQuote(path)}`
}

/** Runs `path` with `args` from a shell command line on this OS (PowerShell needs `&` before a quoted path). */
export function shellInvocation(path: string, args: string[]): string {
  return isWindows ? `& ${[path, ...args].map(psQuote).join(' ')}` : [path, ...args].map(shQuote).join(' ')
}

/** Terminal emulators tried on Linux, most specific first, with how each runs a command and sets its folder. */
export const LINUX_TERMINALS: { id: string; name: string; bin: string; exec: string[]; cwd?: (dir: string) => string[] }[] = [
  { id: 'x-terminal-emulator', name: 'Terminal', bin: 'x-terminal-emulator', exec: ['-e'] },
  { id: 'gnome-terminal', name: 'GNOME Terminal', bin: 'gnome-terminal', exec: ['--'], cwd: (dir) => [`--working-directory=${dir}`] },
  { id: 'konsole', name: 'Konsole', bin: 'konsole', exec: ['-e'], cwd: (dir) => ['--workdir', dir] },
  { id: 'xfce4-terminal', name: 'Xfce Terminal', bin: 'xfce4-terminal', exec: ['-x'], cwd: (dir) => [`--working-directory=${dir}`] },
  { id: 'xterm', name: 'XTerm', bin: 'xterm', exec: ['-e'] }
]

function launch(command: string, args: string[], options: { cwd?: string; windowsVerbatimArguments?: boolean } = {}): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      windowsVerbatimArguments: options.windowsVerbatimArguments
    })
    child.once('error', fail)
    child.once('spawn', () => {
      child.unref()
      done()
    })
  })
}

/**
 * Windows: opens a new console window running a console program (PowerShell) in `cwd`, through
 * `cmd /c start` so the window is its own and outlives the app. Only plain arguments (flags, an
 * `-EncodedCommand` in base64): anything cmd.exe could read otherwise is refused.
 */
export function openConsoleWindow(program: string, args: string[], cwd?: string): Promise<void> {
  const unsafe = args.find((a) => !/^[\w\-+/=.:]+$/.test(a))
  if (unsafe !== undefined) return Promise.reject(new Error(`Not a plain argument for cmd.exe: ${unsafe}`))
  const line = ['start', '""', `"${program}"`, ...args].join(' ')
  return launch(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], { cwd, windowsVerbatimArguments: true })
}

/**
 * Opens a terminal window running `command` (a line for this OS's shell: zsh/bash, or
 * PowerShell on Windows) and leaves it open. macOS: Terminal. Windows: a new PowerShell
 * window. Linux: the first terminal emulator found. Rejects with the command to run by hand
 * when no terminal can be opened.
 */
export async function runInTerminal(command: string): Promise<void> {
  const byHand = new Error(`Run this in a terminal: ${command}`)
  if (isMac) {
    await openInMacTerminal(command, await userShell()).catch(() => {
      throw byHand
    })
    return
  }
  if (isWindows) {
    const shell = await userShell()
    await openConsoleWindow(shell, ['-NoLogo', '-NoExit', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded(command)], homedir()).catch(() => {
      throw byHand
    })
    return
  }
  for (const term of LINUX_TERMINALS) {
    const bin = await findOnPath(term.bin)
    if (!bin) continue
    try {
      return await launch(bin, [...term.exec, 'bash', '-lc', `${command}; exec bash`])
    } catch {
      /* try the next one */
    }
  }
  throw byHand
}

/**
 * macOS: a `.command` file opened in Terminal, which runs it in a new window. Never AppleScript's
 * `do script`: that needs the Automation permission for Terminal, which macOS refuses without a
 * prompt to an app (or, in `pnpm dev`, the terminal app that started it) that does not declare it,
 * leaving Terminal open with nothing typed. The command runs in the user's interactive login shell
 * (their PATH: nvm, Homebrew), then that shell stays open; the file deletes itself first.
 */
async function openInMacTerminal(command: string, shell: string): Promise<void> {
  const file = join(tmpdir(), `renshi-${randomUUID()}.command`)
  const stay = `${command}; exec ${shQuote(shell)} -l`
  await writeFile(file, `#!/bin/sh\nrm -f ${shQuote(file)}\nexec ${shQuote(shell)} -l -i -c ${shQuote(stay)}\n`, { mode: 0o700 })
  await new Promise<void>((done, fail) => execFile('open', ['-a', 'Terminal', file], (err) => (err ? fail(err) : done())))
}

/** Opens a terminal window in `dir` (Linux), with the first emulator found. */
export async function openLinuxTerminal(dir: string, id?: string): Promise<void> {
  for (const term of LINUX_TERMINALS.filter((t) => !id || t.id === id)) {
    const bin = await findOnPath(term.bin)
    if (!bin) continue
    return launch(bin, term.cwd?.(dir) ?? [], { cwd: dir })
  }
  throw new Error('No terminal found.')
}

/** Starts a GUI program detached from the app (an editor opening a folder). `.cmd` launchers go through cmd.exe. */
export function launchDetached(command: string, args: string[], cwd?: string): Promise<void> {
  const s = spawnable(command, args)
  return launch(s.command, s.args, { cwd, windowsVerbatimArguments: s.windowsVerbatimArguments })
}

// ---- Git Bash (Claude Code on Windows) ---------------------------------------------

/**
 * Git for Windows' bash.exe, which Claude Code needs on Windows: next to the git in use
 * (`<Git>\cmd\git.exe` → `<Git>\bin\bash.exe`), else in the usual install folders.
 */
export async function gitBashPath(): Promise<string | undefined> {
  if (!isWindows) return undefined
  const roots: string[] = []
  const git = (await locateTool('git')).path
  if (git) {
    // <Git>\cmd\git.exe, <Git>\bin\git.exe or <Git>\mingw64\bin\git.exe
    for (let dir = dirname(git), i = 0; i < 3; i++, dir = dirname(dir)) roots.push(dir)
  }
  const programs = [process.env.ProgramFiles, process.env.ProgramW6432, process.env['ProgramFiles(x86)']].filter((p): p is string => !!p)
  roots.push(
    ...programs.map((p) => join(p, 'Git')),
    join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'Programs', 'Git'),
    join(homedir(), 'scoop', 'apps', 'git', 'current')
  )
  return roots.map((root) => join(root, 'bin', 'bash.exe')).find(isFile)
}

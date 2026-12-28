// The built app launched for pnpm smoke and pnpm try: a throwaway data folder, Playwright's Electron launch, the app's
// menu, a close that never hangs, and (pnpm try) fake agent CLIs and an Xvfb of its own. Plain Node, no dependency
// beyond playwright-core.
const { _electron } = require('playwright-core')
const { spawn } = require('child_process')
const fs = require('fs'), os = require('os'), path = require('path')

const ROOT = path.resolve(__dirname, '..')
const IS_LINUX = process.platform === 'linux'
const IS_WINDOWS = process.platform === 'win32'

/**
 * A fresh data folder: settings.json (onboarded, then `settings`) and an empty `project/` folder beside it. Two runs never
 * share one, so the app's single-instance lock never quits a second launch.
 */
function throwawayData(name, settings = {}) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), `renshi-${name}-`))
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ onboarded: true, userName: 'Try', ...settings }))
  const project = path.join(data, 'project')
  fs.mkdirSync(project)
  return { data, project, remove: () => fs.rmSync(data, { recursive: true, force: true, maxRetries: 3 }) }
}

/**
 * The built app (pnpm build first) on that data folder; No-project sessions' folders inside it, never in the real home.
 * `switches`: Chromium's, such as `--force-device-scale-factor=2`.
 */
function launchApp(data, env = process.env, switches = []) {
  if (!fs.existsSync(path.join(ROOT, 'out', 'main', 'index.js'))) throw new Error('No build in out/: run pnpm build first.')
  const noProject = env.RENSHI_NO_PROJECT_DIR || path.join(data, 'no-project')
  return _electron.launch({ cwd: ROOT, args: [...switches, '.', `--user-data-dir=${data}`], env: { ...env, RENSHI_NO_PROJECT_DIR: noProject } })
}

/**
 * Closes the app, killed when it has not quit within `ms` (a close can hang on a renderer stuck in a dialog or a
 * debugger). Playwright starts Electron in a process group of its own off Windows: the kill reaches its helpers too.
 */
async function closeApp(app, ms = 5000) {
  const proc = app.process()
  const closed = await Promise.race([app.close().then(() => true, () => false), wait(ms).then(() => false)])
  if (closed && proc.exitCode !== null) return
  killGroup(proc)
}

/** SIGKILL to a child's process group (Playwright and `spawnDetached` start them as one), else to the child alone. */
function killGroup(proc) {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return
  try {
    if (IS_WINDOWS) proc.kill('SIGKILL')
    else process.kill(-proc.pid, 'SIGKILL')
  } catch {
    try {
      proc.kill('SIGKILL')
    } catch {
      // already gone
    }
  }
}

/** Clicks the enabled menu item of that label (under the top menu `top`, if given); throws when there is none. Menu
 * commands go through the app's own menu: keys typed into the page skip it. */
async function menu(app, label, top) {
  const clicked = await app.evaluate(({ Menu }, { label, top }) => {
    const search = (items) => {
      for (const item of items) {
        if (item.label === label && item.enabled && item.click) return item
        const inner = item.submenu && search(item.submenu.items)
        if (inner) return inner
      }
    }
    const items = Menu.getApplicationMenu()?.items ?? []
    const item = search(top ? items.filter((i) => i.label === top) : items)
    if (!item) return false
    item.click()
    return true
  }, { label, top })
  if (!clicked) throw new Error(`not found menu item ${top ? top + ' › ' : ''}${label}`)
}

/** The agents' binaries, as `TOOL_BINARIES` (src/main/platform/index.ts) names them. */
const AGENT_BINARIES = { claude: 'claude', codex: 'codex', copilot: 'copilot', deepseek: 'dsh' }

/**
 * Fake agent CLIs in the data folder's `bin` (scripts/fake-agent.cjs behind each name), so a message never reaches a real
 * agent: written into its settings.json (Settings → executables wins over the login shell's PATH and the usual install
 * folders). Returns the environment to launch the app with: `bin` first on its PATH, what the agents are sent written to
 * `dir` (`readPrompts`), how they answer for their models read from it (`modelsFile`).
 */
function fakeAgents(dir) {
  const bin = path.join(dir, 'bin')
  fs.mkdirSync(bin, { recursive: true })
  const script = path.join(__dirname, 'fake-agent.cjs')
  const executables = {}
  for (const [id, name] of Object.entries(AGENT_BINARIES)) {
    const file = path.join(bin, IS_WINDOWS ? `${name}.cmd` : name)
    fs.writeFileSync(
      file,
      IS_WINDOWS ? `@"${process.execPath}" "${script}" ${id} %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${script}" ${id} "$@"\n`,
      { mode: 0o755 }
    )
    executables[id] = file
  }
  const settingsFile = path.join(dir, 'settings.json')
  fs.writeFileSync(settingsFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')), executables }))
  return { ...process.env, PATH: bin + path.delimiter + process.env.PATH, RENSHI_TRY_PROMPTS: promptsFile(dir), RENSHI_TRY_MODELS: modelsFile(dir) }
}

const promptsFile = (dir) => path.join(dir, 'prompts.jsonl')
/** How the fake agents of that data folder answer for their models (scripts/fake-agent.cjs). */
const modelsFile = (dir) => path.join(dir, 'try-models.json')

/** The messages the fake agents of that data folder were sent, oldest first: `{ agent, text, systemAppend? }` (scripts/fake-agent.cjs). */
function readPrompts(dir) {
  if (!fs.existsSync(promptsFile(dir))) return []
  return fs.readFileSync(promptsFile(dir), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
}

/**
 * The `spawnDetached` children still running: in groups of their own, a Ctrl-C never reaches them, so they are killed
 * as this process exits, however it exits (a crash, Playwright's own exit on a signal).
 */
const detached = new Set()
process.on('exit', () => detached.forEach(killGroup))

/**
 * A command in a process group of its own (so `killGroup` reaches what it starts), on Linux without the file
 * descriptors this process inherited past stdio: under `flock` one of them holds the lock, and an Xvfb or ffmpeg
 * keeping it would hold the lock for as long as it outlives us.
 */
function spawnDetached(command, args, options = {}) {
  const [cmd, argv] = IS_LINUX
    ? ['/bin/sh', ['-c', 'for fd in /proc/$$/fd/*; do n=${fd##*/}; [ "$n" -gt 2 ] && eval "exec $n>&-" 2>/dev/null; done; exec "$@"', 'sh', command, ...args]]
    : [command, args]
  const child = spawn(cmd, argv, { detached: !IS_WINDOWS, ...options })
  detached.add(child)
  child.once('exit', () => detached.delete(child))
  return child
}

/**
 * On Linux without a DISPLAY, an Xvfb of our own (a free display, a screen of `width`×`height`): `{ display, own: true,
 * stop }`, else `{ display: process.env.DISPLAY, own: false, stop() {} }`.
 */
async function ensureDisplay(width = 1440, height = 900) {
  if (!IS_LINUX || process.env.DISPLAY) return { display: process.env.DISPLAY, own: false, stop() {} }
  const xvfb = spawnDetached('Xvfb', ['-displayfd', '1', '-screen', '0', `${width}x${height}x24`, '-nolisten', 'tcp'], { stdio: ['ignore', 'pipe', 'ignore'] })
  let quit
  const display = await new Promise((resolve, reject) => {
    let said = ''
    const timer = setTimeout(() => reject(new Error('Xvfb did not start within 10 s')), 10_000)
    quit = (code) => { clearTimeout(timer); reject(new Error('Xvfb quit with ' + code)) }
    xvfb.on('error', (e) => { clearTimeout(timer); reject(new Error('Xvfb could not start (is it installed?): ' + e.message)) })
    xvfb.on('exit', quit)
    xvfb.stdout.on('data', (d) => {
      said += d
      const n = /^(\d+)\n/.exec(said)?.[1]
      if (n) { clearTimeout(timer); resolve(':' + n) }
    })
  }).catch((e) => { killGroup(xvfb); throw e })
  xvfb.off('exit', quit)
  return { display, own: true, stop: () => killGroup(xvfb) }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms).unref())

module.exports = { ROOT, IS_LINUX, throwawayData, launchApp, closeApp, killGroup, menu, fakeAgents, readPrompts, modelsFile, spawnDetached, ensureDisplay, wait }

// pnpm try <check.cjs> [--timeout <s>] [--out <dir>]: after pnpm build, launches the built app as pnpm smoke does (a
// throwaway data folder, fake agent CLIs: scripts/fake-agent.cjs; on Linux without a DISPLAY an Xvfb of its own), waits
// for the window at 1440×900 (on an Xvfb of its own drawn at 2x, as on a Retina Mac: screenshots of 2880×1800), then
// runs the check, a file exporting
//   module.exports = async ({ app, page, shot, video, newSession, openSettings, menu, dump, step, prompts, models, project, out }) => { … }
// How to write one: scripts/CLAUDE.md; an example: scripts/try-examples/settings.cjs. A locator waits 5 s at most
// (page.setDefaultTimeout), the whole run --timeout seconds (120). On a failure or the deadline: a screenshot
// (failure.png), the visible buttons (dump), exit 1. Electron, ffmpeg and Xvfb never outlive the run.
const { execFileSync } = require('child_process')
const fs = require('fs'), os = require('os'), path = require('path')
const { IS_LINUX, closeApp, ensureDisplay, fakeAgents, killGroup, launchApp, menu, modelsFile, readPrompts, spawnDetached, throwawayData, wait } = require('./app-launch.cjs')

const WIDTH = 1440, HEIGHT = 900
/** Device pixels per CSS pixel: 2 on an Xvfb of our own (a server's screenshots as sharp as a Retina Mac's), else the screen's. */
let scale = 1
const LOCATOR_TIMEOUT = 5000

function usage(message) {
  if (message) console.error(message)
  console.error('usage: pnpm try <check.cjs> [--timeout <seconds>] [--out <dir>]   (after pnpm build)')
  process.exit(2)
}

const argv = process.argv.slice(2)
let file, seconds = 120, out
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--timeout') seconds = Number(argv[++i])
  else if (argv[i] === '--out') out = argv[++i]
  else if (argv[i].startsWith('-')) usage('unknown option ' + argv[i])
  else if (!file) file = argv[i]
  else usage('one check at a time')
}
if (!file) usage()
if (!(seconds > 0)) usage('--timeout takes seconds')
file = path.resolve(file)
if (!fs.existsSync(file)) usage('no such check: ' + file)
const name = path.basename(file).replace(/\.[cm]?js$/, '')
out = path.resolve(out ?? fs.mkdtempSync(path.join(os.tmpdir(), `renshi-try-${name}-`)))
fs.mkdirSync(out, { recursive: true })

const started = Date.now()
const elapsed = () => ((Date.now() - started) / 1000).toFixed(1) + 's'
const log = (line) => console.log(`[try ${elapsed()}] ${line}`)

/** What runs at the end, whichever way the run ends: newest first. */
const cleanups = []
let app, page, ending = false

/** Stops the recording, closes the app (killed after 5 s), stops Xvfb, removes the data folder; then exits. */
async function end(code) {
  if (ending) return
  ending = true
  for (const cleanup of cleanups.reverse()) {
    try {
      await Promise.race([cleanup(), wait(8000)])
    } catch (e) {
      log('cleanup: ' + (e.message || e))
    }
  }
  log(code ? `FAILED (output in ${out})` : `passed (output in ${out})`)
  process.exit(code)
}

/** On a failure: a screenshot and the visible buttons, each bounded so a stuck renderer cannot hold the exit. */
async function report(reason) {
  log('✗ ' + reason)
  if (!page) return
  const shotFile = path.join(out, 'failure.png')
  const took = await Promise.race([page.screenshot({ path: shotFile }).then(() => true, () => false), wait(5000).then(() => false)])
  if (took) log('failure screenshot: ' + shotFile)
  await Promise.race([dump().catch(() => {}), wait(5000)])
}

/** A failure, wherever it came from (the check, the kit, a promise nobody awaited): reported once, then `end`. */
async function fail(e) {
  clearTimeout(deadline)
  if (ending) return
  await report(`${e?.step ? `step "${e.step}": ` : ''}${String(e?.message || e).split('\n').slice(0, 6).join('\n')}`)
  await end(1)
}
process.on('unhandledRejection', fail)
process.on('uncaughtException', fail)

const deadline = setTimeout(() => void fail(new Error(`deadline: the run took more than ${seconds} s (--timeout)`)), seconds * 1000)
// A second signal while `end` runs exits at once (the exit handlers below still kill and remove).
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP']
const onSignal = () => (ending ? process.exit(130) : void end(130))
for (const signal of SIGNALS) process.on(signal, onSignal)

/** The visible buttons, menu items, tabs and text fields: each one's role, title, aria-label and text. */
async function dump() {
  const rows = await page.evaluate(() => {
    const seen = (el) => {
      const box = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none'
    }
    const clip = (s) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
    const els = document.querySelectorAll('button, [role="button"], [role="menuitem"], [role="tab"], [role="option"], input, textarea, [contenteditable="true"]')
    return [...els].filter(seen).map((el) => {
      const role = el.getAttribute('role') || el.tagName.toLowerCase()
      const parts = [role]
      const text = clip(el.innerText || el.value || el.getAttribute('placeholder'))
      if (text) parts.push(JSON.stringify(text))
      for (const attr of ['aria-label', 'title', 'data-slot']) if (el.getAttribute(attr)) parts.push(`${attr}=${JSON.stringify(clip(el.getAttribute(attr)))}`)
      return parts.join(' ')
    })
  })
  console.log(`--- dump: ${rows.length} visible controls ---\n${rows.slice(0, 200).join('\n')}${rows.length > 200 ? `\n… ${rows.length - 200} more` : ''}\n--- end of dump ---`)
}

;(async () => {
  log(`check ${file}, deadline ${seconds} s, output in ${out}`)
  // A screen larger than the window: on one its exact size, the window comes out a pixel short. Sized for 2x.
  const screen = await ensureDisplay((WIDTH + 160) * 2, (HEIGHT + 100) * 2)
  cleanups.push(() => screen.stop())
  if (screen.own) scale = 2
  fontNote()
  const { data, project, remove } = throwawayData('try')
  cleanups.push(() => remove())
  // An exit before `end` is done (a second Ctrl-C): the app killed, its data folder removed all the same.
  process.on('exit', () => {
    killGroup(app?.process())
    try { remove() } catch { /* left for the OS's temporary files */ }
  })
  const env = { ...fakeAgents(data), ...(screen.display && { DISPLAY: screen.display }) }
  const check = require(file)
  if (typeof check !== 'function') throw new Error(`${file} must export an async function: module.exports = async ({ page, shot, … }) => { … }`)
  // How the agents answer for their models from the start (the app reads them as it opens).
  if (check.models) fs.writeFileSync(modelsFile(data), JSON.stringify(check.models))
  // Files the check puts in the data folder before the app opens (a copy the app reads at launch).
  if (check.before) await check.before({ data, project })

  app = await launchApp(data, env, scale > 1 ? [`--force-device-scale-factor=${scale}`] : [])
  cleanups.push(() => closeApp(app))
  // Playwright answers these signals too, and on a Ctrl-C closes the app and exits before `end` has ended the video,
  // stopped Xvfb and removed the data folder: only ours answers.
  for (const signal of SIGNALS) for (const listener of process.listeners(signal)) if (listener !== onSignal) process.off(signal, listener)
  page = await app.firstWindow()
  page.setDefaultTimeout(LOCATOR_TIMEOUT)
  page.on('pageerror', (e) => log('page error: ' + e.message))
  await ready(app)
  // The throwaway project, so New session has somewhere to start.
  await page.evaluate((p) => window.api.projects.add(p), project)
  log(`ready: window ${WIDTH}×${HEIGHT}${scale > 1 ? ` at ${scale}x` : ''}, project ${project}`)

  let shots = 0
  const shot = async (label = 'shot') => {
    const target = path.join(out, `${String(++shots).padStart(2, '0')}-${label.replace(/[^\w.-]+/g, '-')}.png`)
    await page.screenshot({ path: target })
    log('screenshot: ' + target)
    return target
  }
  const video = recorder(app, screen.display)
  cleanups.push(() => video.stop())
  const step = async (label, run) => {
    const from = Date.now()
    log('▶ ' + label)
    try {
      const result = await run()
      log(`✓ ${label} (${((Date.now() - from) / 1000).toFixed(1)}s)`)
      return result
    } catch (e) {
      e.step ??= label
      throw e
    }
  }
  const sidebar = page.locator('[data-sidebar="sidebar"]')
  const composer = page.getByRole('textbox', { name: 'Message' })
  const newSession = async () => {
    await sidebar.locator('button[title="New session"]').first().click()
    await composer.waitFor({ state: 'visible', timeout: 10_000 })
    return composer
  }
  const openSettings = async (pageName) => {
    await sidebar.locator('[data-sidebar="footer"] button[aria-label="Settings"]').click()
    await page.locator('button[title="Back (Esc)"]').waitFor({ state: 'visible' })
    if (pageName) {
      const row = page.locator('[data-sidebar="menu-button"]').filter({ hasText: new RegExp('^\\s*' + pageName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })
      await row.first().click()
      await page.waitForTimeout(300)
    }
  }

  await check({ app, page, shot, video, newSession, openSettings, menu: (label, top) => menu(app, label, top), dump, step, prompts: () => readPrompts(data), models: (how) => fs.writeFileSync(modelsFile(data), JSON.stringify(how)), project, out })
  clearTimeout(deadline)
  await end(0)
})().catch(fail)

/** Waits for the main window, shown, its content 1440×900, the sidebar drawn. */
async function ready(app) {
  await app.evaluate(async ({ BrowserWindow }, { width, height }) => {
    const until = Date.now() + 20_000
    let win
    while (!(win = BrowserWindow.getAllWindows().find((w) => w.isVisible())) && Date.now() < until) await new Promise((r) => setTimeout(r, 100))
    if (!win) throw new Error('no window became visible within 20 s')
    if (win.isMaximized()) win.unmaximize()
    win.setContentSize(width, height)
    win.setPosition(0, 0)
  }, { width: WIDTH, height: HEIGHT })
  await page.locator('[data-sidebar="sidebar"]').first().waitFor({ state: 'visible', timeout: 20_000 })
  const size = await page.evaluate(() => [window.innerWidth, window.innerHeight])
  if (size[0] !== WIDTH || size[1] !== HEIGHT) log(`note: the page is ${size[0]}×${size[1]} (the screen is smaller than ${WIDTH}×${HEIGHT})`)
}

/** On Linux, a note when Inter is missing: `--font-sans` then falls back to the desktop's font, far from macOS's SF Pro. */
function fontNote() {
  if (!IS_LINUX) return
  try {
    if (execFileSync('fc-list', [':family=Inter', 'family'], { encoding: 'utf8', timeout: 5000 }).trim()) return
    const instead = execFileSync('fc-match', ['-f', '%{family}', 'sans-serif'], { encoding: 'utf8', timeout: 5000 }).trim()
    log(`note: Inter is not installed: the text is in ${instead}, which does not look like macOS`)
  } catch {
    // no fontconfig tools: nothing to say
  }
}

/**
 * The video: ffmpeg's x11grab of the window's part of the X display (its device pixels, scaled down to the window's
 * size). Never Playwright's recordVideo, which hangs Electron. Without a DISPLAY (macOS, Windows) start() says so and
 * records nothing.
 */
function recorder(app, display) {
  let ffmpeg, target
  return {
    async start(label = 'video') {
      if (ffmpeg) throw new Error('a video is already recording')
      if (!display) return log('video: no X display here (Linux only), nothing recorded')
      const { x, y, width, height } = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.isVisible()).getContentBounds())
      target = path.join(out, `${label.replace(/[^\w.-]+/g, '-')}.mp4`)
      const even = (n) => n - (n % 2)
      const grab = ['-video_size', `${even(width * scale)}x${even(height * scale)}`, '-i', `${display}+${x * scale},${y * scale}`]
      const size = scale > 1 ? ['-vf', `scale=${even(width)}:${even(height)}:flags=lanczos`] : []
      ffmpeg = spawnDetached('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-framerate', '15', ...grab, ...size, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', target], { stdio: ['pipe', 'ignore', 'inherit'] })
      ffmpeg.on('error', (e) => log('video: ffmpeg could not start: ' + e.message))
      await wait(500)
      if (ffmpeg.exitCode !== null) { ffmpeg = undefined; throw new Error('ffmpeg quit at once: no video') }
      log('video: recording ' + target)
    },
    /** Ends the file cleanly ("q"), killed after 5 s. */
    async stop() {
      if (!ffmpeg) return
      const proc = ffmpeg
      ffmpeg = undefined
      const done = new Promise((resolve) => proc.once('exit', resolve))
      try { proc.stdin.end('q') } catch { /* gone */ }
      if (!(await Promise.race([done.then(() => true), wait(5000).then(() => false)]))) killGroup(proc)
      log('video: ' + target)
      return target
    }
  }
}

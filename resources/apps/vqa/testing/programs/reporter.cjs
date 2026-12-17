// Testing's reporter, which the project's own Playwright loads (every version from 1.40): plain CommonJS, no import but
// Node's. Testing copies it into its data folder and names it with --reporter (programPath in programs.ts). What it writes:
// reporter.ts.
'use strict'
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const list = process.env.RENSHI_TESTING_LIST
const dir = process.env.RENSHI_TESTING_DIR
const root = process.cwd()
const quietly = (work) => { try { return work() } catch { return undefined } }
const append = (name, data) => quietly(() => fs.appendFileSync(path.join(dir, name), JSON.stringify(data) + '\n'))
const inside = (file, folder) => { const rel = path.relative(folder, file); return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel) }
/** From the session's folder, with "/"; nothing for a file of elsewhere (a package, Node). */
const local = (file) => (file && inside(file, root) && !/[\\/]node_modules[\\/]/.test(file) ? path.relative(root, file).split(path.sep).join('/') : undefined)
const plain = (text) => String(text == null ? '' : text).replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '')

function describes(test) {
  // A suite says what it is from 1.44 on; before, a group without a title is left out.
  if (!test.parent.type) return test.titlePath().slice(3, -1)
  const titles = []
  for (let s = test.parent; s && s.type === 'describe'; s = s.parent) titles.unshift(s.title)
  return titles
}
const projectOf = (test) => quietly(() => test.parent.project())
const fileOf = (test) => path.relative(root, test.location.file).split(path.sep).join('/')
// The same sum as Testing had before it was an app: the links between old and new results hold.
const idOf = (test) => crypto.createHash('sha256').update(JSON.stringify([fileOf(test), ...describes(test), test.title])).digest('hex').slice(0, 24)

const sources = new Map()
const linesOf = (file) => {
  if (!sources.has(file)) sources.set(file, quietly(() => fs.readFileSync(file, 'utf8').split(/\r?\n/)))
  return sources.get(file)
}
/** The lines of a test: from its own to the one that closes it, at the same distance from the left. */
function linesOfTest(test) {
  const lines = linesOf(test.location.file)
  if (!lines) return undefined
  const from = test.location.line
  const left = (line) => /^\s*/.exec(line)[0].length
  const start = left(lines[from - 1] || '')
  let to = from
  while (to < lines.length && to - from < 400 && !(lines[to].trim() && left(lines[to]) <= start && /^\s*[})\]]/.test(lines[to]))) {
    if (lines[to].trim() && left(lines[to]) < start) { to--; break }
    to++
  }
  // A test on one line: what follows it is another one.
  if (/\)\s*;?\s*$/.test(lines[from - 1] || '') && !/[({[]\s*;?\s*$/.test(lines[from - 1] || '')) to = from - 1
  return { from, lines: lines.slice(from - 1, to + 1) }
}
function excerpts(test, errors) {
  const out = []
  const own = linesOfTest(test)
  const at = errors.map((e) => e.location).filter((l) => l && local(l.file))
  if (own) {
    const here = at.find((l) => l.file === test.location.file && l.line >= own.from && l.line < own.from + own.lines.length)
    // 80 lines at most, around the one that failed.
    const skip = here ? Math.max(0, Math.min(here.line - own.from - 60, own.lines.length - 80)) : 0
    out.push({ file: fileOf(test), from: own.from + skip, lines: own.lines.slice(skip, skip + 80), failing: here && here.line })
    if (here) at.splice(at.indexOf(here), 1)
  }
  for (const l of at.slice(0, 2)) {
    const lines = linesOf(l.file)
    if (!lines) continue
    const from = Math.max(1, l.line - 6)
    out.push({ file: local(l.file), from, lines: lines.slice(from - 1, l.line + 4), failing: l.line })
  }
  return out
}

/** What was typed stays out of a message too: Playwright repeats it in its log. */
const quiet = (message) => plain(message).replace(/\b(fill|type|pressSequentially|insertText)\((["'])(?:\\.|(?!\2).)*\2/g, '$1("…"')
const errorOf = (e) => ({
  message: quiet([e.message || e.value].filter(Boolean).join('')),
  file: e.location && local(e.location.file),
  line: e.location && e.location.line,
  stack: e.message ? undefined : plain(e.stack)
})

const LOCATOR = /^(?:getBy|locator|frameLocator|internal:)/
function stepOf(step, start) {
  const typed = /^(?:Fill|Type|Insert) "/.test(step.title)
  // 'Fill "x" getByLabel(...)' → 'Fill getByLabel(...)'
  const title = typed ? step.title.replace(/^(\w+) "(?:\\.|[^"\\])*"/, '$1').trim() : step.title
  const params = step.params || {}
  const subtitle = [params.locator, params.url, step.subtitle].find((s) => typeof s === 'string' && s)
  return {
    title: typed && title === step.title ? title.split(' ')[0] : title,
    subtitle: subtitle && (!typed || LOCATOR.test(subtitle)) ? String(subtitle) : undefined,
    category: step.category,
    startMs: Math.max(0, step.startTime - start),
    durationMs: step.duration,
    file: step.location && local(step.location.file),
    line: step.location && local(step.location.file) ? step.location.line : undefined,
    failed: step.error ? true : undefined,
    steps: step.steps && step.steps.length ? step.steps.slice(0, 500).map((s) => stepOf(s, start)) : undefined
  }
}

const EXTENSIONS = { 'text/plain': 'txt', 'text/markdown': 'md', 'application/json': 'json', 'text/html': 'html', 'image/png': 'png', 'image/jpeg': 'jpg', 'video/webm': 'webm', 'application/zip': 'zip' }
/** The files of a try, all in the batch's folder: what is written elsewhere, or nowhere, is copied there. */
function filesOf(result, n) {
  const out = []
  const keep = (name) => { const to = path.join(dir, 'results', String(n)); fs.mkdirSync(to, { recursive: true }); return path.join(to, out.length + '-' + name.replace(/[^\w.-]+/g, '-').slice(-80)) }
  for (const a of result.attachments) {
    if (a.name.startsWith('_')) continue
    quietly(() => {
      let file = a.path
      if (!file && a.body) {
        const extension = EXTENSIONS[String(a.contentType).split(';')[0]]
        file = keep(extension && !a.name.endsWith('.' + extension) ? a.name + '.' + extension : a.name)
        fs.writeFileSync(file, a.body)
      } else if (file && !inside(path.resolve(file), dir)) {
        const copy = keep(path.basename(file))
        fs.copyFileSync(file, copy)
        file = copy
      }
      if (file) out.push({ name: a.name, type: String(a.contentType), path: path.resolve(file) })
    })
  }
  return out
}
const printed = (chunks) => {
  const text = plain((chunks || []).map(String).join(''))
  return text.length > 64000 ? '…\n' + text.slice(-64000) : text
}

/** Whether a project's site is on another computer. Without an address, or with one that is no address: not known to be. */
function elsewhere(project) {
  const host = quietly(() => new URL(project.use.baseURL).hostname.replace(/^\[|\]$/g, ''))
  return !!host && !/^(localhost|.+\.localhost|127\..+|::1|0\.0\.0\.0)$/i.test(host)
}
/** An array of web servers is in no documented field: "config.webServer" is then null. */
function serversOf(config) {
  for (const symbol of Object.getOwnPropertySymbols(config)) {
    const inner = config[symbol]
    if (inner && Array.isArray(inner.webServers)) return inner.webServers.length
  }
  return config.webServer ? 1 : 0
}
const projectsOf = (config) => config.projects.map((p) => ({ name: p.name || '', testDir: p.testDir, elsewhere: elsewhere(p) }))

class Listing {
  constructor() { this.out = { tests: [], projects: [], errors: [], servers: 0 } }
  printsToStdio() { return false }
  save() { quietly(() => fs.writeFileSync(list, JSON.stringify(this.out))) }
  onBegin(config, suite) {
    this.out.version = config.version
    this.out.projects = projectsOf(config)
    this.out.servers = serversOf(config)
    this.out.tests = suite.allTests().map((test) => {
      const code = linesOfTest(test)
      return {
        id: idOf(test), title: test.title, describes: describes(test), file: fileOf(test), line: test.location.line, column: test.location.column,
        tags: test.tags || [...describes(test), test.title].join(' ').match(/@[\S]+/g) || [],
        project: (projectOf(test) || {}).name || '',
        skipped: test.expectedStatus === 'skipped',
        code: code && crypto.createHash('sha256').update(code.lines.join('\n')).digest('hex').slice(0, 12)
      }
    })
    this.save()
  }
  onError(error) { this.out.errors.push(errorOf(error)); this.save() }
  onEnd() { this.save() }
}

class Running {
  constructor() {
    this.tries = new Map()
    this.steps = new Map()
    this.count = 0
    this.traces = []
    for (const folder of ['results', 'live']) quietly(() => fs.mkdirSync(path.join(dir, folder), { recursive: true }))
  }
  printsToStdio() { return false }
  onBegin(config, suite) {
    append('events.ndjson', {
      type: 'begin', at: Date.now(), version: config.version, servers: serversOf(config), projects: projectsOf(config),
      tests: suite.allTests().map((test) => ({ ...this.ref(test), line: test.location.line, title: test.title, describes: describes(test), file: fileOf(test) }))
    })
  }
  ref(test) { return { id: idOf(test), project: (projectOf(test) || {}).name || '' } }
  number(result) {
    if (!this.tries.has(result)) this.tries.set(result, ++this.count)
    return this.tries.get(result)
  }
  onTestBegin(test, result) {
    append('events.ndjson', { type: 'test-begin', n: this.number(result), ...this.ref(test), retry: result.retry, at: +result.startTime || Date.now() })
  }
  // Only the steps of the test itself: those of its fixtures and hooks have a parent.
  onStepBegin(test, result, step) {
    if (step.parent || !/^(test\.step|pw:api|expect)$/.test(step.category)) return
    const s = this.steps.size + 1
    this.steps.set(step, s)
    append(path.join('live', this.number(result) + '.ndjson'), { s, ...stepOf(step, +result.startTime), steps: undefined })
  }
  onStepEnd(test, result, step) {
    const s = this.steps.get(step)
    if (s) append(path.join('live', this.number(result) + '.ndjson'), { s, durationMs: step.duration, failed: step.error ? true : undefined })
    this.steps.delete(step)
  }
  onStdOut(chunk, test) { this.server(chunk, test) }
  onStdErr(chunk, test) { this.server(chunk, test) }
  server(chunk, test) {
    const text = test ? '' : plain(chunk)
    if (text.startsWith('[WebServer] ')) append('server.ndjson', { at: Date.now(), text: text.replace(/^\[WebServer\] /gm, '') })
  }
  onTestEnd(test, result) {
    const n = this.number(result)
    const start = +result.startTime
    const errors = result.errors.length ? result.errors : result.error ? [result.error] : []
    const raw = {
      n, ...this.ref(test), retry: result.retry, status: result.status, startedAt: start, durationMs: Math.round(result.duration),
      errors: errors.map(errorOf), steps: result.steps.slice(0, 2000).map((s) => stepOf(s, start)),
      code: excerpts(test, errors), printed: printed([...result.stdout, ...result.stderr]), files: filesOf(result, n)
    }
    quietly(() => fs.writeFileSync(path.join(dir, 'results', n + '.json'), JSON.stringify(raw)))
    quietly(() => fs.rmSync(path.join(dir, 'live', n + '.ndjson'), { force: true }))
    if (errors.length && raw.files.some((f) => f.name === 'trace')) this.traces.push(n)
    append('events.ndjson', {
      type: 'test-end', n, ...this.ref(test), retry: result.retry, status: result.status, outcome: test.outcome(), durationMs: raw.durationMs,
      again: result.status !== test.expectedStatus && !/^(skipped|interrupted)$/.test(result.status) && result.retry < test.retries,
      errors: raw.errors.slice(0, 5).map((e) => ({ ...e, message: e.message.slice(0, 8000) }))
    })
  }
  onError(error) { append('events.ndjson', { type: 'error', ...errorOf(error) }) }
  // An agent's batch has the first failures' traces read at once: reading a result must not ask to run something.
  async onEnd(result) {
    append('events.ndjson', { type: 'end', at: Date.now(), status: result.status })
    const reader = quietly(() => JSON.parse(process.env.RENSHI_TESTING_TRACES))
    if (!reader || result.status === 'interrupted') return
    await Promise.all(this.traces.slice(0, 5).map((n) => new Promise((done) => {
      const child = require('child_process').spawn(process.execPath, [...reader, dir, String(n)], { stdio: 'ignore', windowsHide: true, timeout: 30000 })
      child.on('error', done)
      child.on('close', done)
    })))
  }
}
module.exports = list ? Listing : Running

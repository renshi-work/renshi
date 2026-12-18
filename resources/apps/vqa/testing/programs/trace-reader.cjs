// Reads what the trace of a failed try says, with the project's own `playwright trace` (trace.ts says what and why). Run as
// `node trace-reader.cjs <cli> <version> <batch folder> <n>` from Testing's data folder, where Playwright unpacks the trace.
'use strict'
const { spawn } = require('child_process')
const fs = require('fs')
const path = require('path')

const [cli, version, dir, n] = process.argv.slice(2)
const out = path.join(dir, 'results', n)
const raw = JSON.parse(fs.readFileSync(out + '.json', 'utf8'))
const json = version.split('.').map(Number)[0] > 1 || version.split('.').map(Number)[1] >= 66
// Playwright unpacks a trace where it runs: never in the project.
const work = fs.mkdtempSync(path.join(path.dirname(__filename), 'trace-'))
const trace = (...args) => new Promise((done) => {
  const child = spawn(process.execPath, [cli, 'trace', ...args], { cwd: work, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, env: { ...process.env, FORCE_COLOR: '0' } })
  let text = ''
  child.stdout.on('data', (chunk) => (text += chunk))
  child.on('error', () => done(undefined))
  child.on('close', (code) => done(code === 0 ? text : undefined))
})
const read = (text) => { try { return JSON.parse(text) } catch { return [] } }
/** Only the path: no address is kept. */
const pathOf = (url) => { try { return new URL(url).pathname } catch { return url.split('?')[0] } }
const seconds = (text) => { const [, m, s] = /(\d+):([\d.]+)/.exec(text); return (Number(m) * 60 + Number(s)) * 1000 }

async function actions() {
  if (json) return read(await trace('actions', '--json')).map((a) => ({ id: String(a.ordinal), title: a.title, start: a.startTime }))
  const rows = []
  for (const line of ((await trace('actions')) || '').split('\n')) {
    const row = /^\s*(\d+)\.\s+(\d+:[\d.]+)\s+(.*?)(?:\s{2,}.*)?$/.exec(line)
    if (row) rows.push({ id: row[1], title: row[3].trim(), start: seconds(row[2]) })
  }
  return rows
}
async function consoleErrors() {
  if (json) return read(await trace('console', '--json')).filter((m) => m.type === 'error').map((m) => ({ text: m.text, at: m.location || undefined }))
  const out = []
  for (const line of ((await trace('console', '--errors-only', '--browser')) || '').split('\n')) {
    const row = /^\s*\d+:[\d.]+\s+\[browser\]\s+error\s+(.*?)(?:\s{2}(\S+:\d+))?$/.exec(line)
    if (row) out.push({ text: row[1], at: row[2] })
  }
  return out
}
async function requests() {
  if (json) return read(await trace('requests', '--json')).filter((r) => r.failure || r.status >= 400 || r.status <= 0)
    .map((r) => ({ method: r.method, path: pathOf(r.url), status: r.status > 0 ? r.status : undefined, failure: r.failure || undefined }))
  const rows = []
  for (const line of ((await trace('requests')) || '').split('\n')) {
    const row = /^\s*(\d+)\.\s+([A-Z]+)\s+(\S+)/.exec(line)
    if (row && !/^[123]\d\d$/.test(row[3])) rows.push({ id: row[1], method: row[2], status: Number(row[3]) > 0 ? Number(row[3]) : undefined })
  }
  return Promise.all(rows.slice(0, 20).map(async ({ id, method, status }) => {
    const url = /^\s*[A-Z]+ (\S+:\/\/\S+)/m.exec((await trace('request', id)) || '')
    return { method, path: url ? pathOf(url[1]) : '', status }
  }))
}

// A trace's picture of an action is the page before it, so the end of a step is the picture of what came next. Actions on
// no page (hooks, fixtures, a step the code names) have none: the next ones are tried.
const PAGELESS = /^(?:Before Hooks|After Hooks|Worker Cleanup|(?:before|after)(?:Each|All) hook|Fixture |Attach |Launch browser|Create |Close |Expect "(?:not |soft |poll )*(?:toBe|toEqual|toContain|toMatch\w*|toStrictEqual|toBeTruthy|toBeFalsy)"$)/
async function pictures(list) {
  const hooks = list.find((a) => a.title === 'Before Hooks')
  const first = raw.steps.find((s) => s.title === 'Before Hooks')
  const shift = hooks && first ? hooks.start - first.startMs : 0
  const pages = list.filter((a) => !PAGELESS.test(a.title)).map((a) => ({ ...a, start: a.start - shift }))
  const kept = {}
  const take = async (i, candidates, name) => {
    for (const action of candidates) {
      const file = path.join(out, name)
      if ((await trace('screenshot', action.id, '-o', file)) !== undefined && fs.existsSync(file)) { kept[i] = file; return }
    }
  }
  const steps = raw.steps.map((s, i) => ({ ...s, i })).filter((s) => /^(test\.step|pw:api|expect)$/.test(s.category)).slice(0, 40)
  const work = steps.map((s, at) => async () => {
    const end = s.durationMs < 0 ? raw.durationMs : s.startMs + s.durationMs
    const during = pages.filter((a) => a.start >= s.startMs - 2 && a.start < end).reverse()
    // The last step ends on its own last action: after it, the page closes.
    const after = s.failed || s.durationMs < 0 || at === steps.length - 1 ? [] : pages.filter((a) => a.start >= end - 2)
    await take(s.i, [...after, ...during].slice(0, 4), 'step-' + s.i + '.jpg')
  })
  await Promise.all([0, 1, 2, 3].map(async () => { while (work.length) await work.shift()() }))
  return kept
}

async function main() {
  const file = (raw.files.find((f) => f.name === 'trace') || {}).path
  fs.mkdirSync(out, { recursive: true })
  const facts = { console: [], requests: [], pictures: {} }
  if (file && (await trace('open', file)) !== undefined) {
    const list = await actions()
    ;[facts.console, facts.requests, facts.pictures] = await Promise.all([consoleErrors(), requests(), pictures(list)])
  }
  fs.writeFileSync(path.join(out, 'trace.json'), JSON.stringify(facts))
}
main().catch((error) => { console.error(error); process.exitCode = 1 }).finally(() => fs.rmSync(work, { recursive: true, force: true, maxRetries: 3 }))

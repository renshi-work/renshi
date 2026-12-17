import type { FakeSession } from './session'

/**
 * A stand-in for Playwright in a project's node_modules: a real program, which reads the real arguments, loads our reporter
 * and tells it what `tests.json` says happens. `real.test.ts` is the same with the real one.
 */
const CLI = String.raw`
const fs = require('fs'), path = require('path')
const args = process.argv.slice(2)
const option = (name) => (args.find((a) => a.startsWith('--' + name + '=')) || '').slice(name.length + 3)
const plan = JSON.parse(fs.readFileSync('tests.json', 'utf8'))
if (plan.stop) { console.error(plan.stop); process.exit(1) }
const filters = args.slice(1).filter((a) => !a.startsWith('--')).map((a) => { const [, file, line] = /^(.*?)(?::(\d+))?$/.exec(a); return { file: new RegExp(file), line: Number(line) || 0 } })
const root = process.cwd()
const wanted = (t) => !filters.length || t.always || filters.some((f) => f.file.test(path.join(root, t.file)) && (!f.line || f.line === t.line))
const Reporter = require(option('reporter').split(',').pop())
const reporter = new Reporter()
const baseURL = process.env.BASE_URL || plan.baseURL
const projects = {}
const project = (name) => (projects[name] ||= { name, testDir: path.join(root, 'tests'), use: { baseURL } })
const cases = plan.tests.filter(wanted).flatMap((t) => (t.projects || ['']).map((name) => {
  let parent = { type: 'file', project: () => project(name) }
  for (const title of t.describes || []) parent = { type: 'describe', title, parent, project: () => project(name) }
  const says = (t.only && !t.only.includes(name)) ? 'passed' : t.result || 'passed'
  return { says, t, title: t.title, tags: t.tags || [], parent, retries: says === 'flaky' ? 1 : 0, expectedStatus: says === 'skipped' ? 'skipped' : 'passed', location: { file: path.join(root, t.file), line: t.line, column: 1 }, outcome() { return this.now } }
}))
const broken = (plan.broken || []).filter((b) => wanted({ file: b, line: 0 }))
const config = { version: '1.50.0', webServer: plan.servers ? {} : null, projects: Object.values(projects).length ? Object.values(projects) : [project('')] }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
let interrupted = false
let wake = () => {}
process.on('SIGINT', () => { interrupted = true; wake() })
;(async () => {
  for (const b of broken) reporter.onError({ message: 'SyntaxError: ' + path.join(root, b) + ': Unexpected token (3:2)', stack: '' })
  if (broken.length) cases.length = 0
  reporter.onBegin(config, { allTests: () => cases })
  let failed = broken.length > 0
  if (!args.includes('--list')) {
    let halted = false
    for (const c of cases) {
      if (interrupted || halted) break
      for (let retry = 0; retry <= c.retries; retry++) {
        const result = { retry, startTime: new Date(), duration: 0, errors: [], steps: [], stdout: [], stderr: [], attachments: [] }
        reporter.onTestBegin(c, result)
        await Promise.race([sleep(c.t.ms || 1), new Promise((done) => (wake = done))])
        result.duration = Date.now() - result.startTime
        const bad = c.says === 'failed' || (c.says === 'flaky' && retry === 0)
        result.status = interrupted ? 'interrupted' : bad ? 'failed' : c.says === 'skipped' ? 'skipped' : 'passed'
        c.now = result.status === 'interrupted' || result.status === 'skipped' ? 'skipped' : bad ? 'unexpected' : c.says === 'flaky' ? 'flaky' : 'expected'
        if (bad) result.errors.push({ message: c.t.message || 'Error: expect(locator).toBeVisible() failed\n\nLocator: getByRole(\'heading\', { name: \'Thank you\' })\nError: element(s) not found', location: c.location })
        reporter.onTestEnd(c, result)
        if (bad && retry === c.retries) { failed = true; if (c.t.always) halted = true }
      }
    }
  }
  await reporter.onEnd({ status: interrupted ? 'interrupted' : failed ? 'failed' : 'passed' })
  process.exit(failed || interrupted ? 1 : 0)
})()
`

export interface PlannedTest {
  file: string
  line: number
  title: string
  describes?: string[]
  tags?: string[]
  projects?: string[]
  result?: 'passed' | 'failed' | 'flaky' | 'skipped'
  /** It fails in these projects, and passes in the others. */
  only?: string[]
  message?: string
  ms?: number
  /** Others need it: it runs whatever is picked, and nothing runs after it fails. */
  always?: boolean
}

export interface Plan {
  tests: PlannedTest[]
  servers?: boolean
  baseURL?: string
  broken?: string[]
  /** It ends at once with this. */
  stop?: string
}

/** What the next runs do. Written out of git's sight: it is no change of the project. */
export function plan(session: FakeSession, what: Plan) {
  session.write({ 'tests.json': JSON.stringify(what) })
}

export const FAKE_PLAYWRIGHT = {
  '.gitignore': 'node_modules\ntests.json\n',
  'playwright.config.ts': 'export default {}\n',
  'node_modules/@playwright/test/package.json': '{ "version": "1.50.0" }',
  'node_modules/@playwright/test/cli.js': CLI
}

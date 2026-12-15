// A scripted `codex app-server` for codex-workspaces/workspaces.test.ts: the calls of Codex 0.175 Renshi makes, over
// stdio. FAKE_CODEX (JSON) holds its `workspaces` and what a switch to one does: `refuse` (Codex's words), `sso` (a
// sign-in in the browser, finished as `sso` says: 'done', 'denied', or 'never'), `slow` (ms). It keeps the workspace in
// $CODEX_HOME/auth.json as Codex does, and appends each request's method to $CODEX_HOME/log.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const { workspaces, refuse = {}, sso = {}, slow = 0 } = JSON.parse(process.env.FAKE_CODEX)
const file = join(process.env.CODEX_HOME, 'auth.json')
const auth = () => JSON.parse(readFileSync(file, 'utf8'))
const use = (account_id) => writeFileSync(file, JSON.stringify({ ...auth(), tokens: { ...auth().tokens, account_id } }))
const say = (message) => process.stdout.write(`${JSON.stringify(message)}\n`)
const sessions = (list) => ({ activeSessionId: 'me', sessions: [{ sessionId: 'me', selectedWorkspaceAccountId: auth().tokens.account_id, workspaces: list }] })

let ready = false
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line)
  appendFileSync(join(process.env.CODEX_HOME, 'log'), `${method}\n`)
  const answer = (result) => say({ id, result })
  const fail = (message) => say({ id, error: { code: -32600, message } })
  if (method === 'initialize') {
    ready = params.capabilities?.experimentalApi === true
    return answer({ userAgent: 'fake' })
  }
  if (id === undefined) return
  if (!ready) return fail(`${method} requires experimentalApi capability`)
  if (method === 'accountSession/list') return answer(sessions(params.refreshWorkspaceMetadata ? workspaces : []))
  if (method !== 'accountSession/switch') return fail(`unknown method ${method}`)
  const to = params.accountId
  if (refuse[to]) return fail(refuse[to])
  if (sso[to] && params.allowBrowserLogin) {
    answer({ loginId: 'login-1', authUrl: 'https://auth.example/sign-in' })
    if (sso[to] === 'never') return
    if (sso[to] === 'done') use(to)
    return say({ method: 'account/login/completed', params: { loginId: 'login-1', success: sso[to] === 'done', error: sso[to] === 'done' ? null : 'Access denied' } })
  }
  setTimeout(() => {
    use(to)
    answer(sessions([]))
  }, slow)
})

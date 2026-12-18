// pnpm try scripts/try-examples/browser-extensions-asks.cjs: the agent's asks (5f, 5g) and the sign-in hand-off
// (5c–5e) through the fake Claude Code's try-tools, its executables proven to be the fake agents before any message.
// Needs the network (uBlock Origin Lite and Dark Reader from the Chrome Web Store).
const fs = require('fs'), path = require('path')
const startSite = require('../fixtures/browser-extensions/login-site.cjs')
const DARK_READER = 'https://chromewebstore.google.com/detail/dark-reader/eimadpbcbfnmbkopoojfekhnkhdbieeh'
const UBLOCK_LITE = 'https://chromewebstore.google.com/detail/ublock-origin-lite/ddkjiahejlhfcafbddmgiahcphecmpfh'

module.exports = async ({ app, page, shot, step, project, out }) => {
  const data = path.dirname(project)
  const settings = JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8'))
  const exes = Object.values(settings.executables ?? {})
  const real = fs.realpathSync(data)
  if (!exes.length || exes.some((p) => !String(p).startsWith(data) && !fs.realpathSync(String(p)).startsWith(real))) throw new Error('executables are not the fake agents: stop')
  console.log('[check] fake agents: ' + JSON.stringify(settings.executables))
  const sleep = (ms) => page.waitForTimeout(ms)
  const site = await startSite()
  const results = {}
  const record = (k, v) => {
    results[k] = v
    console.log(`[result] ${k}: ${JSON.stringify(v)}`)
    fs.writeFileSync(path.join(out, 'agent-results.json'), JSON.stringify(results, null, 2))
  }
  const composer = page.getByRole('textbox', { name: 'Message' })
  const send = async (calls) => {
    // Only the fake agents get it: checked above.
    await composer.click()
    await composer.fill('try-tools: ' + JSON.stringify(calls))
    await composer.press('Enter')
  }

  const session = await step('a blank session, browser on a new identity Work, Dark Reader on it', async () => {
    const meta = await page.evaluate((p) => window.api.sessions.quickStart({ project: p }), project)
    await page.locator(`[data-session="${meta.id}"]`).first().click()
    await page.evaluate((id) => window.api.sessions.activate(id), meta.id)
    const launcher = page.getByRole('toolbar', { name: 'Open in the workspace' })
    await launcher.waitFor()
    await launcher.getByRole('button', { name: 'New browser', exact: true }).click({ timeout: 10_000 })
    await page.getByRole('menuitem', { name: 'New identity…' }).click()
    const field = page.getByRole('combobox', { name: 'Identity name' }).or(page.getByRole('textbox', { name: 'Identity name' }))
    await field.first().waitFor()
    await sleep(500)
    await field.first().click()
    await page.keyboard.type('Work')
    await page.keyboard.press('Enter')
    await page.locator('[aria-label="Address"]').first().waitFor()
    const m = (await page.evaluate(() => window.api.sessions.list())).find((x) => x.id === meta.id)
    const identity = m.browsers[0].identity
    await page.evaluate(async ([identity, link]) => {
      const prepared = await window.api.browserExtensions.prepare(identity, { kind: 'store', link })
      await window.api.browserExtensions.install(prepared.token)
    }, [identity, DARK_READER])
    return { ...meta, identity }
  })

  await step('5f: the agent asks to add uBlock Origin Lite; the user adds it for themself', async () => {
    await send([{ server: 'qa', tool: 'request_browser_extension', args: { identity: 'Work', extension: UBLOCK_LITE, why: 'The page is full of ads that cover the form.' } }])
    const card = page.getByRole('button', { name: 'Add for me only' })
    await card.waitFor({ timeout: 60_000 })
    await sleep(600)
    await shot('ask-card-5f')
    await card.click()
    await sleep(4000)
    await shot('ask-card-5f-answered')
    const list = await page.evaluate((id) => window.api.browserExtensions.list(id), session.identity)
    record('after 5f', list.map((e) => ({ name: e.name, agents: !!e.agents, status: e.status })))
  })

  await step('5g: the agent asks to use Dark Reader; the user lets it', async () => {
    await send([{ server: 'qa', tool: 'request_browser_extension', args: { identity: 'Work', extension: DARK_READER, why: 'To check the dark theme of the page.' } }])
    const yes = page.getByRole('button', { name: 'Let agents use it' })
    await yes.waitFor({ timeout: 30_000 })
    await sleep(600)
    await shot('ask-card-5g')
    await yes.click()
    await sleep(2500)
    await shot('ask-card-5g-answered')
    const list = await page.evaluate((id) => window.api.browserExtensions.list(id), session.identity)
    record('after 5g', list.map((e) => ({ name: e.name, agents: !!e.agents })))
  })

  await step('5f declined: Don’t add adds nothing', async () => {
    const before = (await page.evaluate((id) => window.api.browserExtensions.list(id), session.identity)).length
    await send([{ server: 'qa', tool: 'request_browser_extension', args: { identity: 'Work', extension: 'https://chromewebstore.google.com/detail/react-developer-tools/fmkadmapgofadopljbjfkapdkoienihi', why: 'To read the component tree.' } }])
    const no = page.getByRole('button', { name: /Don’t add/ })
    await no.waitFor({ timeout: 60_000 })
    await no.click()
    await sleep(2500)
    const after = (await page.evaluate((id) => window.api.browserExtensions.list(id), session.identity)).length
    record('declined adds nothing', before === after)
  })

  await step('5c–5e: the sign-in hand-off', async () => {
    await send([
      { server: 'qa', tool: 'open_browser', args: { kind: 'Work', url: site.url + '/login', name: 'Login' } },
      { server: 'qa', tool: 'ask_user_to_sign_in', args: { site: '127.0.0.1', why: 'The dashboard needs a signed-in user.' } }
    ])
    const card = page.getByRole('group', { name: 'Sign-in hand-off' }).or(page.locator('[aria-label="Sign-in hand-off"]'))
    await card.first().waitFor({ timeout: 30_000 })
    await sleep(800)
    await shot('hand-off-5c')
    record('hand-off card', await card.first().innerText())
    await card.first().getByRole('button', { name: 'Take back' }).click()
    await sleep(1200)
    await shot('hand-off-5d-taken')
    record('hand-off card taken', await card.first().innerText())
    await card.first().getByRole('button', { name: 'Give back and go on' }).click()
    await sleep(3000)
    await shot('hand-off-5e-given-back')
    record('signed-in message sent', await page.getByText(/Signed in to .* Go on\./).count())
  })
  site.close()
}

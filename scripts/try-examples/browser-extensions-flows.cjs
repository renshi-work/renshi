// pnpm try scripts/try-examples/browser-extensions-flows.cjs --timeout 600: browser extensions end to end in the built
// app (docs/architecture/browser-extensions-plan.md, wave 2), fake agents proven first. Needs the network: Dark Reader
// and uBlock Origin Lite come from the real Chrome Web Store (a pasted link, the store page's own button). Covers the
// consent, pinning, the popup (native screenshot), Fake Vault from its folder, the switches and their asks, Options,
// the narrow toolbar, Remove, the project page, a Private browser, the store page's Add and Remove (asked: the
// native question answered by a stand-in), its chrome.management refusing a "../" id, a relaunch.
const fs = require('fs'), path = require('path')
const startSite = require('../fixtures/browser-extensions/login-site.cjs')
const { closeApp, fakeAgents, launchApp } = require('../app-launch.cjs')
const FAKE_VAULT = path.join(__dirname, '../fixtures/browser-extensions/fakevault')
const DARK_READER = 'https://chromewebstore.google.com/detail/dark-reader/eimadpbcbfnmbkopoojfekhnkhdbieeh'
const UBLOCK_LITE = 'https://chromewebstore.google.com/detail/ublock-origin-lite/ddkjiahejlhfcafbddmgiahcphecmpfh'
const ONLY = (process.env.E2E_ONLY || '').split(',').filter(Boolean)

module.exports = async ({ app, page, shot, step, openSettings, dump, project, out }) => {
  const data = path.dirname(project)
  const proveFake = (data) => {
    const settings = JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8'))
    const exes = Object.values(settings.executables ?? {})
    if (!exes.length || exes.some((p) => !String(p).startsWith(data) && !fs.realpathSync(String(p)).startsWith(fs.realpathSync(data))))
      throw new Error('executables are not the fake agents: stop')
    console.log('[check] fake agents: ' + JSON.stringify(settings.executables))
  }
  proveFake(data)
  const sleep = (ms) => page.waitForTimeout(ms)
  const site = await startSite()
  const results = {}
  const record = (k, v) => {
    results[k] = v
    console.log(`[result] ${k}: ${JSON.stringify(v)}`)
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2))
  }
  // Native windows (the popup) and the page views drawn into one picture: capturePage of each.
  const nativeShot = async (name, match) => {
    const b64 = await app.evaluate(async ({ webContents }, match) => {
      const wc = webContents.getAllWebContents().find((w) => new RegExp(match).test(w.getURL()))
      return wc ? (await wc.capturePage()).toPNG().toString('base64') : null
    }, match)
    if (!b64) return console.log('[check] no native view for ' + match)
    const file = path.join(out, `native-${name}.png`)
    fs.writeFileSync(file, Buffer.from(b64, 'base64'))
    console.log('[check] native: ' + file)
  }
  const toSession = async (id) => {
    const back = page.locator('button[title="Back (Esc)"]')
    if (await back.isVisible().catch(() => false)) {
      await back.click()
      await sleep(500)
    }
    await page.locator(`[data-session="${id}"]`).first().click()
    await page.getByRole('textbox', { name: 'Message' }).waitFor()
    await sleep(800)
  }
  /** Every visible button of the toolbar (the row holding the address) ends inside the workspace's box `ws`. */
  const toolbarInside = async (ws) => {
    const boxes = await toolbar().locator('button:visible').evaluateAll((els) => els.map((e) => [e.getAttribute('aria-label'), e.getBoundingClientRect().right]))
    const out = boxes.filter(([, right]) => right > ws.x + ws.width + 0.5)
    return out.length ? out : true
  }
  const toolbar = () => page.locator('[aria-label="Address"]').first().locator('xpath=ancestor::*[.//button[@aria-label="Extensions" or contains(@aria-label, ": more")]][1]')

  // ---- a session, identity Work given to the project ----------------------------------------------------------
  const session = await step('a blank session, browser on a new identity Work', async () => {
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
    await sleep(1000)
    await shot('identity-browser-no-extensions')
    return meta
  })
  const meta = (await page.evaluate(() => window.api.sessions.list())).find((m) => m.id === session.id)
  const A = meta.browsers[0]
  const identity = A.identity
  console.log(`[check] session ${session.id} browser ${A.id} identity ${identity}`)

  await step('⋯ says Extensions… while the identity has none (1e)', async () => {
    await page.getByRole('button', { name: /: more$/ }).first().click()
    await page.getByRole('menuitem', { name: 'Extensions…' }).waitFor()
    await shot('more-menu-extensions-manage')
    await page.keyboard.press('Escape')
  })

  // ---- Settings → Browser → Work: Dark Reader from a pasted link -----------------------------------------------
  const settingsPage = async (name) => {
    if (await page.locator('button[title="Back (Esc)"]').isVisible().catch(() => false)) {
      await page.locator('[data-slot="sidebar-menu-button"]').filter({ hasText: new RegExp('^\\s*' + name + '\\s*$') }).first().click()
      await sleep(400)
    } else await openSettings(name)
  }
  const openIdentityPage = async () => {
    await settingsPage('Browser')
    await page.getByText('Work', { exact: true }).first().click()
    await page.getByRole('button', { name: 'Add extension' }).waitFor()
    await sleep(300)
  }
  await step('Settings → Browser → Work: empty Extensions (4b)', async () => {
    await openIdentityPage()
    await page.getByRole('button', { name: 'Add extension' }).scrollIntoViewIfNeeded()
    await shot('settings-extensions-empty')
    await page.getByRole('button', { name: 'Add extension' }).click()
    await page.getByRole('menuitem', { name: 'Paste a store link…' }).waitFor()
    await shot('settings-add-menu')
  })
  await step('Dark Reader from a pasted store link: the consent (2b)', async () => {
    await page.getByRole('menuitem', { name: 'Paste a store link…' }).click()
    const input = page.getByPlaceholder('chromewebstore.google.com/detail/…')
    await input.waitFor()
    await input.fill(DARK_READER)
    await shot('settings-paste-link')
    await input.press('Enter')
    const dialog = page.getByRole('alertdialog')
    await dialog.waitFor({ timeout: 60_000 })
    await sleep(400)
    await shot('consent-dark-reader')
    record('consent dark reader text', (await dialog.innerText()).slice(0, 600))
    await dialog.getByRole('button', { name: /^Add/ }).click()
    await page.getByRole('switch', { name: 'Dark Reader is on' }).waitFor({ timeout: 60_000 })
    await sleep(800)
    await shot('settings-dark-reader-added')
    record('dark reader on', await page.getByRole('switch', { name: 'Dark Reader is on' }).getAttribute('aria-checked'))
  })
  const list = await page.evaluate((id) => window.api.browserExtensions.list(id), identity)
  record('list after dark reader', list.map((e) => ({ name: e.name, status: e.status, pinned: e.pinned, version: e.version })))

  await step('back in the session: Dark Reader pinned and working (1a)', async () => {
    await toSession(session.id)
    await page.evaluate(([id, url]) => window.api.browsers.navigate(id, url), [A.id, site.url + '/login'])
    await sleep(3500)
    const pinned = page.getByRole('button', { name: /Dark Reader/ })
    await pinned.first().waitFor({ timeout: 15_000 })
    record('dark reader pinned icon', await pinned.count())
    const works = await app.evaluate(async ({ webContents }) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL().includes('/login'))
      return wc.executeJavaScript(`({ meta: !!document.querySelector('meta[name="darkreader"]'), styles: document.querySelectorAll('style.darkreader').length, bg: getComputedStyle(document.body).backgroundColor })`)
    })
    record('dark reader works in the page', works)
    await shot('dark-reader-pinned-and-dark')
    await nativeShot('dark-reader-page', '/login')
  })

  await step('Dark Reader popup opens under its icon (native window)', async () => {
    await page.getByRole('button', { name: /Dark Reader/ }).first().click()
    await sleep(2500)
    const popup = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .filter((w) => w.getParentWindow())
        .map((w) => ({ bounds: w.getBounds(), visible: w.isVisible(), url: w.webContents?.getURL?.() }))
    )
    record('popup windows', popup)
    await nativeShot('dark-reader-popup', '^chrome-extension://eimadpbcbfnmbkopoojfekhnkhdbieeh/.*popup')
    await shot('dark-reader-popup-open')
    await page.getByRole('button', { name: /Dark Reader/ }).first().click()
    await sleep(500)
  })

  // ---- Fake Vault unpacked -----------------------------------------------------------------------------------
  await step('Fake Vault from Load unpacked (the folder picker stubbed)', async () => {
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    }, FAKE_VAULT)
    await openIdentityPage()
    await page.getByRole('button', { name: 'Add extension' }).click()
    await page.getByRole('menuitem', { name: 'Load unpacked folder…' }).click()
    const dialog = page.getByRole('alertdialog')
    await dialog.waitFor({ timeout: 20_000 })
    await sleep(400)
    await shot('consent-fake-vault-unpacked')
    record('consent fake vault text', (await dialog.innerText()).slice(0, 600))
    await dialog.getByRole('button', { name: /^Add/ }).click()
    await page.getByRole('switch', { name: 'Fake Vault is on' }).waitFor({ timeout: 20_000 })
    await sleep(600)
    await page.getByRole('switch', { name: 'Fake Vault is on' }).scrollIntoViewIfNeeded()
    await shot('settings-two-extensions')
  })

  await step('Settings rows: agents switch asks (4f), off, ⋯ menu (4i)', async () => {
    await page.getByRole('switch', { name: 'Agents can use Fake Vault' }).click()
    const ask = page.getByRole('alertdialog')
    await ask.waitFor()
    await sleep(300)
    await shot('agent-access-ask')
    await ask.getByRole('button', { name: 'Let agents use it' }).click()
    await sleep(500)
    record('fake vault agents', await page.getByRole('switch', { name: 'Agents can use Fake Vault' }).getAttribute('aria-checked'))
    await page.getByRole('switch', { name: 'Agents can use Fake Vault' }).click()
    await sleep(400)
    record('fake vault agents off (no ask)', await page.getByRole('switch', { name: 'Agents can use Fake Vault' }).getAttribute('aria-checked'))
    await page.getByRole('switch', { name: 'Fake Vault is on' }).click()
    await sleep(800)
    record('fake vault on after off', await page.getByRole('switch', { name: 'Fake Vault is on' }).getAttribute('aria-checked'))
    await shot('settings-fake-vault-off')
    await page.getByRole('button', { name: 'Fake Vault: more' }).click()
    await sleep(300)
    await shot('settings-row-menu')
    await page.keyboard.press('Escape')
  })

  await step('the puzzle menu: Fake Vault off, grey with its icon (1c)', async () => {
    await toSession(session.id)
    await page.getByRole('button', { name: 'Extensions', exact: true }).first().click()
    await sleep(500)
    await shot('puzzle-menu-off')
    const state = await page.evaluate((id) => window.api.browsers.state?.(id), A.id).catch(() => null)
    const items = await page.locator('[role="menu"] [role="menuitem"]').allInnerTexts()
    record('puzzle rows', items)
    await page.keyboard.press('Escape')
  })

  await step('options from Settings open a tab on the identity', async () => {
    await openIdentityPage()
    await page.getByRole('switch', { name: 'Fake Vault is on' }).click()
    await sleep(800)
    await page.getByRole('button', { name: 'Dark Reader: more' }).click()
    const options = page.getByRole('menuitem', { name: /Options/ })
    if (await options.count()) {
      await options.first().click()
      await sleep(2500)
      const urls = await app.evaluate(({ webContents }) => webContents.getAllWebContents().map((w) => w.getURL()))
      record('options tab opened', urls.filter((u) => u.startsWith('chrome-extension://')))
      await shot('options-from-settings')
    } else {
      record('options tab opened', 'Dark Reader has no Options item')
      await page.keyboard.press('Escape')
    }
  })

  await step('narrow pane: pinned icons fold into the puzzle, Add as a view stays (560 px)', async () => {
    await toSession(session.id)
    // The login page, not the Options tab: a web page on an identity, so the address bar offers Add as a view.
    await page.getByRole('tab', { name: /Test login/ }).first().click()
    await sleep(500)
    const handle = page.locator('[data-slot="resizable-handle"]').first()
    const box = await handle.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    const right = await page.evaluate(() => document.querySelector('[data-workspace]').getBoundingClientRect().right)
    await page.mouse.move(right - 560, box.y + box.height / 2, { steps: 12 })
    await page.mouse.up()
    await sleep(800)
    const ws = await page.locator('[data-workspace]').first().boundingBox()
    record('560: workspace width', ws.width)
    record('560: puzzle in toolbar', await page.getByRole('button', { name: 'Extensions', exact: true }).count())
    record('560: Add as a view', await page.getByRole('button', { name: /^(Add as a view|A view of )/ }).count())
    record('560: toolbar inside the pane', await toolbarInside(ws))
    await shot('compact-toolbar-560')
  })

  await step('narrow pane: the puzzle folds into ⋯ (420 px)', async () => {
    await toSession(session.id)
    // Drag the handle between chat and workspace to the right until the workspace is at its least width.
    const handle = page.locator('[data-slot="resizable-handle"]').first()
    const box = await handle.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    const right = await page.evaluate(() => document.querySelector('[data-workspace]').getBoundingClientRect().right)
    await page.mouse.move(right - 425, box.y + box.height / 2, { steps: 12 })
    await page.mouse.up()
    await sleep(800)
    const width = await page.locator('[data-workspace]').first().evaluate((e) => e.getBoundingClientRect().width)
    record('workspace width', width)
    const more = page.getByRole('button', { name: /: more$/ }).first()
    const mb = await more.boundingBox()
    const ws = await page.locator('[data-workspace]').first().boundingBox()
    record('⋯ inside the pane', !!mb && mb.x + mb.width <= ws.x + ws.width + 0.5)
    record('puzzle in toolbar when narrow', await page.getByRole('button', { name: 'Extensions', exact: true }).count())
    // The address bar's Add as a view (site views) stays beside the folded puzzle: nothing of the toolbar leaves the pane.
    record('Add as a view when narrow', await page.getByRole('button', { name: /^(Add as a view|A view of )/ }).count())
    record('toolbar inside the pane', await toolbarInside(ws))
    await shot('narrow-toolbar')
    await more.click()
    await page.getByRole('menuitem', { name: 'Extensions' }).hover()
    await sleep(500)
    await shot('narrow-more-extensions-submenu')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    // Back to wide.
    const box2 = await handle.boundingBox()
    await page.mouse.move(box2.x + box2.width / 2, box2.y + 200)
    await page.mouse.down()
    await page.mouse.move(700, box2.y + 200, { steps: 12 })
    await page.mouse.up()
    await sleep(600)
  })

  await step('remove Fake Vault (4j)', async () => {
    await openIdentityPage()
    await page.getByRole('button', { name: 'Fake Vault: more' }).click()
    await page.getByRole('menuitem', { name: /^Remove/ }).click()
    const dialog = page.getByRole('alertdialog')
    await dialog.waitFor()
    await sleep(300)
    await shot('remove-dialog')
    await dialog.getByRole('button', { name: /^Remove/ }).click()
    await sleep(1200)
    record('fake vault gone', (await page.getByRole('switch', { name: 'Fake Vault is on' }).count()) === 0)
    await shot('settings-after-remove')
  })

  await step('project page, Browser tab (6c)', async () => {
    await settingsPage('project')
    await sleep(500)
    await page.getByRole('tab', { name: 'Browser' }).click()
    await sleep(800)
    await shot('project-browser-tab')
    record('project page text', (await page.getByRole('tabpanel').first().innerText().catch(() => '')).slice(0, 800))
  })

  await step('a Private browser: none, said in ⋯ (6a)', async () => {
    await toSession(session.id)
    const id = await page.evaluate((s) => window.api.browsers.open(s, { kind: 'private' }), session.id)
    await page.evaluate((b) => window.api.browsers.show(b), id)
    await page.getByRole('tab', { name: /^Private/ }).first().click()
    await sleep(1000)
    await page.getByRole('button', { name: /: more$/ }).first().click()
    await sleep(400)
    await shot('private-more-menu')
    await page.keyboard.press('Escape')
  })

  await step('a store extension’s page in a Private browser: the row, no store library there (6b)', async () => {
    const list = (await page.evaluate(() => window.api.sessions.list())).find((m) => m.id === session.id).browsers
    const priv = list.find((b) => b.kind === 'private')
    await page.evaluate(([id, url]) => window.api.browsers.navigate(id, url), [priv.id, UBLOCK_LITE])
    await sleep(5000)
    await rejectCookies(app, UBLOCK_LITE)
    await sleep(5000)
    await shot('private-store-page')
    record('private store page has chrome.webstorePrivate', await app.evaluate(({ webContents }) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL().startsWith('https://chromewebstore.google.com/') && !w.session.isPersistent())
      return wc ? wc.executeJavaScript('typeof chrome !== "undefined" && !!chrome.webstorePrivate', true) : 'no tab'
    }))
    await page.getByRole('tab', { name: /^Private/ }).first().click()
    await sleep(800)
    await shot('private-store-row')
    await nativeShot('private-store-page', 'chromewebstore.google.com')
    record('private store row', await page.getByText(/Private browser/).count())
  })

  await step('the store page’s Add to Chrome in the Work browser (2a → 2b → 2c → 2d)', async () => {
    await page.getByRole('tab', { name: /^Work/ }).first().click()
    await sleep(800)
    await page.evaluate(([id, url]) => window.api.browsers.navigate(id, url), [A.id, UBLOCK_LITE])
    await sleep(7000)
    await shot('work-store-page')
    await clickAddToChrome(app, UBLOCK_LITE, 'persist:renshi-identity-' + identity)
    const dialog = page.getByRole('alertdialog')
    await dialog.waitFor({ timeout: 20_000 })
    await sleep(400)
    await shot('store-consent-in-workspace')
    await dialog.getByRole('button', { name: /^Add/ }).click()
    await sleep(700)
    await shot('store-adding-row')
    await page.getByText(/uBlock Origin Lite/).first().waitFor({ timeout: 60_000 })
    await sleep(4000)
    await shot('store-added-row')
    const listed = await page.evaluate((id) => window.api.browserExtensions.list(id), identity)
    record('list after store page', listed.map((e) => ({ name: e.name, status: e.status, pinned: !!e.pinned })))
    const partition = 'persist:renshi-identity-' + identity
    const workStore = (code) =>
      app.evaluate(({ webContents, session }, [partition, code]) => {
        const wc = webContents.getAllWebContents().find((w) => w.getURL().includes('chromewebstore.google.com') && w.session === session.fromPartition(partition))
        return wc?.executeJavaScript(code, true)
      }, [partition, code])
    await workStore('location.reload()')
    await sleep(6000)
    record('store page buttons after add', await workStore(`[...document.querySelectorAll('button')].map((b) => b.innerText.trim()).filter((t) => /Renshi|Chrome/.test(t)).slice(0, 4)`))
    const b64 = await app.evaluate(async ({ webContents, session }, partition) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL().includes('chromewebstore.google.com') && w.session === session.fromPartition(partition))
      return (await wc.capturePage()).toPNG().toString('base64')
    }, partition)
    fs.writeFileSync(path.join(out, 'native-work-store-page-after-add.png'), Buffer.from(b64, 'base64'))
  })

  await step('the store page’s chrome.management: a "../" id refused, nothing asked or deleted', async () => {
    const partition = 'persist:renshi-identity-' + identity
    await app.evaluate(({ dialog }) => {
      globalThis.__asked = []
      dialog.showMessageBox = async (...args) => {
        globalThis.__asked.push(args.at(-1).message)
        return { response: 0, checkboxChecked: false }
      }
    })
    const said = await app.evaluate(({ webContents, session }, partition) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL().includes('chromewebstore.google.com') && w.session === session.fromPartition(partition))
      return wc?.executeJavaScript(`Promise.all(['../..', '..', '../../..'].map((id) => new Promise((done) => chrome.management.uninstall(id, { showConfirmDialog: false }, () => done(id)))))`, true)
    }, partition)
    record('store page uninstall ../', { said, asked: await app.evaluate(() => globalThis.__asked), dataFolder: fs.existsSync(path.join(data, 'settings.json')) })
    if (!fs.existsSync(path.join(data, 'settings.json'))) throw new Error('the data folder went')
  })

  await step('the store page’s Remove asks, then removes it from Work too (no "missing" row)', async () => {
    const partition = 'persist:renshi-identity-' + identity
    const said = await app.evaluate(({ webContents, session }, partition) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL().includes('chromewebstore.google.com') && w.session === session.fromPartition(partition))
      return wc?.executeJavaScript(`(() => { const b = [...document.querySelectorAll('button')].find((b) => /^Remove from (Chrome|Renshi)$/i.test(b.innerText.trim())); if (!b) return 'none'; b.click(); return 'clicked' })()`, true)
    }, partition)
    record('store page remove', said)
    await sleep(3000)
    record('store page remove asked', await app.evaluate(() => globalThis.__asked))
    const listed = await page.evaluate((id) => window.api.browserExtensions.list(id), identity)
    record('list after the store page removed it', listed.map((e) => ({ name: e.name, status: e.status })))
    await shot('after-store-remove')
  })

  // ---- relaunch: the extensions load again --------------------------------------------------------------------
  await step('relaunch: Dark Reader and uBlock load again with the first Work browser', async () => {
    await closeApp(app)
    const env = { ...process.env, ...fakeAgents(data) }
    const again = await launchApp(data, env)
    try {
      const p = await again.firstWindow()
      await p.locator('[data-sidebar="sidebar"]').first().waitFor({ state: 'visible', timeout: 30_000 })
      proveFake(data)
      await p.locator(`[data-session="${session.id}"]`).first().click()
      await p.getByRole('textbox', { name: 'Message' }).waitFor()
      const m = (await p.evaluate(() => window.api.sessions.list())).find((x) => x.id === session.id)
      const work = m.browsers.find((b) => b.kind === 'identity')
      if (!work) throw new Error('no Work browser after relaunch')
      await p.evaluate((id) => window.api.browsers.show(id), work.id)
      await p.evaluate(([id, url]) => window.api.browsers.navigate(id, url), [work.id, site.url + '/login'])
      await p.waitForTimeout(5000)
      const loaded = await again.evaluate(({ session }, partition) => session.fromPartition(partition).extensions.getAllExtensions().map((e) => e.name), 'persist:renshi-identity-' + identity)
      record('loaded after relaunch', loaded)
      const works = await again.evaluate(async ({ webContents }) => {
        const wc = webContents.getAllWebContents().find((w) => w.getURL().includes('/login'))
        return wc?.executeJavaScript(`({ meta: !!document.querySelector('meta[name="darkreader"]'), styles: document.querySelectorAll('style.darkreader').length })`)
      })
      record('dark reader works after relaunch', works)
      const file = path.join(out, 'relaunch.png')
      await p.screenshot({ path: file })
      console.log('[check] screenshot: ' + file)
    } finally {
      await closeApp(again)
    }
  })
  site.close()
}

/** Google's cookie question before the store (a browser with no cookies yet): rejected, until the store's page shows. */
async function rejectCookies(app, url) {
  const id = url.split('/').at(-1)
  for (let i = 0; i < 20; i++) {
    const r = await app.evaluate(async ({ webContents }, id) => {
      const wc = webContents.getAllWebContents().find((w) => /^https:\/\/(chromewebstore|consent)\.google\.com\//.test(w.getURL()) && w.getURL().includes(id) && !w.session.isPersistent())
      if (!wc) return 'no tab'
      if (wc.getURL().startsWith('https://chromewebstore.google.com/')) return 'store'
      return wc.executeJavaScript(`(() => { const b = [...document.querySelectorAll('button')].find((b) => /^Reject all$/i.test(b.innerText.trim())); if (b) b.click(); return b ? 'rejected' : 'waiting' })()`, true).catch((e) => 'error ' + e.message)
    }, id)
    console.log('[check] cookies: ' + r)
    if (r === 'store') return
    await new Promise((res) => setTimeout(res, 1500))
  }
  throw new Error('the store page did not show')
}

/** Presses the store page's "Add to Chrome" (named after the app) through the page itself, past Google's cookie question. */
async function clickAddToChrome(app, url, partition) {
  const id = url.split('/').at(-1)
  for (let i = 0; i < 30; i++) {
    const r = await app.evaluate(async ({ webContents, session }, [id, partition]) => {
      const wc = webContents
        .getAllWebContents()
        .find((w) => /^https:\/\/(chromewebstore|consent)\.google\.com\//.test(w.getURL()) && w.getURL().includes(id) && (!partition || w.session === session.fromPartition(partition)))
      if (!wc) return 'no tab'
      return wc.executeJavaScript(`(() => {
        const buttons = [...document.querySelectorAll('button')]
        const reject = buttons.find((b) => /^Reject all$/i.test(b.innerText.trim()))
        if (reject) { reject.click(); return 'rejected cookies' }
        const add = buttons.find((b) => /^Add to (Chrome|Renshi)$/i.test(b.innerText.trim()))
        if (add) { add.click(); return 'clicked' }
        return 'waiting: ' + buttons.map((b) => b.innerText.trim()).filter(Boolean).slice(0, 8).join(' | ')
      })()`, true).catch((e) => 'error ' + e.message)
    }, [id, partition])
    console.log('[check] Add to Chrome: ' + r)
    if (r === 'clicked') return
    await new Promise((res) => setTimeout(res, 1500))
  }
  throw new Error('Add to Chrome not pressed')
}

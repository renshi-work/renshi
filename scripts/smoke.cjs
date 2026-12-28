// pnpm smoke: launches the built app (pnpm build first) on a throwaway data folder, calls each contract once, then walks
// the UI (a new session's page, then its first message, a private browser from the launcher, every workspace tab from the + menu, a
// project file edited, saved and closed with unsaved edits, the
// browser on a local page with its history, a screenshot and the interface reloaded under it, the terminal, every Settings page, the command palette, the
// sidebar's views row, search, project chip, card actions and footer, the Notifications and Routines screens) and prints the calls' results, each UI step's
// result (an error seen during a step fails it) and any main/renderer errors. Extra calls, by path under window.api (the
// page's CSP forbids eval), with arguments as JSON: pnpm smoke '["updates.get", ["system.checks", false]]'. No network.
// Screenshot after the walk: $TMPDIR/renshi-smoke.png
// The launch, the data folder, the menu and the close are pnpm try's too: scripts/app-launch.cjs.
const fs = require('fs'), path = require('path')
const { closeApp, fakeAgents, launchApp, menu: clickMenu, throwawayData } = require('./app-launch.cjs')
;(async () => {
  const { data, project, remove } = throwawayData('smoke', { userName: 'Smoke' })
  fs.writeFileSync(path.join(project, 'playwright.config.ts'), 'export default {}\n')
  // The page the walk's private browser loads (file://: no network).
  const page = path.join(project, 'page.html')
  fs.writeFileSync(page, '<!doctype html><title>Smoke page</title><h1>Smoke</h1>')
  fs.writeFileSync(path.join(project, 'dot.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'))
  const errors = []
  const app = await launchApp(data, fakeAgents(data))
  // Electron logs every refused invoke. Refused on purpose: the agentArtifacts call below, the projectFiles.entries move (and the trash, on a tmpfs); the Test Cases tab's listing
  // (the throwaway project has no Playwright installed). Known, harmless (the page drops it): closing a browser sends
  // its null state before the strip drops it, so its panel's new-tab page asks for the closed browser's history.
  // The fake Copilot only prints and exits: its sign-in check and its models fail.
  const expected = /That artifact no longer exists|Moving files is not supported|Trashing on|trash directory|Failed to move item to trash|'tests:list'.*Playwright is not installed|Copilot (sign-in check failed: Error: CLI server exited|did not list its models)|Codex did not list its workspaces/
  app.process().stderr.on('data', (d) => { const s = String(d); if (/error|uncaught|contract/i.test(s) && !/GPU|gles|Autofill|DevTools/i.test(s) && !expected.test(s)) errors.push('main: ' + s.trim()) })
  const win = await app.firstWindow()
  win.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
  win.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
  await win.waitForTimeout(6000)
  const calls = await win.evaluate(async ({ extra, project }) => {
    const out = {}
    const tries = {
      'settings.get': () => window.api.settings.get(),
      'projects.list': () => window.api.projects.list(),
      'sessions.list': () => window.api.sessions.list(),
      'system.providers': () => window.api.system.providers(),
      'system.checks': () => window.api.system.checks(false),
      'system.telemetry': () => window.api.system.telemetry(),
      'updates.get': () => window.api.updates.get(),
      // A throwaway data folder is never a renamed vQA's: no first-launch screen, nothing to bring over.
      'vqaImport.firstLaunch': () => window.api.vqaImport.firstLaunch(),
      'vqaImport.unreadable': () => window.api.vqaImport.unreadable(),
      'uploads.clipboardPaths': () => window.api.uploads.clipboardPaths(),
      'openIn.apps': () => window.api.openIn.apps(),
      'links.browsers': () => window.api.links.browsers(),
      'links.defaultBrowser': () => window.api.links.defaultBrowser(),
      'notes.get': () => window.api.notes.get('no-such-session'),
      'attachables.image': () => window.api.attachables.image('no-such-session', 'no-such-artifact', 'step.png'),
      // A throwaway project holding a Playwright config.
      'projects.add': () => window.api.projects.add(project),
      // A blank session in that project (its folder, not git): its files listed and searched.
      'projectFiles.search': async () => {
        const [p] = await window.api.projects.list()
        const meta = await window.api.sessions.quickStart({ project: p.path })
        await window.api.projectFiles.list(meta.id, '')
        return window.api.projectFiles.search(meta.chats[0].id, 'playwright')
      },
      // A file of the same session: read, saved (its own save is not told), refused against another version, its picture address served.
      'projectFiles.write': async () => {
        const [p] = await window.api.projects.list()
        const meta = await window.api.sessions.quickStart({ project: p.path })
        const file = await window.api.projectFiles.readText(meta.id, 'playwright.config.ts')
        await window.api.projectFiles.watch(meta.id, [{ path: 'playwright.config.ts', version: file.version }])
        const heard = []
        const off = window.api.projectFiles.on('fileChanged', (e) => heard.push(e))
        const saved = await window.api.projectFiles.write(meta.id, 'playwright.config.ts', `${file.text}// smoke\n`, file.version)
        const stale = await window.api.projectFiles.write(meta.id, 'playwright.config.ts', 'x', 'another version')
        const image = await new Promise((done) => {
          const img = new Image()
          img.onload = () => done(img.naturalWidth)
          img.onerror = () => done(0)
          img.src = `renshi-artifact://project/${meta.id}/dot.png`
        })
        await new Promise((done) => setTimeout(done, 1200))
        off()
        await window.api.projectFiles.watch(meta.id, [])
        if (!saved.ok || stale.ok || stale.disk.version !== saved.version || image !== 1 || heard.length) throw new Error(JSON.stringify({ saved, stale, image, heard }))
        return saved
      },
      // Files and folders of the same session: made (with the folders on the way), renamed in place, a move refused,
      // then trashed: a tmpfs (or a session without a desktop) has no trash, so its refusal passes too (and what is left goes after the calls).
      'projectFiles.entries': async () => {
        const [p] = await window.api.projects.list()
        const meta = await window.api.sessions.quickStart({ project: p.path })
        const api = window.api.projectFiles
        await api.create(meta.id, 'notes/a/b.md', 'file')
        await api.create(meta.id, 'drafts', 'folder')
        const top = (await api.list(meta.id, '')).map((e) => e.name)
        await api.rename(meta.id, 'notes/a/b.md', 'notes/a/c.md')
        const moved = await api.rename(meta.id, 'notes/a/c.md', 'notes/c.md').then(() => 'moved', (e) => e.message)
        const inA = (await api.list(meta.id, 'notes/a')).map((e) => e.name)
        const trashed = await api.trash(meta.id, 'notes').then(() => 'trashed', (e) => (/Trashing on|trash directory|Failed to move item to trash/i.test(e.message) ? 'refused' : e.message))
        const after = (await api.list(meta.id, '')).map((e) => e.name)
        const ok = top.includes('notes') && top.includes('drafts') && moved === 'Moving files is not supported.' && inA.join() === 'c.md' &&
          (trashed === 'refused' || (trashed === 'trashed' && !after.includes('notes')))
        if (!ok) throw new Error(JSON.stringify({ top, moved, inA, trashed, after }))
        return trashed
      },
      // The project's own config pasted into its top: a copy beside it, named as Finder does.
      'projectFiles.paste': async () => {
        const [p] = await window.api.projects.list()
        const meta = await window.api.sessions.quickStart({ project: p.path })
        const made = await window.api.projectFiles.paste(meta.id, '', [`${p.path}/playwright.config.ts`])
        if (made.join() !== 'playwright.config copy.ts') throw new Error(JSON.stringify(made))
        return made
      },
      // The same blank session (quickStart gives it again): its folder's git status, null outside git.
      'changes.status': async () => {
        const [p] = await window.api.projects.list()
        const meta = await window.api.sessions.quickStart({ project: p.path })
        return window.api.changes.status(meta.id)
      },
      'terminal.list': async () => {
        const [p] = await window.api.projects.list()
        const meta = await window.api.sessions.quickStart({ project: p.path })
        return window.api.terminal.list(meta.id)
      },
      // The same session's agent artifacts: none, so asking for one's files is refused with the store's own words.
      'agentArtifacts.entries': async () => {
        const [p] = await window.api.projects.list()
        const meta = await window.api.sessions.quickStart({ project: p.path })
        return window.api.agentArtifacts.entries(meta.id, 'no-such-artifact').catch((e) => {
          if (/That artifact no longer exists/.test(e.message)) return 'refused'
          throw e
        })
      },
      // Gone, so that the walk starts with no session.
      'sessions.delete': async () => {
        for (const { id } of await window.api.sessions.list()) await window.api.sessions.delete(id)
      },
      // A browser that is not open: cancelling its pick does nothing.
      'captures.cancelPick': () => window.api.captures.cancelPick('no-such-browser'),
      'browsers.historyCount': () => window.api.browsers.historyCount('no-such-identity'),
      'notifications.state': () => window.api.notifications.state(),
      'routines.state': () => window.api.routines.state(),
      // The Marketplace: the included apps (Linear, Jira), read from the app's resources.
      'apps.list': () => window.api.apps.list().then((apps) => apps.map((a) => a.id)),
      ...Object.fromEntries(
        (extra || []).map((e) => {
          const [name, ...args] = Array.isArray(e) ? e : [e]
          const path = name.replace(/^window\.api\./, '').split('.')
          const owner = path.slice(0, -1).reduce((o, k) => o?.[k], window.api)
          return [name, () => owner[path.at(-1)](...args)]
        })
      ),
    }
    for (const [k, f] of Object.entries(tries)) {
      try { const r = await f(); out[k] = 'ok ' + (Array.isArray(r) ? `[${r.length}]` : r === 'refused' ? 'refused' : typeof r) } catch (e) { out[k] = 'ERR ' + e.message }
    }
    out.apiKeys = Object.keys(window.api).length
    return out
  }, { extra: JSON.parse(process.argv[2] || '[]'), project })
  // What projectFiles.entries left (the trash refused, or the empty folder): never through a trash.
  for (const name of ['notes', 'drafts']) fs.rmSync(path.join(project, name), { recursive: true, force: true })
  const started = Date.now()
  const ui = await walk(app, win, errors, page)
  ui.seconds = Math.round((Date.now() - started) / 1000)
  await win.screenshot({ path: path.join(require('os').tmpdir(), 'renshi-smoke.png') })
  await closeApp(app)
  remove()
  console.log(JSON.stringify({ calls, ui, errors: errors.slice(0, 20) }, null, 1))
})().catch((e) => { console.error('SMOKE FAILED', e); process.exit(1) })

/**
 * The UI walk: each step's result ('ok', or 'ERR …': an element not found, or an error logged while it ran), in order.
 * Menu commands go through the app's own menu (the renderer gets them as events; keys typed into the page skip it).
 */
async function walk(app, win, errors, page) {
  const ui = {}
  const step = async (name, run) => {
    const before = errors.length
    try {
      const note = await run()
      await win.waitForTimeout(250)
      const seen = errors.slice(before)
      ui[name] = seen.length ? 'ERR ' + seen[0].slice(0, 200) : note ? 'ok ' + note : 'ok'
    } catch (e) {
      ui[name] = 'ERR ' + String(e.message || e).split('\n')[0].slice(0, 200)
    }
  }
  /** The first match once visible, else throws "not found <what>". */
  const find = async (locator, what, timeout = 5000) => {
    try {
      await locator.first().waitFor({ state: 'visible', timeout })
    } catch {
      throw new Error('not found ' + what)
    }
    return locator.first()
  }
  const gone = async (locator, what, timeout = 5000) => {
    try {
      await locator.first().waitFor({ state: 'hidden', timeout })
    } catch {
      throw new Error('still shown ' + what)
    }
  }
  const menu = (label, top) => clickMenu(app, label, top)
  const composer = win.getByRole('textbox', { name: 'Message' })
  const sidebar = win.locator('[data-sidebar="sidebar"]')

  await step('open session', async () => {
    await (await find(sidebar.locator('button[title="New session"]'), 'the New session button', 10000)).click()
    const box = await find(composer, 'the composer', 10000)
    // The new session page: no session yet, so no card and nothing to open in the workspace.
    if (await sidebar.locator('[data-session]').count()) throw new Error('a session card before the first message')
    if (await win.getByRole('toolbar', { name: 'Open in the workspace' }).count()) throw new Error('the launcher before the first message')
    await box.fill('Smoke')
    await box.press('Enter')
    await find(sidebar.locator('[data-session]'), 'the card of the session the message created', 10000)
    await find(win.getByText('A canned reply').first(), 'the fake agent’s reply', 20000)
  })
  await step('mcp servers', async () => {
    await (await find(win.getByRole('button', { name: /^MCP servers/ }), 'the MCP icon of the composer')).click()
    for (const name of ['Browser', 'Renshi tools', 'Settings']) await find(win.getByRole('dialog', { name: 'MCP servers' }).getByRole('button', { name: new RegExp('^' + name) }), `${name} in the list`)
    await win.keyboard.press('Escape')
    await gone(win.getByRole('dialog', { name: 'MCP servers' }), 'the list')
  })
  // Nothing open in a new session: the launcher sits beside the chat. Its New browser opens a Private browser.
  const launcher = win.getByRole('toolbar', { name: 'Open in the workspace' })
  const address = win.locator('[aria-label="Address"]')
  // New identity… with the mouse: its name field stays open (the menu fading out under it once took the focus back and
  // closed it), a name opens a browser on the new identity; closed, the launcher is back.
  await step('browser new identity', async () => {
    await (await find(launcher.getByRole('button', { name: 'New browser', exact: true }), 'New browser in the launcher')).click()
    await (await find(win.getByRole('menuitem', { name: 'New identity…' }), 'the New identity… item')).click()
    const field = win.getByRole('combobox', { name: 'Identity name' }).or(win.getByRole('textbox', { name: 'Identity name' }))
    await find(field, 'the identity name field')
    await win.waitForTimeout(300)
    if (!(await field.first().isVisible())) throw new Error('the identity name field closed by itself')
    await win.keyboard.type('Smoke identity')
    await win.keyboard.press('Enter')
    await find(address, 'the address bar of the identity browser')
    await (await find(win.locator('[aria-label="Close Smoke identity"]'), 'the close button of the identity browser')).click()
    await gone(address, 'the identity browser')
    await find(launcher, 'the launcher again')
  })
  await step('browser open', async () => {
    await (await find(launcher.getByRole('button', { name: 'New browser', exact: true }), 'New browser in the launcher')).click()
    await (await find(win.getByRole('menuitem', { name: 'Private' }), 'the Private item')).click()
    await find(address, 'the address bar')
  })
  // The same through the + menu's New browser submenu (the name field opens once the whole menu has closed); the
  // identity browser closed, only the Private one is left.
  await step('browser new identity from the +', async () => {
    await (await find(win.getByRole('button', { name: 'Open in the workspace', exact: true }), 'the + of the workspace')).click()
    await (await find(win.getByRole('menuitem', { name: /^New browser/ }), 'the New browser submenu')).hover()
    await (await find(win.getByRole('menuitem', { name: 'New identity…' }), 'the New identity… item')).click()
    const field = win.getByRole('combobox', { name: 'Identity name' }).or(win.getByRole('textbox', { name: 'Identity name' }))
    await find(field, 'the identity name field')
    await win.waitForTimeout(300)
    if (!(await field.first().isVisible())) throw new Error('the identity name field closed by itself')
    await win.keyboard.type('Smoke plus')
    await win.keyboard.press('Enter')
    const close = win.locator('[aria-label="Close Smoke plus"]')
    await find(address, 'the address bar of the identity browser')
    await (await find(close, 'the close button of the identity browser')).click()
    await gone(close, 'the identity browser')
    await find(win.getByRole('tab', { name: /^Private/ }), 'the Private browser pill')
  })
  // Every workspace tab opened from the + after the pills, then checked as the selected pill; those the + leaves out in
  // this session (why given) checked absent: Uploads needs an agent to send one, the project is not a git repository, the
  // test tabs only stand in for the Testing app when it cannot start.
  const tabs = { Artifacts: '', Captures: 'no capture yet', Downloads: 'no download yet', Uploads: 'no sent upload', 'Test Cases': 'Testing has the tests', 'Test Results': 'Testing has the tests', Files: '', Changes: 'not a git repository', Notes: '', Context: '' }
  for (const [label, absent] of Object.entries(tabs)) {
    await step(`tab ${label}`, async () => {
      await (await find(win.getByRole('button', { name: 'Open in the workspace', exact: true }), 'the + of the workspace')).click()
      await find(win.getByRole('menuitem', { name: /^Artifacts/ }), 'the + menu')
      const item = win.getByRole('menuitem', { name: new RegExp('^' + label) })
      if (absent) {
        const count = await item.count()
        await win.keyboard.press('Escape')
        if (count) throw new Error(`${label} in the + menu (${absent})`)
        return `absent (${absent})`
      }
      await (await find(item, `${label} in the + menu`)).click()
      await win.waitForTimeout(400)
      const tab = win.getByRole('tab', { name: new RegExp('^' + label) })
      if ((await (await find(tab, `the ${label} pill`)).getAttribute('aria-selected')) !== 'true') throw new Error(`not selected ${label}`)
    })
  }
  // Files: edits saved with the menu's Save, then others dropped as the tab closes.
  await step('files edit, save, close unsaved', async () => {
    const file = path.join(path.dirname(page), 'playwright.config.ts')
    const pill = win.getByRole('tab', { name: /^Files/ })
    await (await find(pill, 'the Files pill')).click()
    // The row's name is a MiddleText: its full text is a hidden copy, so the click goes to its parent.
    await (await find(win.getByRole('tree').getByText('playwright.config.ts', { exact: true }).locator('..'), 'the file in the tree')).click()
    const text = await find(win.getByRole('textbox', { name: 'playwright.config.ts' }), 'the file open')
    const save = win.getByRole('button', { name: 'Save', exact: true })
    const type = async (words) => {
      await text.click()
      await win.keyboard.type(words)
      await find(save, 'Save after an edit')
    }
    await type('/*saved*/')
    await menu('Save', 'File')
    await gone(save, 'Save, once saved')
    if (!fs.readFileSync(file, 'utf8').includes('/*saved*/')) throw new Error('not on disk')
    await type('/*dropped*/')
    await win.locator('[aria-label="Close Files"]').click()
    const dialog = win.getByRole('alertdialog')
    await (await find(dialog.getByRole('button', { name: 'Don’t save' }), 'the question about unsaved edits')).click()
    await gone(pill, 'the Files pill')
    if (fs.readFileSync(file, 'utf8').includes('dropped')) throw new Error('dropped edits are on disk')
  })
  // The toggle at the end of the bar hides the workspace (the pills stay) and shows it again.
  await step('workspace toggle', async () => {
    await (await find(win.getByRole('button', { name: 'Hide the workspace' }), 'the workspace toggle')).click()
    await find(win.getByRole('button', { name: /^Show the workspace/ }), 'the toggle, hidden')
    await win.getByRole('button', { name: /^Show the workspace/ }).first().click()
    await find(win.getByRole('button', { name: 'Hide the workspace' }), 'the toggle, shown')
  })
  await step('browser show', async () => {
    await (await find(win.getByRole('tab', { name: /^Private/ }), 'the browser pill')).click()
    await find(address, 'the address bar')
  })
  await step('browser load page', async () => {
    const url = require('url').pathToFileURL(page).href
    const field = await find(address, 'the address bar')
    await field.click()
    await field.fill(url)
    await field.press('Enter')
    const deadline = Date.now() + 10000
    while (Date.now() < deadline) {
      const loaded = await app.evaluate(({ webContents }, url) => webContents.getAllWebContents().some((w) => w.getURL() === url && !w.isLoading()), url)
      if (loaded) return
      await win.waitForTimeout(200)
    }
    throw new Error('not loaded ' + url)
  })
  await step('browser history', async () => {
    await menu('History', 'Browser')
    await find(win.locator('[aria-label="Search history"]'), 'the history view')
    await (await find(win.getByRole('button', { name: 'Close history' }), 'Close history')).click()
    await gone(win.locator('[aria-label="Search history"]'), 'the history view')
  })
  await step('browser screenshot', async () => {
    await (await find(win.locator('[aria-label="Take a screenshot"]'), 'Take a screenshot')).click()
    const cancel = win.getByRole('button', { name: 'Cancel', exact: true })
    await (await find(cancel, 'the screenshot editor')).click()
    await gone(cancel, 'the screenshot editor')
  })
  // A screenshot added to the chat, then taken off through the paperclip (its Captures group lists it, ticked).
  const pill = win.locator('[data-slot="attachment-pill"]')
  await step('paperclip', async () => {
    await (await find(win.locator('[aria-label="Take a screenshot"]'), 'Take a screenshot')).click()
    await (await find(win.getByRole('button', { name: /^Add to chat/ }), 'Add to chat')).click()
    await find(pill, 'the screenshot pill in the composer', 10000)
    await (await find(win.getByRole('button', { name: 'Attach artifacts' }), 'the paperclip')).click()
    const captures = await find(win.locator('[cmdk-group-heading]').filter({ hasText: /^Captures$/ }), 'the Captures group')
    const item = captures.locator('xpath=..').locator('[cmdk-item][data-checked="true"]')
    await (await find(item, 'the attached screenshot in the paperclip')).click()
    await gone(pill, 'the screenshot pill')
    await win.keyboard.press('Escape')
  })
  // View › Reload with the focus in the app: the page is the window's own native view, not part of the interface, so a
  // reloaded interface starts on home with no page over it, until the browser is shown again.
  /** The native views drawn over the interface: their page's address and place (a hidden workspace's has no width: not drawn). */
  const pagesShown = () => app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].contentView.children.filter((v) => v.webContents && v.getVisible()).map((v) => ({ url: v.webContents.getURL(), ...v.getBounds() })).filter((v) => v.width && v.height))
  /** Runs in the loaded page: how the walk knows it is the same document after the interface's reload. */
  const inPage = (code) => app.evaluate(({ webContents }, { url, code }) => webContents.getAllWebContents().find((w) => w.getURL() === url).executeJavaScript(code), { url: require('url').pathToFileURL(page).href, code })
  let placed
  await step('interface reload', async () => {
    placed = await pagesShown()
    if (placed.length !== 1) throw new Error(`expected the page on screen before the reload, got ${JSON.stringify(placed)}`)
    await inPage('void (window.smokeKept = true)')
    await Promise.all([win.waitForEvent('load'), app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.reload())])
    await find(sidebar.locator('[data-session]'), 'the session card after the reload', 10000)
    await gone(address, 'the browser after the reload')
    const over = await pagesShown()
    if (over.length) throw new Error(`a page still over home: ${JSON.stringify(over)}`)
    // A session on screen whose panel has placed nothing yet (one with no browser never does): the old place is gone too.
    const id = await sidebar.locator('[data-session]').first().getAttribute('data-session')
    await win.evaluate((id) => window.api.sessions.activate(id), id)
    const back = await pagesShown()
    await win.evaluate(() => window.api.sessions.activate(null))
    if (back.length) throw new Error(`a page back at its old place with a session on screen: ${JSON.stringify(back)}`)
  })
  await step('interface reload, browser shown again', async () => {
    await (await find(sidebar.locator('[data-session] button[data-nav]'), 'the session card')).click()
    await find(composer, 'the composer', 10000)
    // The workspace starts hidden after a reload: no page until its pill is clicked.
    const over = await pagesShown()
    if (over.length) throw new Error(`a page over the session before its browser is shown: ${JSON.stringify(over)}`)
    await (await find(win.getByRole('tab', { name: /^Private/ }), 'the browser pill')).click()
    await find(address, 'the address bar')
    const want = JSON.stringify(placed)
    const deadline = Date.now() + 5000
    let now
    while ((now = JSON.stringify(await pagesShown())) !== want) {
      if (Date.now() > deadline) throw new Error(`the page is not back in its place: ${now}, was ${want}`)
      await win.waitForTimeout(100)
    }
    if (!(await inPage('window.smokeKept === true'))) throw new Error('the page was loaded again')
  })
  // New Tab leaves the caret in the new tab's address bar (it is mounted afresh for that tab).
  await step('browser new tab', async () => {
    await (await find(composer, 'the message box')).click()
    await menu('New Tab', 'Browser')
    await win.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Address', null, { timeout: 5000 })
    await win.waitForTimeout(300)
    const focused = await win.evaluate(() => document.activeElement?.getAttribute('aria-label'))
    if (focused !== 'Address') throw new Error('the address bar lost the caret to ' + (focused ?? 'the page'))
  })
  await step('browser close', async () => {
    await (await find(win.locator('[aria-label="Close Private"]'), 'the close button of the browser')).click()
    await gone(address, 'the browser')
  })

  // No shell, no Terminal pill: the menu command (its shortcut's) starts one and shows the pill; the command again goes
  // back (the pill closes nothing); closing the last shell closes the pill.
  await step('terminal', async () => {
    const pill = win.locator('[data-workspace-pill="terminal"]')
    if (await pill.count()) throw new Error('a Terminal pill with no shell')
    await menu('Toggle Terminal', 'View')
    await find(win.locator('.xterm'), 'the terminal', 10000)
    await find(pill, 'the Terminal pill')
    await menu('Toggle Terminal', 'View')
    await gone(win.locator('.xterm'), 'the terminal')
    await menu('Toggle Terminal', 'View')
    await find(win.locator('.xterm'), 'the terminal again', 10000)
    await (await find(win.locator('[role="tabpanel"] button[aria-label^="Close "]').first(), 'the close button of the shell')).click()
    await gone(pill, 'the Terminal pill')
  })

  await step('settings open', async () => {
    await (await find(sidebar.locator('[data-sidebar="footer"] button[aria-label="Settings"]'), 'the Settings button')).click()
    await find(win.locator('button[title="Back (Esc)"]'), 'the Settings sidebar')
  })
  if (ui['settings open'] === 'ok') {
    const rows = win.locator('[data-sidebar="menu-button"]')
    const labels = (await rows.allInnerTexts()).map((t) => t.trim())
    for (const [i, label] of labels.entries()) {
      await step(`settings ${label}`, async () => {
        await rows.nth(i).click()
        await win.waitForTimeout(400)
        if ((await rows.nth(i).getAttribute('data-active')) !== 'true') throw new Error(`not shown ${label}`)
      })
    }
    // An included app's page from the Marketplace: its listing is read from disk, nothing is fetched.
    await step('marketplace app page', async () => {
      await rows.filter({ hasText: /^Marketplace/ }).click()
      await (await find(win.getByRole('button', { name: 'Linear', exact: true }), "Linear's card")).click()
      // About (its only tab while it is not installed, so no tab row): the facts beside the description.
      await find(win.getByText('Made by', { exact: true }), "the About tab's facts")
      await find(win.getByText('Comes with Renshi', { exact: true }), "the included app's version")
    })
    await step('settings back', async () => {
      await win.locator('button[title="Back (Esc)"]').click()
      await find(composer, 'the composer')
    })
  }

  await step('command palette', async () => {
    await menu('Command Palette…')
    const field = await find(win.getByPlaceholder('Search or run a command…'), 'the palette')
    const row = (name) => win.locator('[cmdk-item]').filter({ hasText: name }).first()
    await find(row(/^New chat/), 'New chat before anything is typed')
    await find(row(/^Open terminal/), 'the Open group')
    await field.fill('next turn')
    await find(win.locator('[cmdk-item][data-selected="true"]').filter({ hasText: /^Next turn/ }), 'the best match selected')
    await field.fill('qqq zzz')
    await find(row(/^Write in Chat/), 'the text offered as a message')
    await field.press('Escape')
    await gone(field, 'the palette')
  })

  // The sidebar: its views row and top line, the project chip's menu, the search, a card's Settle (no toast) and its
  // Unsettle, rename in place, the footer.
  const search = sidebar.getByRole('textbox', { name: 'Search sessions' })
  const card = sidebar.locator('[data-session]')
  await step('sidebar top line', async () => {
    const bell = await find(sidebar.locator('button[aria-label^="Notifications"]'), 'the bell')
    await find(search, 'the search field')
    if ((await bell.boundingBox()).y >= (await search.boundingBox()).y) throw new Error('the bell is not above the search')
    await find(sidebar.locator('button[aria-label="All projects"]'), 'the project chip')
    await find(sidebar.locator('button[title="New session"]'), 'the New session button')
    await find(card, 'a session card')
  })
  await step('sidebar chip menu', async () => {
    await (await find(sidebar.locator('button[aria-label="All projects"]'), 'the project chip')).click()
    const field = await find(win.getByPlaceholder('Search projects…'), "the chip's menu")
    await find(win.locator('[cmdk-item][title$="project"]'), 'the project in the menu')
    await field.press('Escape')
    await gone(field, "the chip's menu")
  })
  await step('sidebar search', async () => {
    await search.fill('project')
    await find(card, 'a matching card')
    await search.fill('notif')
    await find(sidebar.locator('button').filter({ hasText: /^Notifications$/ }), 'Notifications offered first')
    await search.fill('no such session anywhere')
    await find(sidebar.getByText('No session matches'), 'the empty result')
    await search.press('Escape')
    if ((await search.inputValue()) !== '') throw new Error('Esc left the field filled')
    await find(card, 'the list back')
  })
  await step('sidebar search shortcut', async () => {
    await (await find(composer, 'the message box')).click()
    await menu('Search Sessions', 'Session')
    await win.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Search sessions', null, { timeout: 5000 })
    await search.press('Escape')
  })
  await step('sidebar settle and unsettle', async () => {
    await card.first().hover()
    await (await find(card.first().getByRole('button', { name: 'Settle' }), 'Settle on the hovered card')).click()
    await (await find(sidebar.getByRole('button', { name: /^Settled/ }), 'the Settled group')).click()
    await card.last().hover()
    await (await find(card.last().getByRole('button', { name: 'Unsettle' }), 'Unsettle on the settled card')).click()
    await gone(sidebar.getByRole('button', { name: /^Settled/ }), 'the Settled group')
    // Checked once the round trip is over, so a toast shown after setSettled resolves would be up by now.
    if (await win.getByRole('button', { name: 'Undo' }).count()) throw new Error('settling still shows a toast')
  })
  await step('sidebar rename in place', async () => {
    await card.locator('button[data-nav]').first().focus()
    await win.keyboard.press('F2')
    const field = await find(sidebar.getByRole('textbox', { name: 'Session name' }), 'the title field')
    await field.press('Escape')
    await gone(field, 'the title field')
  })
  await step('sidebar footer', async () => {
    const footer = sidebar.locator('[data-sidebar="footer"]')
    await find(footer.locator('button[aria-label="Settings"]'), 'Settings')
    if (await footer.locator('button[aria-label^="Notifications"]').count()) throw new Error('the bell is still in the footer')
  })

  await step('notifications', async () => {
    await (await find(sidebar.locator('button[aria-label^="Notifications"]'), 'the bell')).click()
    await find(win.getByRole('heading', { name: 'Notifications' }), 'the Notifications screen')
    await find(win.getByText('No notifications'), 'the empty list')
  })

  await step('routines', async () => {
    await (await find(sidebar.locator('button[aria-label^="Routines"]'), 'the alarm clock')).click()
    await find(win.getByRole('heading', { name: 'Routines', exact: true }), 'the Routines screen')
    await find(win.getByText('No routine yet'), 'the first use')
  })
  return ui
}

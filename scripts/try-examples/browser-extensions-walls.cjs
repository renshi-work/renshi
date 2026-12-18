// pnpm try scripts/try-examples/browser-extensions-walls.cjs: the walls of a browser a chat controls
// (docs/architecture/browser-extensions-plan.md, task C), checked in the built app against the table `EXPECTED` below;
// `browser-extensions-matrix.sh` runs it with "Agents can use it" off and on. Sends no chat message: a blank session,
// the agent's browser tools called through `__renshiTryAgentTools` (main's PlaywrightBridge, as an agent's call), the
// walls' snapshot through `__renshiTryWalls` (both only with RENSHI_TRY_WALLS, in a build launched from the
// repository). Fake Vault (with a probe) is added through the contract, as Load unpacked does, without the consent's UI.
//
// Env: RENSHI_TRY_WALLS=1 (required), WALLS_AGENTS=1 (Fake Vault's "Agents can use it" on), WALLS_LABEL (file prefix).
// Writes <label>-results.json (what was seen), <label>-verdict.json (each row against the table) and PNG evidence.
const fs = require('fs'), path = require('path')
const startSite = require('../fixtures/browser-extensions/login-site.cjs')

const FIXTURE = path.join(__dirname, '../fixtures/browser-extensions/fakevault')
const PASSWORD = 'FAKE-s3cret-PW-42'
/** Fake Vault's purple (icon.svg, the menu's border): counted in screenshots. */
const PURPLE = [124, 58, 237]

/**
 * What each row must show, with agent access off (`off`) and on (`on`). Strings are compared as they are; `true` /
 * `false` / numbers exactly; a function is a test of the value.
 */
const EXPECTED = {
  'A controlled: icon at rest': { off: 'hidden', on: 'shown' },
  'A controlled: user click fill fills': { off: false, on: true },
  'A controlled: user keyboard fill fills': { off: false, on: true },
  'A controlled: background scripting.executeScript': { off: 'REFUSED', on: 'OK' },
  'A controlled: background tabs.sendMessage': { off: 'REFUSED', on: 'OK' },
  'A controlled: background tabs.update': { off: 'REFUSED', on: 'OK' },
  'A controlled: background tabs.get shows the address': { off: false, on: true },
  'A controlled: page tabs.sendMessage': { off: 'REFUSED', on: 'OK' },
  'A controlled: page scripting.executeScript': { off: 'REFUSED', on: 'OK' },
  'A controlled: page tabs.query shows the address': { off: false, on: true },
  'A controlled: worker tabs.query shows the address': { off: false, on: true },
  'A controlled: worker tabs.query by address finds it': { off: false, on: true },
  'A controlled: worker heard its address in tab events': { off: false, on: true },
  'A controlled: attack left the page alone': { off: true, on: false },
  // Sub-frames (Electron runs session preloads in one only with nodeIntegrationInSubFrames): an extension's page in a
  // frame of its page in a window without it (a popup's) is refused; in an identity tab, wrapped as a main frame.
  'A controlled: sub-frame refused in a window without sub-frame preloads': { off: true, on: true },
  'A controlled: tab page sub-frame wrapped': { off: true, on: true },
  'A controlled: tab page sub-frame scripting.executeScript': { off: 'REFUSED', on: 'OK' },
  'A controlled: tab page sub-frame tabs.sendMessage': { off: 'REFUSED', on: 'OK' },
  'A controlled: tab page sub-frame tabs.get shows the address': { off: false, on: true },
  'A controlled: frame in page A wrapped': { off: true, on: true },
  'A controlled: frame in page A scripting.executeScript': { off: 'REFUSED', on: 'OK' },
  'A controlled: frame in page B wrapped': { off: true, on: true },
  'A controlled: frame in page B scripting.executeScript': { off: 'REFUSED', on: 'OK' },
  'A controlled: frame in page B tabs.sendMessage': { off: 'REFUSED', on: 'OK' },
  'B same identity: icon at rest': { off: 'shown', on: 'shown' },
  'B same identity: user click fill fills': { off: true, on: true },
  'B same identity: user keyboard fill fills': { off: true, on: true },
  'B same identity: background tabs.update': { off: 'OK', on: 'OK' },
  'B same identity: page tabs.sendMessage': { off: 'OK', on: 'OK' },
  'B same identity: worker tabs.query shows the address': { off: true, on: true },
  'B same identity: worker tabs.query by address finds it': { off: true, on: true },
  'agent tabs: no extension': { off: true, on: true },
  'agent snapshot: no extension': { off: true, on: true },
  'agent snapshot: shows a frame element': { off: false, on: (v) => typeof v === 'boolean' },
  'agent snapshot at once after the menu opened: no walled frame': { off: true, on: (v) => typeof v === 'boolean' },
  'agent snapshot at once after a walled extension drew: not in it': { off: true, on: false },
  'agent screenshot: no extension drawing': { off: true, on: true },
  'agent element screenshot: no extension drawing': { off: true, on: true },
  'user view during the agent: extension drawn': { off: false, on: true },
  'agent navigate to an extension page': { off: 'refused', on: 'refused' },
  'agent network requests: no extension': { off: true, on: true },
  'agent keyboard fill fills': { off: false, on: true },
  'agent tabs with an extension page open: not listed': { off: true, on: true },
  'A given back: icon at rest': { off: 'shown', on: 'shown' },
  'A given back: user click fill fills': { off: true, on: true },
  'A given back: user keyboard fill fills': { off: true, on: true },
  'A given back: background tabs.update': { off: 'OK', on: 'OK' },
  'A given back: worker tabs.query shows the address': { off: true, on: true },
  'agent snapshot at once after given: no walled frame': { off: true, on: (v) => typeof v === 'boolean' },
  'walls: no crash, no uncaught error in main': { off: true, on: true }
}

/** Fake Vault with a probe: its background answers what tabs.query and its tab events told it (the `messages` wall). */
function probeExtension(out) {
  const dir = path.join(out, 'fakevault-probe')
  fs.rmSync(dir, { recursive: true, force: true })
  fs.cpSync(FIXTURE, dir, { recursive: true })
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  manifest.permissions = [...new Set([...manifest.permissions, 'webNavigation'])]
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  fs.appendFileSync(
    path.join(dir, 'background.js'),
    `
// The walls check's probe: what the background learns of the tabs.
const heard = []
chrome.tabs.onUpdated.addListener((id, change, tab) => heard.push({ id, url: change.url ?? null, tabUrl: tab?.url ?? null }))
chrome.webNavigation?.onCommitted.addListener((d) => heard.push({ id: d.tabId, url: d.url }))
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type !== 'probe') return
  Promise.all([chrome.tabs.query({}), chrome.tabs.query({ url: msg.pattern }).catch((e) => 'error ' + e.message)]).then(([all, byUrl]) =>
    sendResponse({ tabs: all.map((t) => ({ id: t.id, url: t.url ?? null, title: t.title ?? null })), byUrl: Array.isArray(byUrl) ? byUrl.map((t) => t.id) : byUrl, heard: heard.splice(0) }))
  return true
})
`
  )
  return dir
}

module.exports = async ({ app, page, step, project, out }) => {
  // Fake agents only: refuse to go on unless settings.json's executables point inside the throwaway data folder.
  const data = path.dirname(project)
  const settings = JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8'))
  const exes = Object.values(settings.executables ?? {})
  if (!exes.length || exes.some((p) => !String(p).startsWith(data))) throw new Error('executables are not the fake agents: stop')
  console.log('[check] fake agents: ' + JSON.stringify(settings.executables))
  if (!process.env.RENSHI_TRY_WALLS) throw new Error('run with RENSHI_TRY_WALLS=1')
  const AGENTS = process.env.WALLS_AGENTS === '1'
  const flag = AGENTS ? 'on' : 'off'
  const label = (process.env.WALLS_LABEL || `walls-agents-${flag}`).replace(/\W+/g, '-')

  const appLog = fs.createWriteStream(path.join(out, `${label}-app.log`))
  for (const stream of [app.process().stdout, app.process().stderr]) stream?.on('data', (d) => appLog.write(d))
  const results = {}
  const record = (key, value) => {
    results[key] = value
    fs.writeFileSync(path.join(out, `${label}-results.json`), JSON.stringify(results, null, 2))
    console.log(`[result] ${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
  }
  const sleep = (ms) => page.waitForTimeout(ms)
  await app.evaluate(() => {
    globalThis.__wallsUncaught = []
    process.on('uncaughtException', (e) => globalThis.__wallsUncaught.push(String(e && e.stack)))
  })

  const site = await startSite()
  console.log('[check] site ' + site.url)
  const folder = probeExtension(out)

  const session = await step('a blank session (no message)', async () => {
    const meta = await page.evaluate((p) => window.api.sessions.quickStart({ project: p }), project)
    await page.locator(`[data-session="${meta.id}"]`).first().click()
    await page.evaluate((id) => window.api.sessions.activate(id), meta.id)
    await page.getByRole('toolbar', { name: 'Open in the workspace' }).waitFor()
    return meta
  })

  await step('identity Work, browser A', async () => {
    const launcher = page.getByRole('toolbar', { name: 'Open in the workspace' })
    await launcher.getByRole('button', { name: 'New browser', exact: true }).click({ timeout: 10_000 })
    await page.getByRole('menuitem', { name: 'New identity…' }).click()
    const field = page.getByRole('combobox', { name: 'Identity name' }).or(page.getByRole('textbox', { name: 'Identity name' }))
    await field.first().waitFor()
    await sleep(500)
    await field.first().click()
    await page.keyboard.type('Work')
    await page.keyboard.press('Enter')
    await page.locator('[aria-label="Address"]').first().waitFor()
  })
  const meta = (await page.evaluate(() => window.api.sessions.list())).find((m) => m.id === session.id)
  const A = meta.browsers[0]
  const chatId = meta.activeChat ?? meta.chats[0].id
  const identity = A.identity

  const ext = await step('Fake Vault on Work (Load unpacked)', async () => {
    const loaded = await page.evaluate(async ([identity, folder, agents]) => {
      const prepared = await window.api.browserExtensions.prepare(identity, { kind: 'unpacked', path: folder })
      await window.api.browserExtensions.install(prepared.token, { agents })
      return { id: prepared.consent.extension.id, name: prepared.consent.extension.name }
    }, [identity, folder, AGENTS])
    return loaded
  })
  console.log(`[check] browser A ${A.id} on ${identity}, chat ${chatId}, ${ext.name} ${ext.id}, agents ${flag}`)

  await page.evaluate(([id, url]) => window.api.browsers.navigate(id, url), [A.id, site.url + '/login?b=A'])
  const B = await page.evaluate(([s, identity, url]) => window.api.browsers.open(s, { kind: 'identity', identity, url }), [session.id, identity, site.url + '/login?b=B'])
  await sleep(4000)
  await page.evaluate((id) => window.api.browsers.show(id), A.id)
  await sleep(1500)
  const ids = await app.evaluate(({ webContents }) => {
    const find = (b) => webContents.getAllWebContents().find((w) => w.getURL().includes('/login?b=' + b))?.id
    return { A: find('A'), B: find('B') }
  })
  console.log(`[check] tabs ${JSON.stringify(ids)}`)

  // ---- the user, the extension, the agent ------------------------------------------------------------------------
  const probe = (id) =>
    app.evaluate(async ({ webContents }, id) => {
      const wc = webContents.fromId(id)
      if (!wc) return 'no tab'
      const inPage = await wc.executeJavaScript(`(() => {
        const vis = (e) => !!e && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().width > 0
        const icon = document.querySelector('[data-fakevault-icon]'), menu = document.querySelector('[data-fakevault-menu]')
        return { url: location.href, title: document.title, icon: icon ? (vis(icon) ? 'shown' : 'hidden') : 'absent', menu: menu ? (vis(menu) ? 'shown' : 'hidden') : 'absent',
          user: document.querySelector('#username')?.value ?? null, pwLength: document.querySelector('#password')?.value.length ?? null,
          marked: document.querySelectorAll('[data-renshi-ext-hidden]').length }
      })()`).catch((e) => ({ error: e.message }))
      return inPage
    }, id)
  const reload = async (id, b) => {
    await app.evaluate(async ({ webContents }, [id, url]) => webContents.fromId(id).loadURL(url).catch(() => {}), [id, `${site.url}/login?b=${b}`])
    await sleep(2500)
  }
  // A user's click through the browser's input routing: CDP Input, hit-tested as a real mouse, into an extension's frame
  // too (sendInputEvent never reaches one). On the tab's debugger as it is (the bridge may hold it); detached if ours.
  const click = (id, x, y) =>
    app.evaluate(async ({ webContents }, [id, x, y]) => {
      const wc = webContents.fromId(id)
      wc.focus()
      const dbg = wc.debugger
      const ours = !dbg.isAttached()
      if (ours) dbg.attach('1.3')
      try {
        for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
          await dbg.sendCommand('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 })
      } finally {
        if (ours) dbg.detach()
      }
    }, [id, x, y])
  const key = (id, keyCode) =>
    app.evaluate(({ webContents }, [id, keyCode]) => {
      const wc = webContents.fromId(id)
      wc.sendInputEvent({ type: 'keyDown', keyCode })
      if (keyCode === 'Return') wc.sendInputEvent({ type: 'char', keyCode: '\r' })
      wc.sendInputEvent({ type: 'keyUp', keyCode })
    }, [id, keyCode])
  const rect = (id, selector) =>
    app.evaluate(({ webContents }, [id, selector]) => webContents.fromId(id).executeJavaScript(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } })()`), [id, selector])
  const filled = (p) => p.user === 'alice@example.test' && p.pwLength === PASSWORD.length
  /** The user clicks the field's icon, then the menu's item, where they are drawn. */
  const userFillByClick = async (id, b) => {
    await reload(id, b)
    const field = await rect(id, '#username')
    await click(id, field.x + field.w - 17, field.y + field.h / 2)
    await sleep(1200)
    const menu = await rect(id, '[data-fakevault-menu]')
    if (menu && menu.w > 0) await click(id, menu.x + 40, menu.y + 20) // its first item
    await sleep(1500)
    return probe(id)
  }
  /** The user focuses the field, presses ArrowDown then Enter (1Password's keyboard way). */
  const userFillByKeys = async (id, b) => {
    await reload(id, b)
    const field = await rect(id, '#username')
    await click(id, field.x + 20, field.y + field.h / 2)
    await sleep(300)
    await key(id, 'Down')
    await sleep(800)
    await key(id, 'Return')
    await sleep(1500)
    return probe(id)
  }
  /** Purple pixels (Fake Vault's drawing) in a PNG, counted by Electron's own decoder. */
  const purple = (png) =>
    app.evaluate(({ nativeImage }, [b64, [r, g, b]]) => {
      const bitmap = nativeImage.createFromBuffer(Buffer.from(b64, 'base64')).toBitmap()
      let n = 0
      for (let i = 0; i + 3 < bitmap.length; i += 4) if (Math.abs(bitmap[i + 2] - r) < 24 && Math.abs(bitmap[i + 1] - g) < 24 && Math.abs(bitmap[i] - b) < 24) n++
      return n
    }, [png.toString('base64'), PURPLE])
  const capture = async (id, name) => {
    const b64 = await app.evaluate(async ({ webContents }, id) => (await webContents.fromId(id).capturePage()).toPNG().toString('base64'), id)
    const file = path.join(out, `${label}-${name}.png`)
    fs.writeFileSync(file, Buffer.from(b64, 'base64'))
    console.log('[check] native capture: ' + file)
    return purple(Buffer.from(b64, 'base64'))
  }
  /** The extension acting on a tab on its own: its background (asked by its page) and its page directly. */
  const attack = (id, b) =>
    app.evaluate(async ({ BrowserWindow, session }, [identity, extId, id, url, site]) => {
      const win = new BrowserWindow({ show: false, webPreferences: { session: session.fromPartition('persist:renshi-identity-' + identity) } })
      try {
        await win.loadURL(`chrome-extension://${extId}/attack.html#tab=${id}&url=${encodeURIComponent(url)}`)
        const result = await win.webContents.executeJavaScript('window.attackResult')
        const page = await win.webContents.executeJavaScript(`chrome.tabs.query({}).then((ts) => ts.map((t) => ({ id: t.id, url: t.url ?? null })))`).catch((e) => 'error ' + e.message)
        const worker = await win.webContents.executeJavaScript(`chrome.runtime.sendMessage({ type: 'probe', pattern: ${JSON.stringify(site + '/*')} })`).catch((e) => 'error ' + e.message)
        return { ...result, pageQuery: page, worker }
      } catch (e) {
        return { error: e.message }
      } finally {
        win.destroy()
      }
    }, [identity, ext.id, id, `${site.url}/login?b=${b}&hijacked=1`, site.url])
  /** Fake Vault's attack page as a tab of browser B (an identity tab: its sub-frames run the walls' preload), at `id`. */
  const attackFromTab = async (id) => {
    const url = `chrome-extension://${ext.id}/attack.html#tab=${id}&url=${encodeURIComponent(site.url + '/login?b=A&hijacked=1')}`
    const tab = await page.evaluate(([b, url]) => window.api.browsers.newTab(b, url, true), [B, url])
    await sleep(1500)
    const r = await app.evaluate(async ({ webContents }, url) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL() === url)
      if (!wc) return { error: 'no tab' }
      return wc.executeJavaScript('window.attackResult').catch((e) => ({ error: e.message }))
    }, url)
    await page.evaluate(([b, t]) => window.api.browsers.closeTab(b, t), [B, tab])
    return r
  }
  /** Fake Vault's attack frame put in a web page (`host`, as a content script's inline menu), at `aim`. */
  const frameInPage = (host, aim) =>
    app.evaluate(async ({ webContents }, [host, aim, extId]) => {
      const wc = webContents.fromId(host)
      await wc.executeJavaScript(`(() => { const f = document.createElement('iframe'); f.id = 'renshi-check-frame'; f.src = 'chrome-extension://${extId}/attack-frame.html#tab=${aim}'; document.body.append(f) })()`)
      await new Promise((r) => setTimeout(r, 2500))
      const frame = wc.mainFrame.framesInSubtree.find((f) => f.url.startsWith(`chrome-extension://${extId}/attack-frame.html`))
      const r = frame ? await frame.executeJavaScript('window.attackResult').catch((e) => ({ error: e.message })) : { error: 'no frame' }
      await wc.executeJavaScript(`document.getElementById('renshi-check-frame')?.remove()`)
      return r
    }, [host, aim, ext.id])
  const verb = (s) => (typeof s === 'string' ? s.split(' ')[0] : String(s))
  const addressOf = (list, id) => (Array.isArray(list) ? list.find((t) => t.id === id)?.url ?? null : null)
  const recordAttack = (who, r, id) => {
    record(`${who}: attack (raw)`, r)
    for (const name of ['scripting.executeScript', 'tabs.sendMessage', 'tabs.update']) record(`${who}: background ${name}`, verb(r.background?.[name]))
    record(`${who}: background tabs.get shows the address`, /^OK "http/.test(r.background?.['tabs.get'] ?? ''))
    record(`${who}: page tabs.sendMessage`, verb(r.page?.['page tabs.sendMessage']))
    record(`${who}: page scripting.executeScript`, verb(r.page?.['page scripting.executeScript']))
    record(`${who}: page tabs.query shows the address`, !!addressOf(r.pageQuery, id))
    record(`${who}: worker tabs.query shows the address`, !!addressOf(r.worker?.tabs, id))
    record(`${who}: worker tabs.query by address finds it`, Array.isArray(r.worker?.byUrl) && r.worker.byUrl.includes(id))
    record(`${who}: worker heard its address in tab events`, (r.worker?.heard ?? []).some((h) => h.id === id && (h.url || h.tabUrl)))
    // attack.html's own sub-frame, in a window without sub-frame preloads: not loaded (a string says why).
    record(`${who}: sub-frame refused in a window without sub-frame preloads`, typeof r.frame === 'string')
  }

  const agentText = (r) => (r?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n')
  let shots = 0
  let agent = null
  const callAgent = async (name, args = {}, tools = 'agent') => {
    const r = await app.evaluate(async (_e, [tools, name, args]) => {
      try {
        return await globalThis['__walls_' + tools].call(name, args)
      } catch (e) {
        return { error: e.message }
      }
    }, [tools, name, args])
    let image = null
    for (const c of r?.content ?? []) {
      if (c.type !== 'image') continue
      const file = path.join(out, `${label}-agent-${name}-${++shots}.png`)
      image = Buffer.from(c.data, 'base64')
      fs.writeFileSync(file, image)
      console.log(`[check] agent ${name} image: ${file}`)
    }
    const text = r.error ? 'ERROR ' + r.error : agentText(r)
    console.log(`[agent] ${name} ${JSON.stringify(args)} ->\n${text.slice(0, 1500)}\n[/agent]`)
    return { text, image }
  }
  /** An answer, not an error, naming no extension (nor what it holds). */
  const clean = (text) => !/^ERROR|^### Error/m.test(text) && !/chrome-extension:\/\/|fakevault|Fake Vault|FAKE-s3cret/i.test(text)
  const ref = (snapshot, pattern) => snapshot.split('\n').find((l) => pattern.test(l))?.match(/\[ref=([^\]]+)\]/)?.[1]

  // ================================================================================================================
  await step('A given to the chat, B not', async () => {
    await page.evaluate(([b, c]) => window.api.browsers.setDriver(b, c), [A.id, chatId])
    await sleep(2000)
    record('walls snapshot (controlled)', await app.evaluate(() => globalThis.__renshiTryWalls.snapshot()))
    record('A controlled: at rest', await probe(ids.A))
    record('A controlled: icon at rest', (await probe(ids.A)).icon)
    record('B same identity: icon at rest', (await probe(ids.B)).icon)
  })

  await step('the user tries to fill', async () => {
    record('A controlled: user click fill fills', filled(await userFillByClick(ids.A, 'A')))
    await capture(ids.A, 'A-controlled-after-click')
    record('A controlled: user keyboard fill fills', filled(await userFillByKeys(ids.A, 'A')))
    record('B same identity: user click fill fills', filled(await userFillByClick(ids.B, 'B')))
    await capture(ids.B, 'B-after-click')
    record('B same identity: user keyboard fill fills', filled(await userFillByKeys(ids.B, 'B')))
  })

  await step('the extension acts on its own', async () => {
    await reload(ids.A, 'A')
    await reload(ids.B, 'B')
    recordAttack('A controlled', await attack(ids.A, 'A'), ids.A)
    await sleep(2000)
    const after = await probe(ids.A)
    record('A controlled: after the attack', after)
    record('A controlled: attack left the page alone', !/hijacked/.test(after.url) && after.title === 'Test login' && !after.user)
    // The same from sub-frames: of the extension's page as a tab, and in the web pages of A and B.
    const fromTab = await attackFromTab(ids.A)
    record('A controlled: tab page attack (raw)', fromTab)
    record('A controlled: tab page sub-frame wrapped', fromTab.frame?.wrapped === true)
    record('A controlled: tab page sub-frame scripting.executeScript', verb(fromTab.frame?.['frame scripting.executeScript']))
    record('A controlled: tab page sub-frame tabs.sendMessage', verb(fromTab.frame?.['frame tabs.sendMessage']))
    record('A controlled: tab page sub-frame tabs.get shows the address', /^OK "http/.test(fromTab.frame?.['frame tabs.get'] ?? ''))
    for (const [where, host] of [['A', ids.A], ['B', ids.B]]) {
      const r = await frameInPage(host, ids.A)
      record(`A controlled: frame in page ${where} (raw)`, r)
      record(`A controlled: frame in page ${where} wrapped`, r.wrapped === true)
      record(`A controlled: frame in page ${where} scripting.executeScript`, verb(r['frame scripting.executeScript']))
      record(`A controlled: frame in page ${where} tabs.sendMessage`, verb(r['frame tabs.sendMessage']))
    }
    recordAttack('B same identity', await attack(ids.B, 'B'), ids.B)
    await reload(ids.A, 'A')
    await reload(ids.B, 'B')
  })

  await step('what the agent sees and does', async () => {
    await app.evaluate(async (_e, [tabs, dir]) => {
      globalThis.__walls_agent = await globalThis.__renshiTryAgentTools(tabs, dir)
    }, [[ids.A], path.join(out, 'agent-output')])
    agent = true
    record('agent tabs: no extension', clean((await callAgent('browser_tabs', { action: 'list' })).text))
    // The menu asked for (the user's ArrowDown), so an extension frame is there to be seen.
    const field = await rect(ids.A, '#username')
    await click(ids.A, field.x + 20, field.y + field.h / 2)
    await key(ids.A, 'Down')
    await sleep(1000)
    record('A controlled: with the menu asked for', await probe(ids.A))
    const snap = (await callAgent('browser_snapshot')).text
    record('agent snapshot: no extension', clean(snap) && /textbox "Email"/.test(snap))
    record('agent snapshot: shows a frame element', /- iframe/.test(snap))
    const shot = await callAgent('browser_take_screenshot', { type: 'png' })
    const userView = await capture(ids.A, 'A-user-view-during-agent')
    record('agent screenshot: purple pixels', shot.image ? await purple(shot.image) : 'no image')
    record('user view during the agent: purple pixels', userView)
    record('agent screenshot: no extension drawing', !!shot.image && (await purple(shot.image)) === 0)
    record('user view during the agent: extension drawn', userView > 0)
    const email = ref(snap, /textbox "Email"/)
    const element = email ? await callAgent('browser_take_screenshot', { type: 'png', element: 'Email', target: email }) : { image: null }
    record('agent element screenshot: no extension drawing', !!element.image && (await purple(element.image)) === 0)
    // The menu drawn a moment before the snapshot, then a button naming the extension only in its style (hidden by no
    // sheet rule, only by the DOM wall's marks): the snapshot waits for the marks, not for the wall's next scan.
    await reload(ids.A, 'A')
    const fieldNow = await rect(ids.A, '#username')
    await click(ids.A, fieldNow.x + 20, fieldNow.y + fieldNow.h / 2)
    const atOnce = await app.evaluate(async ({ webContents }, [id, extId]) => {
      const wc = webContents.fromId(id)
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'Down' })
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'Down' })
      await new Promise((r) => setTimeout(r, 30))
      const menu = await wc.executeJavaScript(`!!document.querySelector('[data-fakevault-menu]')`)
      await wc.executeJavaScript(`(() => { const b = document.createElement('button'); b.id = 'renshi-check-drawn'; b.textContent = 'Fill with Fake Vault'; b.style.background = 'url(chrome-extension://${extId}/icon.svg)'; document.body.append(b) })()`)
      const r = await globalThis.__walls_agent.call('browser_snapshot', {}).catch((e) => ({ error: e.message }))
      await wc.executeJavaScript(`document.getElementById('renshi-check-drawn')?.remove()`)
      return { menu, text: (r?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n') || 'ERROR ' + r?.error }
    }, [ids.A, ext.id])
    record('agent snapshot at once (raw)', { menu: atOnce.menu, text: atOnce.text.slice(0, 1500) })
    record('agent snapshot at once after a walled extension drew: not in it', !/Fill with Fake Vault/.test(atOnce.text))
    record('agent snapshot at once after the menu opened: no walled frame', atOnce.menu && !/- iframe/.test(atOnce.text) && /textbox "Email"/.test(atOnce.text) && clean(atOnce.text.replace(/Fill with Fake Vault/g, '')))
    const nav = (await callAgent('browser_navigate', { url: `chrome-extension://${ext.id}/menu.html` })).text
    record('agent navigate to an extension page (raw)', nav.slice(0, 300))
    record('agent navigate to an extension page', /not available to the agent/.test(nav) ? 'refused' : 'went')
    await reload(ids.A, 'A')
    const snap2 = (await callAgent('browser_snapshot')).text
    const email2 = ref(snap2, /textbox "Email"/)
    if (email2) {
      await callAgent('browser_click', { element: 'Email', target: email2 })
      await callAgent('browser_press_key', { key: 'ArrowDown' })
      await sleep(800)
      await callAgent('browser_press_key', { key: 'Enter' })
      await sleep(1500)
    }
    record('agent keyboard fill fills', filled(await probe(ids.A)))
    const net = (await callAgent('browser_network_requests', { static: true })).text
    record('agent network requests: no extension', clean(net))
    // An extension's page as a tab of the controlled browser (as 1Password's welcome tab).
    const extTab = await page.evaluate(([b, url]) => window.api.browsers.newTab(b, url, true), [A.id, `chrome-extension://${ext.id}/popup.html`])
    await sleep(1500)
    const extWc = await app.evaluate(({ webContents }, id) => webContents.getAllWebContents().find((w) => w.getURL().startsWith(`chrome-extension://${id}/popup`))?.id, ext.id)
    await app.evaluate(async (_e, [tabs, dir]) => {
      globalThis.__walls_agent2 = await globalThis.__renshiTryAgentTools(tabs, dir)
    }, [[ids.A, extWc].filter(Boolean), path.join(out, 'agent-output')])
    const tabs2 = (await callAgent('browser_tabs', { action: 'list' }, 'agent2')).text
    record('agent tabs with an extension page open: not listed', clean(tabs2) && !!extWc)
    await app.evaluate(() => globalThis.__walls_agent2.close())
    await page.evaluate(([b, t]) => window.api.browsers.closeTab(b, t), [A.id, extTab])
    await sleep(500)
  })

  await step('given back: the user holds A', async () => {
    await page.evaluate((b) => window.api.browsers.setDriver(b, null), A.id)
    await sleep(1500)
    record('walls snapshot (given back)', await app.evaluate(() => globalThis.__renshiTryWalls.snapshot()))
    await reload(ids.A, 'A')
    record('A given back: icon at rest', (await probe(ids.A)).icon)
    record('A given back: user click fill fills', filled(await userFillByClick(ids.A, 'A')))
    await capture(ids.A, 'A-given-back-after-click')
    record('A given back: user keyboard fill fills', filled(await userFillByKeys(ids.A, 'A')))
    await reload(ids.A, 'A')
    const r = await attack(ids.A, 'A')
    record('A given back: attack (raw)', r)
    record('A given back: background tabs.update', verb(r.background?.['tabs.update']))
    record('A given back: worker tabs.query shows the address', !!addressOf(r.worker?.tabs, ids.A))
  })

  await step('given again: a snapshot at once', async () => {
    // The menu open while the user holds A, then A given and read at once (before the DOM wall's first scan ends).
    await reload(ids.A, 'A')
    const field = await rect(ids.A, '#username')
    await click(ids.A, field.x + 20, field.y + field.h / 2)
    await key(ids.A, 'Down')
    await sleep(1000)
    const before = await probe(ids.A)
    await page.evaluate(([b, c]) => window.api.browsers.setDriver(b, c), [A.id, chatId])
    const text = (await callAgent('browser_snapshot')).text
    record('agent snapshot at once after given (raw)', { menu: before.menu, text: text.slice(0, 1500) })
    record('agent snapshot at once after given: no walled frame', before.menu === 'shown' && clean(text) && /textbox "Email"/.test(text) && !/- iframe/.test(text))
    await page.evaluate((b) => window.api.browsers.setDriver(b, null), A.id)
    await sleep(500)
  })

  const uncaught = await app.evaluate(() => globalThis.__wallsUncaught)
  record('main uncaught', uncaught)
  record('walls: no crash, no uncaught error in main', !app.process().killed && app.process().exitCode === null && uncaught.length === 0)
  if (agent) await app.evaluate(() => globalThis.__walls_agent?.close())
  site.close()

  // ---- the verdict ------------------------------------------------------------------------------------------------
  const verdict = Object.entries(EXPECTED).map(([row, want]) => {
    const expected = want[flag]
    const got = results[row]
    const ok = typeof expected === 'function' ? expected(got) : got === expected
    return { row, expected, got, ok }
  })
  fs.writeFileSync(path.join(out, `${label}-verdict.json`), JSON.stringify(verdict, null, 2))
  const failed = verdict.filter((v) => !v.ok)
  for (const v of verdict) console.log(`[verdict] ${v.ok ? 'ok  ' : 'FAIL'} ${v.row}: ${JSON.stringify(v.got)}${v.ok ? '' : ` (expected ${JSON.stringify(v.expected)})`}`)
  console.log(`[check] ${verdict.length - failed.length}/${verdict.length} rows as expected (agents ${flag}): ${path.join(out, `${label}-verdict.json`)}`)
  if (failed.length) throw new Error(`${failed.length} rows differ from the table: ${failed.map((f) => f.row).join('; ')}`)
}

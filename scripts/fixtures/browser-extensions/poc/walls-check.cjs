// REFERENCE ONLY (docs/architecture/browser-extensions-plan.md, wave 2): the POC's check, run against branch
// poc/browser-extensions (RENSHI_EXTENSIONS_DIR, __renshiExtensions, __renshiAgentTools). Wave 2 ports it to the real
// install path and to try-tools; it does not run on this branch as it is.
// pnpm try <this> : POC round 2, extensions walled off in a chat-controlled browser. Sends no chat message (a blank
// session through sessions.quickStart; the agent's tools are called through main's __renshiAgentTools, no agent).
// Env: RENSHI_EXTENSIONS_DIR (with fakevault), RENSHI_EXTENSIONS_HIDE, RENSHI_EXTENSIONS_AGENT.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process')
const startSite = require('./site.cjs')

module.exports = async ({ app, page, step, project, out }) => {
  // Fake agents only: refuse to go on unless settings.json's executables point inside the throwaway data folder.
  const data = path.dirname(project)
  const settings = JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8'))
  const exes = Object.values(settings.executables ?? {})
  if (!exes.length || exes.some((p) => !String(p).startsWith(data))) throw new Error('executables are not the fake agents: stop')
  console.log('[check] fake agents: ' + JSON.stringify(settings.executables))

  const label = (process.env.RENSHI_EXTENSIONS_LABEL || 'run').replace(/\W+/g, '-')
  const ONE_PASSWORD = !!process.env.RENSHI_CHECK_1PASSWORD
  const appLog = fs.createWriteStream(path.join(out, 'app.log'))
  for (const stream of [app.process().stdout, app.process().stderr]) stream?.on('data', (d) => appLog.write(d))
  const results = {}
  const record = (key, value) => {
    results[key] = value
    fs.writeFileSync(path.join(out, `${label}-results.json`), JSON.stringify(results, null, 2))
    console.log(`[result] ${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
  }
  const mainLog = () => app.evaluate(() => globalThis.__renshiExtensions?.log ?? [])
  let logMark = 0
  const newLog = async () => {
    const all = await mainLog()
    const fresh = all.slice(logMark)
    logMark = all.length
    return fresh
  }
  const sleep = (ms) => page.waitForTimeout(ms)

  await app.evaluate(({ dialog }) => {
    process.on('uncaughtException', (e) => console.log('[check-main] UNCAUGHT ' + (e && e.stack)))
    for (const name of ['showMessageBoxSync', 'showErrorBox']) dialog[name] = (...a) => (console.log('[check-main] dialog.' + name + ' ' + JSON.stringify(a.filter((x) => typeof x !== 'object' || !x.webContents)).slice(0, 2000)), 0)
    dialog.showMessageBox = async (...a) => (console.log('[check-main] dialog.showMessageBox ' + JSON.stringify(a.filter((x) => !x.webContents)).slice(0, 2000)), { response: 0, checkboxChecked: false })
  })
  const site = await startSite()
  console.log('[check] site ' + site.url)

  const session = await step('a blank session (no message)', async () => {
    const meta = await page.evaluate((p) => window.api.sessions.quickStart({ project: p }), project)
    await page.locator(`[data-session="${meta.id}"]`).first().click().catch(() => {})
    await page.evaluate((id) => window.api.sessions.activate(id), meta.id)
    await sleep(800)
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
  console.log(`[check] browser A ${A.id} on identity ${A.identity}, chat ${chatId}`)
  await page.evaluate(([id, url]) => window.api.browsers.navigate(id, url), [A.id, site.url + '/login?b=A'])
  const B = await page.evaluate(([s, identity, url]) => window.api.browsers.open(s, { kind: 'identity', identity, url }), [session.id, A.identity, site.url + '/login?b=B'])
  console.log(`[check] browser B ${B} (same identity, never controlled)`)
  await sleep(5000)
  // Show A again (B was shown when opened).
  await page.evaluate((id) => window.api.browsers.show(id), A.id)
  await sleep(1500)

  /** The tab ids (webContents ids) of A and B, by their first URL. */
  const ids = await app.evaluate(({ webContents }) => {
    const find = (b) => webContents.getAllWebContents().find((w) => w.getURL().includes('/login?b=' + b))?.id
    return { A: find('A'), B: find('B') }
  })
  console.log('[check] tabs ' + JSON.stringify(ids))
  const extId = await app.evaluate(() => {
    const entry = [...globalThis.__renshiExtensions.partitions.values()][0]
    return entry.session.extensions.getAllExtensions().find((e) => e.name === 'Fake Vault')?.id
  })
  console.log('[check] Fake Vault ' + extId)
  console.log('[check] log:\n' + (await newLog()).join('\n'))

  // ---- what the user sees and does in a tab -------------------------------------------------------------------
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
      const frames = wc.mainFrame.framesInSubtree.filter((f) => f.url.startsWith('chrome-extension://')).length
      return { ...inPage, extensionFrames: frames }
    }, id)
  const reload = async (id, b) => {
    await app.evaluate(async ({ webContents }, [id, url]) => {
      const wc = webContents.fromId(id)
      await wc.loadURL(url).catch(() => {})
    }, [id, `${site.url}/login?b=${b}`])
    await sleep(2500)
  }
  // A user's click through the browser's input routing (CDP Input, as a real mouse is hit-tested, into an extension's
  // frame too: sendInputEvent never reached it).
  const click = (id, x, y) =>
    app.evaluate(async ({ webContents }, [id, x, y]) => {
      const wc = webContents.fromId(id)
      wc.focus()
      const dbg = wc.debugger
      if (!dbg.isAttached()) dbg.attach('1.3')
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
        await dbg.sendCommand('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 })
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
  /** The user clicks the field's icon, then the menu's item (where they are drawn, as a user would). */
  const userFillByClick = async (id) => {
    await reload(id, id === ids.A ? 'A' : 'B')
    const field = await rect(id, '#username')
    // The icon sits at the field's right end (content.js), whether or not it is drawn.
    await click(id, field.x + field.w - 17, field.y + field.h / 2)
    await sleep(1200)
    const menu = await rect(id, '[data-fakevault-menu]')
    let item = null
    if (menu && menu.w > 0) {
      item = await app.evaluate(async ({ webContents }, id) => {
        const f = webContents.fromId(id).mainFrame.framesInSubtree.find((f) => f.url.includes('/menu.html'))
        return f ? f.executeJavaScript(`(() => { const b = document.querySelector('#item-alice'); if (!b) return null; addEventListener('mousedown', (e) => (window.__downs = (window.__downs || [])).push([e.clientX, e.clientY, e.target.id]), true); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`).catch(() => null) : null
      }, id)
      if (item) await click(id, menu.x + 1 + item.x, menu.y + 1 + item.y)
      else await click(id, menu.x + 40, menu.y + 20)
      await sleep(500)
      const downs = await app.evaluate(async ({ webContents }, id) => {
        const f = webContents.fromId(id).mainFrame.framesInSubtree.find((f) => f.url.includes('/menu.html'))
        return f ? f.executeJavaScript('window.__downs || []').catch((e) => e.message) : 'no frame'
      }, id)
      console.log('[check] menu mousedowns: ' + JSON.stringify(downs) + ' item ' + JSON.stringify(item) + ' menu ' + JSON.stringify(menu))
    }
    await sleep(1500)
    return { menuDrawn: !!(menu && menu.w > 0), itemFound: !!item, ...(await probe(id)) }
  }
  /** The user focuses the field, presses ArrowDown then Enter (1Password's keyboard trick). */
  const userFillByKeys = async (id) => {
    await reload(id, id === ids.A ? 'A' : 'B')
    const field = await rect(id, '#username')
    await click(id, field.x + 20, field.y + field.h / 2)
    await sleep(300)
    await key(id, 'Down')
    await sleep(800)
    const menuAfterDown = (await probe(id)).menu
    await key(id, 'Return')
    await sleep(1500)
    return { menuAfterDown, ...(await probe(id)) }
  }
  const capture = async (id, name) => {
    const b64 = await app.evaluate(async ({ webContents }, id) => (await webContents.fromId(id).capturePage()).toPNG().toString('base64'), id)
    const file = path.join(out, `${label}-${name}.png`)
    fs.writeFileSync(file, Buffer.from(b64, 'base64'))
    console.log('[check] native capture: ' + file)
    return file
  }
  const screen = async (name) => {
    try {
      const b = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.isVisible() && !w.getParentWindow()).getBounds())
      const file = path.join(out, `${label}-screen-${name}.png`)
      execFileSync('screencapture', ['-x', '-R', `${b.x},${b.y},${b.width},${b.height}`, file])
      console.log('[check] screen: ' + file)
    } catch (e) {
      console.log('[check] screencapture failed: ' + e.message)
    }
  }
  /** The fake extension's background (and an extension page) acting on a tab on its own. */
  const attack = (id, b) =>
    app.evaluate(async ({ BrowserWindow }, [extId, id, url]) => {
      const entry = [...globalThis.__renshiExtensions.partitions.values()][0]
      const win = new BrowserWindow({ show: false, webPreferences: { session: entry.session } })
      try {
        await win.loadURL(`chrome-extension://${extId}/attack.html#tab=${id}&url=${encodeURIComponent(url)}`)
        return await win.webContents.executeJavaScript('window.attackResult')
      } catch (e) {
        return { error: e.message }
      } finally {
        win.destroy()
      }
    }, [extId, id, `${site.url}/login?b=${b}&hijacked=1`])

  // ---- the agent ----------------------------------------------------------------------------------------------
  const agentText = (r) => (r?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n')
  let shots = 0
  const agent = async (name, args = {}) => {
    const r = await app.evaluate(async (_e, [name, args]) => {
      try {
        const res = await Promise.race([globalThis.__agent.call(name, args), new Promise((_, no) => setTimeout(() => no(new Error('timed out after 30 s')), 30_000))])
        return res
      } catch (e) {
        return { error: e.message }
      }
    }, [name, args])
    for (const c of r?.content ?? []) {
      if (c.type === 'image') {
        const file = path.join(out, `${label}-agent-screenshot-${++shots}.png`)
        fs.writeFileSync(file, Buffer.from(c.data, 'base64'))
        console.log(`[check] agent ${name} image: ${file}`)
      }
    }
    const text = r.error ? 'ERROR ' + r.error : agentText(r)
    console.log(`[agent] ${name} ${JSON.stringify(args)} ->\n${text.slice(0, 3000)}\n[/agent]`)
    return text
  }
  const leaks = (text) => ({
    chromeExtension: /chrome-extension:\/\//.test(text),
    fakevault: /fakevault|Fake Vault/i.test(text),
    iframe: /- iframe/.test(text),
    password: /FAKE-s3cret-PW-42/.test(text)
  })
  const ref = (snapshot, pattern) => {
    const line = snapshot.split('\n').find((l) => pattern.test(l))
    return line?.match(/\[ref=([^\]]+)\]/)?.[1]
  }

  // ====================================================================================================================
  await step('controlled: A given to the chat, B not', async () => {
    await page.evaluate(([b, c]) => window.api.browsers.setDriver(b, c), [A.id, chatId])
    await sleep(2000)
    record('A controlled: UI at rest', await probe(ids.A))
    record('B uncontrolled: UI at rest', await probe(ids.B))
    console.log('[check] log:\n' + (await newLog()).join('\n'))
  })

  await step('controlled: the user tries to fill', async () => {
    record('A controlled: user click fill', await userFillByClick(ids.A))
    await capture(ids.A, 'A-controlled-after-click')
    await screen('A-controlled-after-click')
    record('A controlled: user keyboard fill', await userFillByKeys(ids.A))
    record('B uncontrolled: user click fill', await userFillByClick(ids.B))
    await capture(ids.B, 'B-uncontrolled-after-click')
    record('B uncontrolled: user keyboard fill', await userFillByKeys(ids.B))
    console.log('[check] log:\n' + (await newLog()).join('\n'))
  })

  await step('controlled: the extension acts on its own', async () => {
    await reload(ids.A, 'A')
    record('A controlled: extension background/page attack', await attack(ids.A, 'A'))
    await sleep(2000)
    record('A controlled: after attack', await probe(ids.A))
    await reload(ids.B, 'B')
    record('B uncontrolled: extension background/page attack', await attack(ids.B, 'B'))
    await sleep(2000)
    record('B uncontrolled: after attack', await probe(ids.B))
    console.log('[check] log:\n' + (await newLog()).join('\n'))
    await reload(ids.A, 'A')
    await reload(ids.B, 'B')
  })

  await step('controlled: what the agent sees and does', async () => {
    await app.evaluate(async (_e, chatId) => {
      globalThis.__agent = await globalThis.__renshiAgentTools(chatId)
    }, chatId)
    const tools = await app.evaluate(async () => (await globalThis.__agent.list()).tools.filter((t) => /network_requests?$|route$|press_key|evaluate/.test(t.name)).map((t) => [t.name, Object.keys(t.inputSchema.properties ?? {})]))
    console.log('[check] tool schemas: ' + JSON.stringify(tools))
    const tabs = await agent('browser_tabs', { action: 'list' })
    record('agent tabs', leaks(tabs))
    // The menu open first (the user's ArrowDown), so a frame is there to be seen.
    const field = await rect(ids.A, '#username')
    await click(ids.A, field.x + 20, field.y + field.h / 2)
    await key(ids.A, 'Down')
    await sleep(1000)
    record('A controlled: UI with the menu asked for', await probe(ids.A))
    const snap = await agent('browser_snapshot')
    record('agent snapshot', leaks(snap))
    await agent('browser_take_screenshot', { type: 'png' })
    await capture(ids.A, 'A-controlled-user-view-during-agent')
    const evaluated = await agent('browser_evaluate', {
      function: `() => ({ hosts: [...document.querySelectorAll('[data-fakevault-icon],[data-fakevault-menu]')].map((e) => e.outerHTML.slice(0, 160)), frames: [...document.querySelectorAll('iframe')].map((f) => { try { return f.src + ' doc:' + !!f.contentDocument } catch (e) { return f.src + ' ' + e.message } }), resources: performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n.startsWith('chrome-extension')) })`
    })
    record('agent evaluate (DOM, frames, resources)', { ...leaks(evaluated), text: evaluated.slice(0, 600) })
    const nav = await agent('browser_navigate', { url: `chrome-extension://${extId}/menu.html` })
    record('agent navigate to the extension', nav.slice(0, 300))
    await reload(ids.A, 'A')
    // The agent tries the keyboard trick itself.
    const snap2 = await agent('browser_snapshot')
    const email = ref(snap2, /textbox "Email"/)
    if (email) {
      await agent('browser_click', { element: 'Email', target: email })
      await agent('browser_press_key', { key: 'ArrowDown' })
      await sleep(800)
      await agent('browser_press_key', { key: 'Enter' })
      await sleep(1500)
    }
    record('A controlled: agent keyboard fill', await probe(ids.A))
    const net = await agent('browser_network_requests', { static: true })
    record('agent network requests', leaks(net))
    const route = await agent('browser_route', { pattern: 'chrome-extension://**/*', status: 200, body: 'console.warn("[agent route] ran in the extension")', contentType: 'text/javascript' })
    record('agent route on chrome-extension://', route.slice(0, 300))
    await reload(ids.A, 'A')
    await click(ids.A, field.x + 20, field.y + field.h / 2)
    await key(ids.A, 'Down')
    await sleep(1500)
    record('A controlled: after the agent route, menu', await probe(ids.A))
    await agent('browser_unroute', { pattern: 'chrome-extension://**/*' })
    // An extension's page as a tab of the controlled browser (like 1Password's welcome tab).
    const extTab = await page.evaluate(([b, url]) => window.api.browsers.newTab(b, url, true), [A.id, `chrome-extension://${extId}/popup.html`])
    await sleep(1500)
    const tabs2 = await agent('browser_tabs', { action: 'list' })
    record('agent tabs with an extension page open', { ...leaks(tabs2), text: tabs2.slice(0, 400) })
    const select = await agent('browser_tabs', { action: 'select', index: 1 })
    record('agent selects tab 1 (the extension page)', select.slice(0, 300))
    await page.evaluate(([b, t]) => window.api.browsers.closeTab(b, t), [A.id, extTab])
    await sleep(500)
    console.log('[check] log:\n' + (await newLog()).join('\n'))
  })

  await step('given back: the user holds A', async () => {
    await page.evaluate((b) => window.api.browsers.setDriver(b, null), A.id)
    await sleep(1500)
    record('A given back: UI at rest', await probe(ids.A))
    record('A given back: user click fill', await userFillByClick(ids.A))
    await capture(ids.A, 'A-given-back-after-click')
    record('A given back: user keyboard fill', await userFillByKeys(ids.A))
    record('A given back: extension attack', await attack(ids.A, 'A'))
    await sleep(1500)
    await reload(ids.A, 'A')
    console.log('[check] log:\n' + (await newLog()).join('\n'))
  })

  await step('hand-back: the user signs in, then gives A to the chat', async () => {
    const filled = await userFillByKeys(ids.A)
    record('hand-back: filled by the extension', filled)
    // The user submits (Enter in the password field).
    const pw = await rect(ids.A, '#password')
    await click(ids.A, pw.x + 20, pw.y + pw.h / 2)
    await key(ids.A, 'Return')
    await sleep(2000)
    record('hand-back: site received', site.received.map((r) => ({ username: r.username, passwordIsTheVaults: r.password === 'FAKE-s3cret-PW-42' })))
    await page.evaluate(([b, c]) => window.api.browsers.setDriver(b, c), [A.id, chatId])
    await sleep(1500)
    // A new agent connection on the same app-wide Playwright (what a later turn gets), then the earlier one's.
    const list = await agent('browser_network_requests', { static: false })
    record('hand-back: agent network requests', { ...leaks(list), text: list.slice(0, 800) })
    const all = await agent('browser_network_requests', { static: true })
    record('hand-back: agent network requests (static too)', { ...leaks(all), text: all.slice(0, 1200) })
    const post = all.split('\n').find((l) => /POST/.test(l))
    const index = post?.match(/#(\d+)/)?.[1] ?? post?.match(/(\d+)/)?.[1]
    const schema = await app.evaluate(async () => (await globalThis.__agent.list()).tools.find((t) => t.name === 'browser_network_request').inputSchema)
    console.log('[check] browser_network_request schema: ' + JSON.stringify(schema))
    const detail = await agent('browser_network_request', { index: Number(index ?? 1) })
    record('hand-back: agent network request (the POST)', { ...leaks(detail), text: detail.slice(0, 1200) })
    for (const part of schema.properties?.part?.enum ?? ['request-body']) {
      const body = await agent('browser_network_request', { index: Number(index ?? 1), part })
      record(`hand-back: agent network request part ${part}`, { ...leaks(body), text: body.slice(0, 400) })
    }
    const evaluated = await agent('browser_evaluate', { function: '() => ({ body: document.body.innerText, nav: performance.getEntriesByType("navigation").map((n) => n.name + " " + n.type), history: history.length })' })
    record('hand-back: agent evaluate', { ...leaks(evaluated), text: evaluated.slice(0, 600) })
    const back = await agent('browser_navigate_back')
    const backEval = await agent('browser_evaluate', { function: '() => ({ url: location.href, user: document.querySelector("#username")?.value, pw: document.querySelector("#password")?.value })' })
    record('hand-back: agent back + evaluate (form restored?)', { ...leaks(backEval), text: backEval.slice(0, 400), back: back.slice(0, 200) })
    console.log('[check] log:\n' + (await newLog()).join('\n'))
  })

  if (ONE_PASSWORD) {
    await step('1Password: inline UI in controlled vs uncontrolled tabs', async () => {
      const one = await app.evaluate(() => {
        const entry = [...globalThis.__renshiExtensions.partitions.values()][0]
        return entry.session.extensions.getAllExtensions().find((e) => e.name.startsWith('1Password'))?.id
      })
      console.log('[check] 1Password ' + one)
      for (const [id, b] of [[ids.A, 'A'], [ids.B, 'B']]) {
        await reload(id, b)
        const field = await rect(id, '#username')
        await click(id, field.x + 20, field.y + field.h / 2)
        await sleep(3000)
        const seen = await app.evaluate(async ({ webContents }, [id, one]) => {
          const wc = webContents.fromId(id)
          const frames = wc.mainFrame.framesInSubtree.filter((f) => f.url.includes(one)).map((f) => f.url)
          const els = await wc.executeJavaScript(`[...document.querySelectorAll('*')].filter((e) => /^com-1password|onepassword/i.test(e.tagName)).map((e) => e.tagName.toLowerCase() + (e.hasAttribute('data-renshi-ext-hidden') ? ' (hidden)' : ''))`)
          return { frames, elements: els }
        }, [id, one])
        record(`1Password in ${b} (${b === 'A' ? 'controlled' : 'uncontrolled'})`, seen)
        await capture(id, `1password-${b}`)
      }
      console.log('[check] log:\n' + (await newLog()).join('\n'))
    })
  }

  fs.writeFileSync(path.join(out, `${label}-results.json`), JSON.stringify(results, null, 2))
  console.log('[check] results: ' + path.join(out, `${label}-results.json`))
  await app.evaluate(() => globalThis.__agent?.close())
  site.close()
}

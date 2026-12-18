// REFERENCE ONLY (docs/architecture/browser-extensions-plan.md, wave 2): the POC's check, run against branch
// poc/browser-extensions (RENSHI_EXTENSIONS_DIR, __renshiExtensions, __renshiAgentTools). Wave 2 ports it to the real
// install path and to try-tools; it does not run on this branch as it is.
// pnpm try <this> : POC Chrome extensions in an identity browser. Sends no chat message (a blank session through
// sessions.quickStart). Needs RENSHI_EXTENSIONS_DIR. Screens of native views come from capturePage in main.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process')

module.exports = async ({ app, page, shot, step, project, out, dump }) => {
  // Fake agents only: refuse to go on unless settings.json's executables point inside the throwaway data folder.
  const data = path.dirname(project)
  const settings = JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8'))
  const exes = Object.values(settings.executables ?? {})
  if (!exes.length || exes.some((p) => !String(p).startsWith(data))) throw new Error('executables are not the fake agents: stop')

  const appLog = fs.createWriteStream(path.join(out, 'app.log'))
  for (const stream of [app.process().stdout, app.process().stderr]) stream?.on('data', (d) => appLog.write(d))
  const mainLog = () => app.evaluate(() => globalThis.__renshiExtensions?.log ?? ['(no __renshiExtensions: extensions.ts not loaded)'])
  const save = async (label, b64) => {
    if (!b64) return null
    const file = path.join(out, `native-${label}.png`)
    fs.writeFileSync(file, Buffer.from(b64, 'base64'))
    console.log('[check] native screenshot: ' + file)
    return file
  }
  /** capturePage of the first webContents whose URL matches. */
  const capture = (match) =>
    app.evaluate(async ({ webContents }, match) => {
      const wc = webContents.getAllWebContents().find((w) => !w.isDestroyed() && new RegExp(match).test(w.getURL()))
      if (!wc) return null
      const img = await wc.capturePage()
      return img.toPNG().toString('base64')
    }, match)
  /** The app window's part of the screen (macOS): its native views and popup windows together. Needs Screen Recording. */
  const screen = async (label) => {
    try {
      const b = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.isVisible() && !w.getParentWindow()).getBounds())
      const file = path.join(out, `screen-${label}.png`)
      execFileSync('screencapture', ['-x', '-R', `${b.x},${b.y},${b.width},${b.height}`, file])
      console.log('[check] screen: ' + file)
    } catch (e) {
      console.log('[check] screencapture failed: ' + e.message)
    }
  }
  const urls = () => app.evaluate(({ webContents }) => webContents.getAllWebContents().map((w) => `${w.getType()} ${w.getURL()}`))

  // A modal alert would block main (seen once): log what would have shown instead.
  await app.evaluate(({ dialog }) => {
    process.on('uncaughtException', (e) => console.log('[check-main] UNCAUGHT ' + (e && e.stack)))
    for (const name of ['showMessageBoxSync', 'showErrorBox']) {
      dialog[name] = (...args) => { console.log('[check-main] dialog.' + name + ' ' + JSON.stringify(args.filter((a) => typeof a !== 'object' || !a.webContents)).slice(0, 2000)); return 0 }
    }
    dialog.showMessageBox = async (...args) => { console.log('[check-main] dialog.showMessageBox ' + JSON.stringify(args.filter((a) => !a.webContents)).slice(0, 2000)); return { response: 0, checkboxChecked: false } }
  })
  const session = await step('a blank session (no message)', async () => {
    const meta = await page.evaluate((p) => window.api.sessions.quickStart({ project: p }), project)
    await page.locator(`[data-session="${meta.id}"]`).first().click().catch(() => {})
    await page.evaluate((id) => window.api.sessions.activate(id), meta.id)
    await page.waitForTimeout(800)
    return meta
  })

  await step('a new identity browser', async () => {
    const launcher = page.getByRole('toolbar', { name: 'Open in the workspace' })
    await launcher.getByRole('button', { name: 'New browser', exact: true }).click({ timeout: 10_000 })
    await page.getByRole('menuitem', { name: 'New identity…' }).click()
    const field = page.getByRole('combobox', { name: 'Identity name' }).or(page.getByRole('textbox', { name: 'Identity name' }))
    await field.first().waitFor()
    await page.waitForTimeout(500)
    await field.first().click()
    await page.keyboard.type('Work')
    await page.keyboard.press('Enter')
    await page.locator('[aria-label="Address"]').first().waitFor()
  })

  await step('extensions load', async () => {
    await page.waitForTimeout(6000)
    console.log('[check] asking main for its log ' + new Date().toISOString())
    console.log('[check] log:\n' + (await mainLog()).join('\n'))
    console.log('[check] asking urls ' + new Date().toISOString())
    console.log('[check] web contents:\n' + (await urls()).join('\n'))
    await shot('identity-browser')
    await screen('identity-browser')
  })

  await step('github login: content script', async () => {
    const address = page.locator('[aria-label="Address"]').first()
    await address.click()
    await address.fill('https://github.com/login')
    await address.press('Enter')
    await page.waitForTimeout(6000)
    const probe = await app.evaluate(async ({ webContents }) => {
      const wc = webContents.getAllWebContents().find((w) => /github\.com\/login/.test(w.getURL()))
      if (!wc) return 'no github tab'
      // Focus the username field the way a click would, so the inline icon shows.
      const box = await wc.executeJavaScript(`(() => { const f = document.querySelector('#login_field'); if (!f) return null; const r = f.getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2 } })()`)
      if (box) {
        wc.focus()
        wc.sendInputEvent({ type: 'mouseDown', x: Math.round(box.x), y: Math.round(box.y), button: 'left', clickCount: 1 })
        wc.sendInputEvent({ type: 'mouseUp', x: Math.round(box.x), y: Math.round(box.y), button: 'left', clickCount: 1 })
      }
      await new Promise((r) => setTimeout(r, 2500))
      return wc.executeJavaScript(`(() => {
        const all = [...document.querySelectorAll('*')]
        const ours = all.filter((e) => /^com-1password|^onepassword/i.test(e.tagName)).map((e) => e.tagName.toLowerCase())
        const attrs = all.filter((e) => [...e.attributes].some((a) => /1p|onepassword|data-com-onepassword/i.test(a.name))).slice(0, 8).map((e) => e.tagName.toLowerCase() + ' ' + [...e.attributes].map((a) => a.name).filter((n) => /1p|onepassword/i.test(n)).join(','))
        const dark = !!document.querySelector('style.darkreader, .darkreader') || document.documentElement.hasAttribute('data-darkreader-mode') || document.documentElement.hasAttribute('data-darkreader-scheme')
        return { url: location.href, onePasswordElements: [...new Set(ours)], onePasswordAttrs: attrs, darkReader: dark, active: document.activeElement && document.activeElement.id }
      })()`)
    })
    console.log('[check] github probe: ' + JSON.stringify(probe))
    await save('github-login', await capture('github\\.com/login'))
    await screen('github-login')
    console.log('[check] log:\n' + (await mainLog()).join('\n'))
  })

  await step('toolbar button', async () => {
    const button = page.getByRole('button', { name: 'Extensions' })
    console.log('[check] Extensions button visible: ' + (await button.count()))
    // The native menu cannot be clicked from Playwright: record it and pick Dark Reader through its item instead.
    await app.evaluate(({ Menu }) => {
      const popup = Menu.prototype.popup
      Menu.prototype.popup = function () {
        const labels = this.items.map((i) => i.label)
        console.log('[check-main] menu: ' + JSON.stringify(labels))
        Menu.prototype.popup = popup
        this.items.find((i) => i.label === 'Dark Reader')?.click()
      }
    })
    await button.click()
    await page.waitForTimeout(3000)
    await shot('toolbar-button')
    await screen('toolbar-button-dark-reader')
    const anchor = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.getParentWindow()).map((w) => ({ bounds: w.getBounds(), url: w.webContents.getURL(), visible: w.isVisible() })))
    console.log('[check] popup windows after the button: ' + JSON.stringify(anchor))
    await app.evaluate(() => {
      const popup = [...globalThis.__renshiExtensions.partitions.values()][0]?.library?.api.browserAction.popup
      if (popup && !popup.isDestroyed()) popup.destroy()
    })
  })

  for (const name of ['1Password', 'Dark Reader']) {
    await step(`${name}: action popup`, async () => {
      const opened = await app.evaluate(({ webContents }, name) => {
        const x = globalThis.__renshiExtensions
        const [partition, entry] = [...x.partitions.entries()][0] ?? []
        if (!entry) return 'no partition'
        const ext = entry.session.extensions.getAllExtensions().find((e) => e.name.startsWith(name))
        if (!ext) return 'no extension ' + name
        const tab = webContents.getAllWebContents().find((w) => /github\.com/.test(w.getURL()))
        if (!entry.library) return 'builtin mode: no popup'
        entry.library.api.browserAction.activateClick({ extensionId: ext.id, tabId: tab.id, anchorRect: { x: 1300, y: 90, width: 28, height: 28 }, alignment: 'bottom left' })
        return 'opened in ' + partition
      }, name)
      console.log(`[check] ${name} popup: ${opened}`)
      await page.waitForTimeout(7000)
      const text = await app.evaluate(async ({ webContents, BrowserWindow }) => {
        const wc = webContents.getAllWebContents().find((w) => /popup/.test(w.getURL()))
        if (!wc) return 'no popup contents'
        const win = BrowserWindow.fromWebContents(wc)
        const body = await wc.executeJavaScript('document.body.innerText').catch((e) => 'error ' + e.message)
        return { url: wc.getURL(), visible: win?.isVisible(), bounds: win?.getBounds(), text: String(body).slice(0, 600) }
      }).catch((e) => 'evaluate failed ' + e.message)
      console.log(`[check] ${name} popup contents: ${JSON.stringify(text)}`)
      const label = name.replace(/\W+/g, '').toLowerCase()
      await save(`popup-${label}`, await capture('popup|ui/popup'))
      await screen(`popup-${label}`)
      console.log('[check] web contents:\n' + (await urls()).join('\n'))
      // Close it again before the next.
      await app.evaluate(() => {
        const x = globalThis.__renshiExtensions
        const entry = [...x.partitions.values()][0]
        const popup = entry?.library?.api.browserAction.popup
        if (popup && !popup.isDestroyed()) popup.destroy()
      })
    })
  }

  await step('APIs an extension page of 1Password sees', async () => {
    const apis = await app.evaluate(async ({ webContents }) => {
      let wc = webContents.getAllWebContents().find((w) => /app\/app\.html/.test(w.getURL()))
      if (!wc) {
        // Builtin mode: no welcome tab (the background died); open 1Password's popup page as a tab.
        const entry = [...globalThis.__renshiExtensions.partitions.values()][0]
        const ext = entry.session.extensions.getAllExtensions().find((e) => e.name.startsWith('1Password'))
        wc = entry.owner.openTab('chrome-extension://' + ext.id + '/popup/index.html')
        await new Promise((r) => setTimeout(r, 3000))
      }
      if (!wc) return null
      return wc.executeJavaScript(`(() => {
        const names = ['action','alarms','contextMenus','cookies','declarativeNetRequest','downloads','idle','management','notifications','privacy','runtime','scripting','storage','tabs','webNavigation','webRequest','windows','commands','permissions','i18n','extension']
        const has = (o) => Object.fromEntries(names.map((n) => [n, !!(o && o[n])]))
        return { chrome: has(chrome), browser: has(globalThis.browser), connectNative: typeof chrome.runtime.connectNative, sameRuntime: globalThis.browser?.runtime === chrome.runtime }
      })()`)
    })
    console.log('[check] apis: ' + JSON.stringify(apis))
  })

  await step('1Password welcome: Continue, then the popup again', async () => {
    const clicked = await app.evaluate(async ({ webContents }) => {
      const wc = webContents.getAllWebContents().find((w) => /app\/app\.html/.test(w.getURL()))
      if (!wc) return 'no welcome tab'
      return wc.executeJavaScript(`(() => { const b = [...document.querySelectorAll('button, a')].find((e) => /Continue/.test(e.innerText)); if (!b) return 'no Continue'; b.click(); return 'clicked' })()`)
    })
    console.log('[check] welcome Continue: ' + clicked)
    await page.waitForTimeout(4000)
    const text = await app.evaluate(async ({ webContents }) => {
      const wc = webContents.getAllWebContents().find((w) => /app\/app\.html/.test(w.getURL()))
      return wc ? { url: wc.getURL(), text: (await wc.executeJavaScript('document.body.innerText')).slice(0, 800) } : null
    })
    console.log('[check] after Continue: ' + JSON.stringify(text))
    await save('1password-after-continue', await capture('app/app\\.html'))
    await screen('1password-after-continue')
    // The sign-in form itself (nothing typed: no account here).
    const signIn = await app.evaluate(async ({ webContents }) => {
      const wc = webContents.getAllWebContents().find((w) => /app\/app\.html/.test(w.getURL()))
      if (!wc) return null
      await wc.executeJavaScript(`(() => { const b = [...document.querySelectorAll('button, a')].find((e) => e.innerText.trim() === 'Sign in'); b && b.click() })()`)
      await new Promise((r) => setTimeout(r, 4000))
      const w = webContents.getAllWebContents().filter((w) => /1password|app\/app\.html/.test(w.getURL())).map((w) => w.getURL())
      return { urls: w, text: (await wc.executeJavaScript('document.body.innerText')).slice(0, 600) }
    })
    console.log('[check] sign in: ' + JSON.stringify(signIn))
    await save('1password-sign-in', await capture('app/app\\.html'))
    await screen('1password-sign-in')
  })

  await step('welcome / tabs opened by extensions', async () => {
    for (const [label, match] of [['1password-tab', '^https://(start|my)\\.1password|chrome-extension://.*/app/'], ['darkreader-tab', 'darkreader\\.org']]) await save(label, await capture(match))
    console.log('[check] final log:\n' + (await mainLog()).join('\n'))
  })
  void session
  void dump
}

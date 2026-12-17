import { describe, expect, it } from 'vitest'
import { frameRules, type FrameKind, type FrameNavigation } from '../../../main/shell/frame-kinds'
import {
  appFrameKind,
  appFrameOrigin,
  FRAME_CSP,
  frameCsp,
  frameAssets,
  frameHost,
  framePage,
  serveAppFrame,
  type FrameServerHost
} from './frame-protocol'

const linear = frameHost('installation:linear-1')
const jira = frameHost('installation:jira-1')
const LINEAR = `renshi-app://${linear}`
const JIRA = `renshi-app://${jira}`
/** As main has them, next to another feature's kind. */
const other: FrameKind = { ...appFrameKind, scheme: 'renshi-other', isFrameHost: () => true, permissions: new Set(['media']) }
const rules = frameRules([appFrameKind, other])

describe('frameHost', () => {
  it('names every app by a hash under apps.renshi, the same each time', () => {
    expect(linear).toMatch(/^[0-9a-f]{32}\.apps\.renshi$/)
    expect(frameHost('installation:linear-1')).toBe(linear)
    expect(frameHost('artifact:S:A')).not.toBe(frameHost('artifact:s:a'))
  })
  it('reads an origin off any renshi-app address, as Chromium would (lowercase host)', () => {
    expect(appFrameOrigin(`renshi-app://${linear.toUpperCase()}/frame.html?theme=dark`)).toBe(LINEAR)
    expect(appFrameOrigin(`${LINEAR}/`)).toBe(LINEAR)
    expect(appFrameOrigin('renshi-artifact://file/s/a/x.pdf')).toBeUndefined()
    expect(appFrameOrigin(undefined)).toBeUndefined()
  })
})

describe("an app frame's navigations", () => {
  const nav = (n: Partial<FrameNavigation>): boolean => rules.navigationAllowed({ url: '', isMainFrame: false, byMainFrame: false, ...n })

  it("lets Renshi's own document load an app's page, and leaves the main frame to will-navigate", () => {
    expect(nav({ url: `${LINEAR}/frame.html`, frameUrl: 'about:blank', byMainFrame: true })).toBe(true)
    expect(nav({ url: 'https://example.com', isMainFrame: true })).toBe(true)
  })

  it("refuses an app's page moving onto another app's origin, file: or the web", () => {
    for (const url of [`${JIRA}/frame.html`, 'file:///etc/passwd', 'https://evil.example/', 'about:blank', 'javascript:alert(1)']) {
      expect(nav({ url, frameUrl: `${LINEAR}/frame.html`, initiatorUrl: `${LINEAR}/frame.html` }), url).toBe(false)
    }
  })

  it("lets an app's page reload or move within its own origin", () => {
    expect(nav({ url: `${LINEAR}/frame.html?theme=dark`, frameUrl: `${LINEAR}/frame.html`, initiatorUrl: `${LINEAR}/frame.html` })).toBe(true)
  })

  it("refuses an app's page navigating another frame, and any frame but Renshi's document loading an app", () => {
    expect(nav({ url: 'https://evil.example/', frameUrl: 'renshi-artifact://agent/s/a/x.pdf', initiatorUrl: `${LINEAR}/frame.html` })).toBe(false)
    // An artifact (or a page nested anywhere) framing an app.
    expect(nav({ url: `${LINEAR}/frame.html`, frameUrl: 'about:blank', initiatorUrl: 'renshi-artifact://file/s/a/page.html' })).toBe(false)
    // An app framing another app, or itself, in a frame of its own.
    expect(nav({ url: `${JIRA}/frame.html`, frameUrl: 'about:blank', initiatorUrl: `${LINEAR}/frame.html` })).toBe(false)
    expect(nav({ url: `${LINEAR}/frame.html`, frameUrl: 'about:blank', initiatorUrl: `${LINEAR}/frame.html` })).toBe(false)
    // Started by no frame (a redirect from the web, a frame gone).
    expect(nav({ url: `${LINEAR}/frame.html`, frameUrl: 'about:blank' })).toBe(false)
  })

  it("keeps an app's page and another kind's apart", () => {
    const page = `${LINEAR}/frame.html`
    expect(nav({ url: 'renshi-other://x/', frameUrl: page, initiatorUrl: page })).toBe(false)
    expect(nav({ url: page, frameUrl: 'renshi-other://x/', initiatorUrl: 'renshi-other://x/' })).toBe(false)
    expect(nav({ url: page, frameUrl: page, initiatorUrl: 'renshi-other://x/' })).toBe(false)
  })

  it('loads no page off the holders: the kit serves files, and no other host is an app', () => {
    for (const url of ['renshi-app://kit.apps.renshi/index.html', 'renshi-app://evil.apps.renshi/frame.html']) {
      expect(nav({ url, frameUrl: 'about:blank', byMainFrame: true }), url).toBe(false)
    }
  })

  it('leaves artifact frames as they were', () => {
    expect(nav({ url: 'renshi-artifact://file/s/a/b.html', frameUrl: 'renshi-artifact://file/s/a/a.html', initiatorUrl: 'renshi-artifact://file/s/a/a.html' })).toBe(true)
    expect(nav({ url: 'https://example.com/', frameUrl: 'renshi-artifact://file/s/a/a.html', initiatorUrl: 'renshi-artifact://file/s/a/a.html' })).toBe(true)
  })
})

describe("an app frame's permissions", () => {
  const permission = (name: string, url: string, origin?: string) =>
    rules.permissionAllowed({ permission: name, url, origin, isMainFrame: false, frames: () => [] })

  it('gives an app frame only the clipboard and fullscreen', () => {
    for (const p of ['clipboard-read', 'clipboard-sanitized-write', 'fullscreen']) expect(permission(p, `${LINEAR}/`)).toBe(true)
    for (const p of ['media', 'display-capture', 'geolocation', 'notifications', 'midi', 'midiSysex', 'openExternal', 'pointerLock', 'persistent-storage']) {
      expect(permission(p, `${LINEAR}/frame.html`, `${LINEAR}/`), p).toBe(false)
    }
    // Either address Electron has for it.
    expect(permission('notifications', `${LINEAR}/frame.html`, 'file:///')).toBe(false)
  })
  it("leaves Renshi's window and artifacts to Electron's default", () => {
    expect(permission('media', 'file:///app/index.html', 'file:///')).toBe(true)
    expect(permission('notifications', 'renshi-artifact://file/')).toBe(true)
    expect(permission('deprecated-sync-clipboard-read', 'file:///')).toBe(false)
  })
})

describe('the page', () => {
  it('runs no inline script and no other site', () => {
    const script = FRAME_CSP.split('; ').find((d) => d.startsWith('script-src'))!
    expect(script).toBe("script-src 'self' renshi-app://kit.apps.renshi")
    expect(FRAME_CSP).toContain("default-src 'none'")
    expect(FRAME_CSP).toContain("frame-src 'none'")
    expect(FRAME_CSP).toContain("base-uri 'none'")
    expect(FRAME_CSP).not.toMatch(/connect-src[^;]*'self'/)
  })

  it("opens no WebSocket for a preview the user did not allow (this computer's services are a socket away), but the dev server's", () => {
    const connect = (csp: string) => csp.split('; ').find((d) => d.startsWith('connect-src'))
    expect(frameCsp(false)).toBe(FRAME_CSP)
    expect(connect(frameCsp(false))).toBe('connect-src ws:')
    expect(connect(frameCsp(true))).toBe("connect-src 'none'")
    expect(connect(frameCsp(true, 'http://localhost:5174/'))).toBe('connect-src ws://localhost:5174')
    expect(frameCsp(true).replace(/connect-src [^;]*/, '')).toBe(FRAME_CSP.replace(/connect-src [^;]*/, ''))
  })

  it("loads the window's stylesheet then the frame's, and the frame's entry, from the kit", () => {
    const window = {
      'index.html': { file: 'assets/index-a.js', src: 'index.html', isEntry: true, imports: ['_shared-b.js'], css: ['assets/index-a.css'] },
      '_shared-b.js': { file: 'assets/shared-b.js', css: ['assets/shared-b.css'] }
    }
    const frame = {
      'src/features/apps/frame/main.ts': { file: 'assets/frame-c.js', src: 'src/features/apps/frame/main.ts', isEntry: true, imports: ['_kit-d.js'], css: ['assets/frame-c.css'] },
      '_kit-d.js': { file: 'assets/kit-d.js', css: ['assets/kit-d.css'] }
    }
    expect(frameAssets(window, frame)).toEqual({
      scripts: ['/frame/assets/frame-c.js'],
      styles: ['/assets/shared-b.css', '/assets/index-a.css', '/frame/assets/kit-d.css', '/frame/assets/frame-c.css']
    })
    expect(() => frameAssets(window, { 'index.html': { file: 'x.js', isEntry: true } })).toThrow(/no frame entry/)
  })

  it('is transparent in the theme it is asked for', () => {
    const dark = framePage({ scripts: ['/assets/frame.js'], styles: ['/assets/index.css'] }, 'dark')
    expect(dark).toContain('<html class="dark" style="color-scheme: dark; background: transparent">')
    expect(dark).toContain('<script type="module" src="renshi-app://kit.apps.renshi/assets/frame.js"></script>')
    expect(dark).toContain('<link rel="stylesheet" crossorigin href="renshi-app://kit.apps.renshi/assets/index.css">')
    expect(dark).not.toMatch(/<script>/)
    expect(framePage({ scripts: [], styles: [] }, 'light')).toContain('<html style="color-scheme: light; background: transparent">')
  })
})

describe('serveAppFrame', () => {
  const host = (over: Partial<FrameServerHost> = {}): FrameServerHost => ({
    kitFile: async (path) => (path === '/assets/frame.js' ? new Response('export {}', { headers: { 'content-type': 'text/javascript' } }) : undefined),
    assets: () => ({ scripts: ['/assets/frame.js'], styles: [] }),
    holder: (name) => ({ [linear]: 'installation:linear-1', [jira]: 'installation:jira-1' })[name],
    build: async (key) => ({ bundle: `export default () => ${JSON.stringify(key)}`, css: '.x{}' }),
    file: async (key, token, path) => new Response(JSON.stringify([key, token, path])),
    ...over
  })
  const get = (url: string, headers: Record<string, string> = {}, h = host()) => serveAppFrame(new Request(url, { headers }), h)

  it("serves each holder its own page, code and styles, with the page's CSP", async () => {
    const page = await get(`${LINEAR}/frame.html?theme=dark`)
    expect(page.status).toBe(200)
    expect(page.headers.get('content-security-policy')).toBe(FRAME_CSP)
    expect(await page.text()).toContain('class="dark"')
    expect(await (await get(`${LINEAR}/app.js`)).text()).toContain('installation:linear-1')
    expect(await (await get(`${JIRA}/app.js`)).text()).toContain('installation:jira-1')
    expect(await (await get(`${LINEAR}/app.css`)).text()).toBe('.x{}')
    const preview = host({ confined: (key) => key === 'installation:jira-1', devServer: 'http://localhost:5174/' })
    expect((await get(`${JIRA}/frame.html`, {}, preview)).headers.get('content-security-policy')).toBe(frameCsp(true, 'http://localhost:5174/'))
    expect((await get(`${LINEAR}/frame.html`, {}, preview)).headers.get('content-security-policy')).toBe(FRAME_CSP)
  })

  it("hands a file's address to the app's files, its path whole", async () => {
    const asked = async (path: string) => (await get(`${LINEAR}/files/tok-1/${path}`)).json()
    for (const path of ['runs/1/a b.png', '/Users/me/data/../../x.png', 'C:\\runs\\1.webm', 'ünï#?%.png'])
      expect(await asked(encodeURIComponent(path))).toEqual(['installation:linear-1', 'tok-1', path])
    for (const path of ['/files/tok-1', '/files/tok-1/', '/files/tok-1/a/b.png', '/files/tok-1/%zz'])
      expect((await get(`${LINEAR}${path}`)).status).toBe(404)
    expect((await get(`renshi-app://${'0'.repeat(32)}.apps.renshi/files/tok-1/a.png`)).status).toBe(404)
  })

  it('serves nothing for a host made for no app, another name, or a path it does not know', async () => {
    expect((await get(`renshi-app://${frameHost('installation:gone')}/frame.html`)).status).toBe(404)
    expect((await get('renshi-app://evil.apps.renshi/frame.html')).status).toBe(404)
    expect((await get(`${LINEAR}/../app.js`)).status).toBe(200)
    expect((await get(`${LINEAR}/secret.txt`)).status).toBe(404)
    expect((await get(`${LINEAR}/app.js`, {}, host({ build: async () => ({ error: 'x' }) as never }))).status).toBe(404)
    expect((await serveAppFrame(new Request(`${LINEAR}/app.js`, { method: 'POST', body: 'x' }), host())).status).toBe(405)
  })

  it("lets an app's frame load the kit's modules (CORS for app origins only), and keeps the kit in its folder", async () => {
    const asked: string[] = []
    const h = host({ kitFile: async (path) => (asked.push(path), new Response('x')) })
    const ok = await get('renshi-app://kit.apps.renshi/assets/frame.js', { origin: LINEAR }, h)
    expect(ok.headers.get('access-control-allow-origin')).toBe(LINEAR)
    expect(ok.headers.get('x-content-type-options')).toBe('nosniff')
    for (const origin of ['renshi-app://evil.apps.renshi', 'file://', 'renshi-artifact://file', 'null']) {
      expect((await get('renshi-app://kit.apps.renshi/assets/frame.js', { origin }, h)).headers.get('access-control-allow-origin'), origin).toBeNull()
    }
    asked.length = 0
    for (const path of ['/.vite/manifest.json', '/assets/..%5c..%5cx', '/a%00b', '/%E0%A4%A']) {
      expect((await get(`renshi-app://kit.apps.renshi${path}`, {}, h)).status, path).toBe(404)
    }
    expect(asked).toEqual([])
    // Dot segments are resolved before the path is read: it never climbs out of the kit's folder.
    await get('renshi-app://kit.apps.renshi/%2e%2e/%2e%2e/main/index.js', {}, h)
    expect(asked).toEqual(['/main/index.js'])
  })

  it('passes dot folders to `pnpm dev`\'s server (its client, raw imports), never a .git or .env', async () => {
    const asked: string[] = []
    const dev = host({ dev: true, kitFile: async (path) => (asked.push(path), new Response('x')) })
    const client = '/node_modules/.pnpm/vite@8.3.8/node_modules/vite/dist/client/env.mjs'
    const raw = '/.claude/skills/shadcn/SKILL.md'
    for (const path of [client, raw]) expect((await get(`renshi-app://kit.apps.renshi${path}`, {}, dev)).status, path).toBe(200)
    for (const path of ['/.git/config', '/src/.env', '/.env.local', '/node_modules/../.git/HEAD', '/a/.git']) {
      expect((await get(`renshi-app://kit.apps.renshi${path}`, {}, dev)).status, path).toBe(404)
    }
    expect(asked).toEqual([client, raw])
    expect((await get(`renshi-app://kit.apps.renshi${client}`, {}, host({ kitFile: async () => new Response('x') }))).status).toBe(404)
  })
})

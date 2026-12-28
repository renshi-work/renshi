import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { iconData, parseManifest } from './compile'
import { appPageUrl, matchAppLink } from '../../shared/pages'
import { checkManifest, strictManifest } from './manifest'

const check = (renshi: Record<string, unknown>) => checkManifest({ name: 'x', ...renshi })
const problemsOf = (renshi: Record<string, unknown>) => check(renshi).problems
const included = (name: string) => {
  const pkg = JSON.parse(readFileSync(join(__dirname, '../../../../../resources/apps/vqa', name, 'package.json'), 'utf8'))
  return checkManifest({ ...pkg, ...pkg.renshi })
}

describe('checkManifest', () => {
  it('names a key that cannot be a placeholder, a duplicate and "basic"', () => {
    expect(problemsOf({ keys: [{ name: 'SENTRY-TOKEN' }] })).toEqual([expect.stringMatching(/^renshi\.keys\[0\]\.name: /)])
    expect(problemsOf({ keys: [{ name: 'A' }, { name: 'A' }] })).toEqual(['renshi.keys[1].name: "A" is already a key'])
    expect(problemsOf({ keys: [{ name: 'basic' }] })).toEqual([expect.stringMatching(/basic/)])
  })

  it('takes the keys of one account (SDK 1.6) when they hold where their secrets go, and `write`', () => {
    const keys = [
      { name: 'MAIL_ADDRESS', secret: false },
      { name: 'IMAP_SERVER', secret: false },
      { name: 'MAIL_PASSWORD', hosts: ['imaps://{{IMAP_SERVER}}'] }
    ]
    const accounts = { keys: ['MAIL_ADDRESS', 'IMAP_SERVER', 'MAIL_PASSWORD'], label: 'MAIL_ADDRESS', noun: 'mailbox', plural: 'Mailboxes' }
    const { manifest, problems } = check({ keys, accounts, write: true })
    expect(problems).toEqual([])
    expect(manifest).toMatchObject({ accounts, write: true })
    expect(problemsOf({ keys, accounts: { ...accounts, keys: ['MAIL_ADDRESS', 'MAIL_PASSWORD'] } })).toEqual([expect.stringMatching(/^renshi\.accounts\.keys: MAIL_PASSWORD may go to \{\{IMAP_SERVER\}\}/)])
    expect(check({ keys, accounts: { ...accounts, label: 'MAIL_PASSWORD' } }).manifest.accounts).toBeUndefined()
    expect(problemsOf({ keys, accounts: { keys: [] } })).not.toEqual([])
    expect(problemsOf({ write: 'yes' })).toEqual(['renshi.write: true or false'])
  })

  it("refuses an app setting named as Renshi's own (`renshi.…`)", () => {
    expect(problemsOf({ settings: [{ id: 'renshi.writingAgent', label: 'Agent', type: 'text' }] })).toContainEqual(expect.stringMatching(/is Renshi's own/))
  })

  it('keeps renshi.system only when it is true or false', () => {
    expect(check({ system: true }).manifest.system).toBe(true)
    expect(check({ system: false }).manifest.system).toBe(false)
    expect(check({ system: 'yes' }).manifest.system).toBeUndefined()
    expect(check({}).manifest).not.toHaveProperty('system')
  })

  it('takes the views an app brings, where they may go, and what it needs', () => {
    const { manifest, problems } = check({ session: true, repository: true, single: true, places: ['sessions'], views: [{ name: 'Testing', path: '/', icon: 'flask-conical' }] })
    expect(problems).toEqual([])
    expect(manifest).toMatchObject({ session: true, repository: true, single: true, places: ['sessions'], views: [{ name: 'Testing', path: '/', icon: 'flask-conical' }] })
    expect(problemsOf({ views: [{ name: 'A', path: 'x' }] })).toEqual([expect.stringMatching(/^renshi\.views\[0\]\.path: /)])
    expect(problemsOf({ views: [{ name: 'A', path: '/' }, { name: 'B', path: '/' }] })).toEqual(['renshi.views[1]: "/" is already there'])
    expect(problemsOf({ places: ['dock'] })).toEqual([expect.stringMatching(/^renshi\.places\[0\]: /)])
    expect(problemsOf({ places: [] })).toHaveLength(1)
    expect(problemsOf({ session: 'yes' })).toEqual(['renshi.session: true or false'])
  })

  it('takes settings as a page of the app (true) or as a list Renshi draws', () => {
    expect(check({ settings: true }).manifest).toMatchObject({ settings: true })
    const config = { id: 'config', label: 'Playwright config', type: 'choice', per: 'project', empty: 'Found automatically', choices: 'server' }
    const { manifest, problems } = check({ settings: [config, { id: 'remind', label: 'Remind me', type: 'switch' }] })
    expect(problems).toEqual([])
    expect(manifest.settings).toBeUndefined()
    expect(manifest.fields).toEqual([config, { id: 'remind', label: 'Remind me', type: 'switch' }])
    expect(problemsOf({ settings: [{ id: 'a', label: 'A', type: 'choice' }] })).toEqual([expect.stringMatching(/^renshi\.settings\[0\]\.choices: /)])
    expect(problemsOf({ settings: [{ id: 'a', label: 'A', type: 'text' }, { id: 'a', label: 'B', type: 'text' }] })).toEqual(['renshi.settings[1]: "a" is already there'])
  })

  it('lets only an included app come already installed', () => {
    expect(check({ id: 'vqa/testing', preinstalled: true }).manifest.preinstalled).toBe(true)
    expect(check({ id: 'acme/testing', preinstalled: true }).manifest.preinstalled).toBeUndefined()
    expect(problemsOf({ preinstalled: true })).toEqual(['renshi.preinstalled: only an app shipped with Renshi may say it'])
  })

  it("reads package.json's license as written, and ignores one that is not a string", () => {
    expect(check({ license: ' MIT ' }).manifest.license).toBe('MIT')
    expect(check({ license: 'SEE LICENSE IN LICENSE.md' }).manifest.license).toBe('SEE LICENSE IN LICENSE.md')
    for (const license of [3, { type: 'MIT' }, '', '  ']) expect(check({ license }).manifest).not.toHaveProperty('license')
    expect(included('linear').manifest.license).toBe('Apache-2.0')
  })

  it('leaves out what breaks a rule and keeps the rest', () => {
    const { manifest } = check({ keys: [{ name: 'SENTRY-TOKEN' }, { name: 'OK' }] })
    expect(manifest.keys).toEqual([{ name: 'OK', hosts: [] }])
  })

  it('checks hosts', () => {
    expect(problemsOf({ keys: [{ name: 'K', hosts: ['https://*.com'] }] })).toEqual([expect.stringMatching(/^renshi\.keys\[0\]\.hosts\[0\]: .*two labels/)])
    expect(problemsOf({ keys: [{ name: 'K', hosts: ['{{NOT_A_SITE}}'] }] })).toEqual([expect.stringMatching(/not a site key/)])
    expect(problemsOf({ keys: [{ name: 'K', hosts: ['http://api.example.com'] }] })).toEqual([expect.stringMatching(/https/)])
    expect(problemsOf({ keys: [{ name: 'K', hosts: ['https://api.example.com/v1'] }] })).toEqual([expect.stringMatching(/without a path/)])
    expect(
      problemsOf({ keys: [{ name: 'K', hosts: ['{{SITE}}', 'https://*.example.com', 'http://localhost', 'https://api.example.com:8443'] }, { name: 'SITE', format: 'site', secret: false }] })
    ).toEqual([])
  })

  it('takes optional and inBody on any key', () => {
    expect(problemsOf({ keys: [{ name: 'K', optional: true }] })).toEqual([])
    const { manifest, problems } = check({ keys: [{ name: 'DB', secret: false, optional: true, inBody: true }, { name: 'K', inBody: true, hosts: ['https://api.example.com'] }] })
    expect(problems).toEqual([])
    expect(manifest.keys).toEqual([
      { name: 'DB', secret: false, optional: true, inBody: true },
      { name: 'K', inBody: true, hosts: ['https://api.example.com'] }
    ])
  })

  it('wants an https connector (http only to this computer)', () => {
    expect(problemsOf({ mcp: { url: 'http://x.com' } })).toEqual([expect.stringMatching(/^renshi\.mcp\.url: /)])
    expect(problemsOf({ mcp: { url: 'http://localhost:3000/mcp' } })).toEqual([])
  })

  it("takes a connector on a site key's address, and no other placeholder in its url", () => {
    const keys = [
      { name: 'SITE', format: 'site', secret: false },
      { name: 'EMAIL', secret: false },
      { name: 'TOKEN', hosts: ['{{SITE}}'] }
    ]
    expect(problemsOf({ keys, mcp: { url: '{{SITE}}/mcp' } })).toEqual([])
    expect(problemsOf({ keys, mcp: { url: '{{SITE}}' } })).toEqual([])
    for (const url of ['{{TOKEN}}/mcp', '{{EMAIL}}/mcp', '{{NOPE}}/mcp', '{{SITE}}/{{TOKEN}}', '{{SITE}}.evil.com/mcp', 'http://acme.com/mcp'])
      expect(problemsOf({ keys, mcp: { url } })).toEqual([expect.stringMatching(/^renshi\.mcp\.url: .*site key of this app/)])
  })

  it('reads one server alone as the default one, and several by their names', () => {
    const url = 'https://mcp.linear.app/mcp'
    expect(check({ mcp: { url } }).manifest.mcp).toEqual({ default: { url } })
    const mcp = {
      releases: { tools: 'mcp/releases.ts', about: 'The releases and what blocks them', always: true },
      linear: { url, headers: { Authorization: 'Bearer {{LINEAR}}' } },
      catalogue: { package: 'pg-mcp', bin: 'pg', args: ['--read-only'], env: { DATABASE_URL: '{{DB}}', MODE: '{{MODE}}' } }
    }
    const { manifest, problems } = check({ keys: [{ name: 'LINEAR' }, { name: 'DB', local: true }, { name: 'MODE', secret: false }], dependencies: { 'pg-mcp': '^1' }, mcp })
    expect(problems).toEqual([])
    expect(manifest.mcp).toEqual(mcp)
    expect(Object.keys(manifest.mcp!)).toEqual(['releases', 'linear', 'catalogue'])
    expect(check({}).manifest).not.toHaveProperty('mcp')
  })

  it('names what is wrong with a server, and keeps the others', () => {
    const url = 'https://mcp.example.com/mcp'
    const of = (def: unknown, rest: object = {}) => problemsOf({ ...rest, mcp: { ok: { url }, x: def } })
    expect(of({ url: 'http://x.com' })).toEqual([expect.stringMatching(/^renshi\.mcp\.x\.url: /)])
    expect(of({})).toEqual([expect.stringMatching(/^renshi\.mcp\.x: one of "url"/)])
    expect(of('mcp/x.ts')).toEqual([expect.stringMatching(/^renshi\.mcp\.x: one of "url"/)])
    expect(of({ url, tools: 'mcp/x.ts' })).toEqual([expect.stringMatching(/^renshi\.mcp\.x: one of "url"/)])
    expect(of({ url, about: 'x'.repeat(301) })).toEqual([expect.stringMatching(/^renshi\.mcp\.x\.about: at most 300/)])
    for (const tools of ['../x.ts', '/etc/x.ts', 'C:\\x.ts', 'mcp/x.json']) expect(of({ tools })).toEqual([expect.stringMatching(/^renshi\.mcp\.x\.tools: /)])
    expect(of({ package: 'pg-mcp' })).toEqual([expect.stringMatching(/^renshi\.mcp\.x\.package: one of the app's "dependencies"/)])
    const dependencies = { 'pg-mcp': '1' }
    const keys = [{ name: 'DB' }]
    expect(of({ package: 'pg-mcp', env: { URL: '{{DB}}' } }, { keys, dependencies })).toEqual([expect.stringMatching(/^renshi\.mcp\.x\.env\.URL: .*"local": true/)])
    expect(of({ package: 'pg-mcp', env: { URL: '{{NOPE}}' } }, { keys, dependencies })).toEqual([expect.stringMatching(/^renshi\.mcp\.x\.env\.URL: .*not a key/)])
    expect(of({ package: 'pg-mcp', args: ['{{DB}}'] }, { keys, dependencies })).toEqual([expect.stringMatching(/^renshi\.mcp\.x\.args\[0\]: /)])
    for (const name of ['Linear', '1x', 'a-b', 'x'.repeat(21)]) expect(problemsOf({ mcp: { [name]: { url } } })).toEqual([expect.stringMatching(/is not a server's name/)])
    expect(check({ mcp: { ok: { url }, x: {} } }).manifest.mcp).toEqual({ ok: { url } })
  })

  it("reads an own server that stands in for a vendor's of the same app, and no other", () => {
    const url = 'https://odoo.example.com/mcp'
    const mcp = { default: { url }, odoo: { tools: 'mcp/odoo.ts', insteadOf: 'default' } }
    expect(check({ mcp }).manifest.mcp).toEqual(mcp)
    expect(problemsOf({ mcp })).toEqual([])
    const of = (insteadOf: unknown) => check({ mcp: { default: { url }, local: { package: 'pg-mcp' }, odoo: { tools: 'mcp/odoo.ts', insteadOf } }, dependencies: { 'pg-mcp': '1' } })
    for (const target of ['nope', 'local', 'odoo']) {
      const { manifest, problems } = of(target)
      expect(problems).toEqual([`renshi.mcp.odoo.insteadOf: "${target}" is not a vendor's server of this app (one with "url")`])
      expect(manifest.mcp?.odoo).toEqual({ tools: 'mcp/odoo.ts' })
    }
    expect(of(3).problems).toEqual([expect.stringMatching(/^renshi\.mcp\.odoo\.insteadOf: /)])
  })

  it('gives a key without hosts the site beside a site-based connector', () => {
    const { manifest } = check({ keys: [{ name: 'SITE', format: 'site', secret: false }, { name: 'TOKEN' }], mcp: { url: '{{SITE}}/mcp' } })
    expect(manifest.keys?.[1]).toEqual({ name: 'TOKEN', hosts: ['{{SITE}}'] })
  })

  it('checks the id, icon and sdk', () => {
    expect(problemsOf({ id: 'no-slash' })).toHaveLength(1)
    expect(problemsOf({ icon: '../linear2/icon.svg' })).toHaveLength(1)
    expect(problemsOf({ icon: 'icon.txt' })).toHaveLength(1)
    expect(problemsOf({ sdk: 'nonsense' })).toHaveLength(1)
    expect(problemsOf({ id: 'you/app', icon: 'assets/icon.svg', sdk: '^1' })).toEqual([])
  })

  it('reads the pages that show one item, their addresses checked against the keys', () => {
    const keys = [{ name: 'SITE', format: 'site', secret: false }, { name: 'ORG', secret: false }, { name: 'TOKEN' }]
    const pages = [
      { name: 'Ticket', path: '/tickets/:key', url: '{{SITE}}/browse/:key' },
      { name: 'Work item', path: '/items/:id', url: ['https://dev.azure.com/{{ORG}}/*/_workitems/edit/:id', 'https://*.visualstudio.com/*/_workitems/edit/:id'] },
      { name: 'Update', path: '/updates/:id' }
    ]
    const { manifest, problems } = check({ keys, pages })
    expect(problems).toEqual([])
    expect(manifest.pages).toEqual(pages)
    expect(check({}).manifest).not.toHaveProperty('pages')
  })

  it('leaves out a page that breaks a rule, named by its path', () => {
    const good = { name: 'Issue', path: '/issues/:key' }
    const broken = (page: unknown) => {
      const { manifest, problems } = check({ keys: [{ name: 'TOKEN' }], pages: [page, good] })
      expect(manifest.pages).toEqual([good])
      return problems
    }
    expect(broken({ ...good, url: '{{SITE}}/browse/:key' })).toEqual([expect.stringMatching(/^renshi\.pages\[0\]\.url: .*not a site key/)])
    expect(broken({ ...good, url: ['https://a.com/:key', 'https://a.com/{{TOKEN}}/:key'] })).toEqual([expect.stringMatching(/^renshi\.pages\[0\]\.url\[1\]: .*only a plain key/)])
    expect(broken({ ...good, url: [] })).toEqual([expect.stringMatching(/^renshi\.pages\[0\]\.url/)])
    expect(broken({ ...good, url: 7 })).toEqual(['renshi.pages[0].url: an address, or a list of addresses'])
    expect(broken({ name: 'Issue', path: '/issues', url: 'nope' })).toEqual([expect.stringMatching(/^renshi\.pages\[0\]\.path: a parameter/)])
    expect(broken({ name: ' ', path: '/issues/:key' })).toEqual([expect.stringMatching(/^renshi\.pages\[0\]\.name: /)])
    expect(broken('/issues/:key')).toEqual([expect.stringMatching(/^renshi\.pages\[0\]: /)])
    expect(problemsOf({ pages: good })).toEqual(['renshi.pages: a list'])
    expect(() => strictManifest(check({ pages: [{ path: '/issues/:key' }] }))).toThrow(/renshi\.pages\[0\]\.name/)
  })

  it('gives every secret key its hosts, the default resolved', () => {
    const { manifest } = check({ keys: [{ name: 'K', link: 'https://www.sentry.io/x' }, { name: 'EMAIL', secret: false }], mcp: { url: 'https://mcp.sentry.dev/mcp' } })
    expect(manifest.keys).toEqual([
      { name: 'K', link: 'https://www.sentry.io/x', hosts: ['https://sentry.io', 'https://*.sentry.io', 'https://mcp.sentry.dev'] },
      { name: 'EMAIL', secret: false }
    ])
  })

  it('finds nothing wrong in the included apps', () => {
    expect(included('linear').problems).toEqual([])
    expect(included('jira').problems).toEqual([])
    expect(included('odoo').problems).toEqual([])
    expect(included('azure-devops').problems).toEqual([])
    expect(included('mail').problems).toEqual([])
  })

  it('finds an item of Linear, Jira and Odoo by its web addresses', () => {
    const path = (app: string, href: string, values?: Record<string, string>) => matchAppLink(included(app).manifest.pages, href, values)?.path
    expect(path('linear', 'https://linear.app/acme/issue/ENG-12/fix-the-login#comment-3')).toBe('/issues/ENG-12')
    expect(path('linear', 'https://linear.app/acme/team/ENG/active')).toBeUndefined()

    const jira = { JIRA_SITE: 'https://acme.atlassian.net' }
    for (const at of ['browse/WEB-3?focusedCommentId=7', 'jira/software/projects/WEB/boards/4?selectedIssue=WEB-3', 'jira/software/c/projects/WEB/boards/4/backlog?epics=visible&selectedIssue=WEB-3'])
      expect(path('jira', `https://acme.atlassian.net/${at}`, jira), at).toBe('/tickets/WEB-3')
    expect(path('jira', 'https://acme.atlassian.net/jira/software/projects/WEB/boards/4', jira)).toBeUndefined()
    expect(appPageUrl(included('jira').manifest.pages, '/tickets/WEB-3', jira)).toBe('https://acme.atlassian.net/browse/WEB-3')

    const odoo = { ODOO_SITE: 'https://acme.odoo.com' }
    for (const at of ['mail/view?model=project.task&res_id=12', 'odoo/project.task/12', 'odoo/project/5/tasks/12', 'odoo/my-tasks/12', 'odoo/all-tasks/12'])
      expect(path('odoo', `https://acme.odoo.com/${at}`, odoo), at).toBe('/tasks/12')
    expect(path('odoo', 'https://acme.odoo.com/odoo/project/5/tasks', odoo)).toBeUndefined()
    expect(appPageUrl(included('odoo').manifest.pages, '/tasks/12', odoo)).toBe('https://acme.odoo.com/mail/view?model=project.task&res_id=12')
  })

  it('refuses a manifest with problems when strict', () => {
    expect(() => strictManifest(check({ keys: [{ name: 'basic' }] }))).toThrow(/renshi\.keys\[0\]\.name/)
  })
})

describe('iconData', () => {
  const root = mkdtempSync(join(tmpdir(), 'renshi-icon-'))
  mkdirSync(join(root, 'linear'))
  mkdirSync(join(root, 'linear2'))
  writeFileSync(join(root, 'linear', 'icon.svg'), '<svg/>')
  writeFileSync(join(root, 'linear2', 'icon.svg'), '<svg/>')
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  it("reads only the app's own folder", () => {
    expect(iconData(join(root, 'linear'), 'icon.svg')).toMatch(/^data:image\/svg\+xml;base64,/)
    expect(iconData(join(root, 'linear'), '../linear2/icon.svg')).toBeUndefined()
  })
})

describe('parseManifest', () => {
  it('reads an app written before the rename, its manifest in `vqa`', () => {
    expect(parseManifest(JSON.stringify({ name: 'old', version: '1.0.0', vqa: { name: 'Old app' } }))?.name).toBe('Old app')
    expect(parseManifest(JSON.stringify({ name: 'new', version: '1.0.0', renshi: { name: 'New app' } }))?.name).toBe('New app')
    expect(parseManifest(JSON.stringify({ name: 'none' }))).toBeUndefined()
  })
})

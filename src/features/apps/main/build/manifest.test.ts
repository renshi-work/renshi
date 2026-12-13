import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { iconData, parseManifest } from './compile'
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

  it('keeps renshi.system only when it is true or false', () => {
    expect(check({ system: true }).manifest.system).toBe(true)
    expect(check({ system: false }).manifest.system).toBe(false)
    expect(check({ system: 'yes' }).manifest.system).toBeUndefined()
    expect(check({}).manifest).not.toHaveProperty('system')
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

  it('takes optional only on a plain key, and inBody on any', () => {
    expect(problemsOf({ keys: [{ name: 'K', optional: true }] })).toEqual([expect.stringMatching(/^renshi\.keys\[0\]\.optional: only a plain key/)])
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

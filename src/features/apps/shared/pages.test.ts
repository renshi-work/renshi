import { describe, expect, it } from 'vitest'
import type { AppKeyDef } from './apps'
import { appPageIdentity, appPagePath, appPageUrl, matchAppLink, matchAppPath, pagePathProblem, pageUrlProblem, type AppPageDef } from './pages'

const linear: AppPageDef[] = [{ name: 'Issue', path: '/issues/:key', url: 'https://linear.app/*/issue/:key/*' }]
const ado: AppPageDef[] = [
  { name: 'Work item', path: '/items/:id', url: ['https://dev.azure.com/{{ORG}}/*/_workitems/edit/:id', 'https://*.visualstudio.com/*/_workitems/edit/:id'] }
]
const jira: AppPageDef[] = [{ name: 'Ticket', path: '/tickets/:key', url: '{{SITE}}/browse/:key' }]
const odoo: AppPageDef[] = [{ name: 'Task', path: '/tasks/:id', url: '{{SITE}}/mail/view?model=project.task&res_id=:id' }]

describe('matchAppLink', () => {
  const path = (pages: AppPageDef[], href: string, values?: Record<string, string>) => matchAppLink(pages, href, values)?.path

  it('reads the item out of its web address, with or without what follows', () => {
    expect(path(linear, 'https://linear.app/acme/issue/ENG-12/fix-the-login')).toBe('/issues/ENG-12')
    expect(path(linear, 'https://linear.app/acme/issue/ENG-12')).toBe('/issues/ENG-12')
    expect(path(linear, 'https://linear.app/acme/issue/ENG-12/fix/more?x=1#comment-3')).toBe('/issues/ENG-12')
  })

  it('leaves other addresses alone', () => {
    expect(path(linear, 'https://linear.app/acme/project/ENG-12')).toBeUndefined()
    expect(path(linear, 'https://linear.app/acme/issue')).toBeUndefined()
    expect(path(linear, 'https://linear.app.evil.com/acme/issue/ENG-12')).toBeUndefined()
    expect(path(linear, 'http://linear.app/acme/issue/ENG-12')).toBeUndefined()
    expect(path(linear, 'not a link')).toBeUndefined()
    expect(matchAppLink(undefined, 'https://linear.app/acme/issue/ENG-12', undefined)).toBeUndefined()
  })

  it('fills plain keys and takes subdomains', () => {
    expect(path(ado, 'https://dev.azure.com/Acme/Web%20Shop/_workitems/edit/4127', { ORG: 'acme' })).toBe('/items/4127')
    expect(path(ado, 'https://dev.azure.com/other/Web/_workitems/edit/4127', { ORG: 'acme' })).toBeUndefined()
    expect(path(ado, 'https://dev.azure.com/acme/Web/_workitems/edit/4127')).toBeUndefined()
    expect(path(ado, 'https://acme.visualstudio.com/Web/_WorkItems/edit/4127')).toBe('/items/4127')
    expect(path(ado, 'https://visualstudio.com/Web/_workitems/edit/4127')).toBeUndefined()
  })

  it('a site key gives the host: another site is another installation', () => {
    expect(path(jira, 'https://acme.atlassian.net/browse/WEB-3?focus=1', { SITE: 'https://acme.atlassian.net' })).toBe('/tickets/WEB-3')
    expect(path(jira, 'https://globex.atlassian.net/browse/WEB-3', { SITE: 'https://acme.atlassian.net' })).toBeUndefined()
    expect(path(jira, 'https://acme.atlassian.net/browse/WEB-3')).toBeUndefined()
  })

  it('query values named must be there', () => {
    const values = { SITE: 'https://acme.odoo.com' }
    expect(path(odoo, 'https://acme.odoo.com/mail/view?res_id=12&model=project.task&a=b', values)).toBe('/tasks/12')
    expect(path(odoo, 'https://acme.odoo.com/mail/view?res_id=12&model=res.partner', values)).toBeUndefined()
    expect(path(odoo, 'https://acme.odoo.com/mail/view?model=project.task', values)).toBeUndefined()
  })

  it('a link never brings a key placeholder nor a step up, and stays one segment', () => {
    expect(path(jira, 'https://acme.atlassian.net/browse/%7B%7BJIRA_TOKEN%7D%7D', { SITE: 'https://acme.atlassian.net' })).toBeUndefined()
    expect(path(odoo, 'https://acme.odoo.com/mail/view?model=project.task&res_id=..', { SITE: 'https://acme.odoo.com' })).toBeUndefined()
    for (const key of ['..%2F..%2Fprojects', 'a%2F..', '..%5Cprojects', '%252e%252e%252Fx', '..%3Fa=b']) expect(path(jira, `https://acme.atlassian.net/browse/${key}`, { SITE: 'https://acme.atlassian.net' }), key).toBeUndefined()
    expect(path(jira, 'https://acme.atlassian.net/browse/v1..2', { SITE: 'https://acme.atlassian.net' })).toBe('/tickets/v1..2')
    expect(path(jira, 'https://acme.atlassian.net/browse/a%2Fb%3Fc', { SITE: 'https://acme.atlassian.net' })).toBe('/tickets/a%2Fb%3Fc')
    expect(path(jira, 'https://acme.atlassian.net/browse/%E0%A4%A', { SITE: 'https://acme.atlassian.net' })).toBeUndefined()
  })
})

describe('paths', () => {
  const inQuery: AppPageDef[] = [{ name: 'Item', path: '/board?open=:id' }]

  it('finds the declared page a path is on', () => {
    expect(matchAppPath(linear, '/issues/ENG-12?comment=3')?.params).toEqual({ key: 'ENG-12' })
    expect(matchAppPath(linear, '/issues')).toBeUndefined()
    expect(matchAppPath(linear, '/issues/ENG-12/history')).toBeUndefined()
    expect(matchAppPath(linear, '//evil.com/issues')).toBeUndefined()
    expect(matchAppPath(inQuery, '/board?open=7&tab=mine')?.path).toBe('/board?open=7')
    expect(appPagePath(inQuery[0], { id: 'a b' })).toBe('/board?open=a%20b')
  })

  it('an item is one whatever its query says; any other page is its whole path', () => {
    expect(appPageIdentity(linear, '/issues/ENG-12?comment=3')).toBe(appPageIdentity(linear, '/issues/ENG-12'))
    expect(appPageIdentity(linear, '/issues?tab=created')).not.toBe(appPageIdentity(linear, '/issues'))
  })

  it('gives the web address when the pattern says all of it', () => {
    expect(appPageUrl(jira, '/tickets/WEB-3', { SITE: 'https://acme.atlassian.net' })).toBe('https://acme.atlassian.net/browse/WEB-3')
    expect(appPageUrl(odoo, '/tasks/12', { SITE: 'https://acme.odoo.com' })).toBe('https://acme.odoo.com/mail/view?model=project.task&res_id=12')
    expect(appPageUrl(linear, '/issues/ENG-12', undefined)).toBeUndefined()
    expect(appPageUrl(jira, '/views/mine', { SITE: 'https://acme.atlassian.net' })).toBeUndefined()
    expect(appPageUrl(jira, '/tickets/WEB-3', undefined)).toBeUndefined()
  })
})

describe('what a manifest may declare', () => {
  const keys: AppKeyDef[] = [{ name: 'SITE', format: 'site' }, { name: 'ORG', secret: false }, { name: 'TOKEN' }]

  it('a path is a route with a parameter', () => {
    expect(pagePathProblem('/issues/:key')).toBeUndefined()
    expect(pagePathProblem('/board?open=:id')).toBeUndefined()
    for (const path of ['issues/:key', '//x/:key', '/issues', '/issues/*', '/:key#a', '/{{ORG}}/:id']) expect(pagePathProblem(path), path).toBeTruthy()
  })

  it('an address names a host or a site key, plain keys only, and every parameter of the path', () => {
    for (const url of ['https://linear.app/*/issue/:key/*', '{{SITE}}/browse/:key', 'https://*.visualstudio.com/*/:key', 'https://dev.azure.com/{{ORG}}/:key'])
      expect(pageUrlProblem(url, '/issues/:key', keys), url).toBeUndefined()
    for (const url of ['linear.app/:key', 'https://*/:key', 'https://*.com/:key', '{{ORG}}/:key', '{{NOPE}}/:key', 'https://a.com/{{TOKEN}}/:key', 'https://a.com/x-{{ORG}}/:key', 'https://a.com/issues', 'ftp://a.com/:key'])
      expect(pageUrlProblem(url, '/issues/:key', keys), url).toBeTruthy()
  })
})

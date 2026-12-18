import { describe, expect, it, vi } from 'vitest'
import { LIMITS, type ResultTool } from '../shared'
import { Presses } from './presses'
import { draftText, pageLink, pageRequests, Refused, type ResultActions } from './requests'

const TOOLS: ResultTool[] = [{ name: 'both' }, { name: 'page', visibility: ['app'] }, { name: 'agent', visibility: ['model'] }, { name: 'none', visibility: [] }]

function setup(actions: ResultActions, tools = TOOLS) {
  const presses = new Presses()
  const clock = { now: 0 }
  return { presses, clock, requests: pageRequests({ presses, actions: () => actions, tools: () => tools, now: () => clock.now }) }
}

describe('links', () => {
  it('are http and https, nothing that could pass for another site or reach this computer by another way', () => {
    expect(pageLink('https://mobbin.com/a b')).toBe('https://mobbin.com/a%20b')
    expect(pageLink('http://localhost:3000')).toBe('http://localhost:3000/')
    for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'renshi://settings', 'renshi-result://r1/a', 'vscode://file/x', 'mailto:a@b.c', '//a.com', '/a', 'https://apple.com@evil.com', 'https://a:b@c.com', '', undefined, 3, `https://a.com/${'x'.repeat(9000)}`]) {
      expect(pageLink(url), String(url)).toBeUndefined()
    }
  })

  it('open once per press, and say so to the page otherwise', async () => {
    const onOpenLink = vi.fn()
    const { presses, requests } = setup({ onOpenLink })
    await expect(requests.openLink('https://a.com')).rejects.toBeInstanceOf(Refused)
    presses.press()
    await requests.openLink('https://a.com')
    await expect(requests.openLink('https://b.com')).rejects.toThrow('presses')
    expect(onOpenLink.mock.calls).toEqual([['https://a.com/']])
  })

  it('a refused address uses no press up', async () => {
    const onOpenLink = vi.fn()
    const { presses, requests } = setup({ onOpenLink })
    presses.press()
    await expect(requests.openLink('javascript:1')).rejects.toBeInstanceOf(Refused)
    await requests.openLink('https://a.com')
    expect(onOpenLink).toHaveBeenCalledOnce()
  })
})

describe('drafts', () => {
  it('are text alone, capped, with nothing unseen in it', () => {
    expect(draftText([{ type: 'text', text: 'Open ' }, { type: 'text', text: 'this\r\none' }])).toBe('Open \nthis\none')
    expect(draftText([{ type: 'text', text: 'a\u0000\u001b[31m\u202eb\tc' }])).toBe('a[31mb\tc')
    for (const content of [undefined, 'x', [], [{ type: 'text' }], [{ type: 'text', text: ' \n' }], [{ type: 'image', data: 'x' }], [{ type: 'text', text: 'a' }, { type: 'resource_link', uri: 'x' }], [null], [{ type: 'text', text: 'x'.repeat(LIMITS.draftSize + 1) }]]) {
      expect(draftText(content)).toBeUndefined()
    }
  })

  it("need a press, shared with links, and the user's role", async () => {
    const onDraft = vi.fn()
    const { presses, requests } = setup({ onDraft, onOpenLink: vi.fn() })
    const text = [{ type: 'text', text: 'hello' }]
    await expect(requests.draft('user', text)).rejects.toBeInstanceOf(Refused)
    presses.press()
    await expect(requests.draft('assistant', text)).rejects.toBeInstanceOf(Refused)
    await requests.draft('user', text)
    await expect(requests.openLink('https://a.com')).rejects.toBeInstanceOf(Refused)
    expect(onDraft.mock.calls).toEqual([['hello']])
  })
})

describe('tool calls', () => {
  const result = { content: [] }

  it('reach only the tools of this server that a page may call', async () => {
    const onCallTool = vi.fn(async () => result)
    const { requests } = setup({ onCallTool })
    expect(await requests.callTool('both', undefined)).toBe(result)
    await requests.callTool('page', { a: 1 })
    for (const name of ['agent', 'none', 'elsewhere', 'mcp__other__tool', '__proto__', '']) await expect(requests.callTool(name, {}), name).rejects.toThrow('not available')
    expect(onCallTool.mock.calls).toEqual([[{ name: 'both', arguments: {} }], [{ name: 'page', arguments: { a: 1 } }]])
  })

  it('are refused where the chat answers none', async () => {
    await expect(setup({}).requests.callTool('both', {})).rejects.toBeInstanceOf(Refused)
  })

  it('are limited in number, at a time and over time', async () => {
    const waiting: (() => void)[] = []
    const { requests, clock } = setup({ onCallTool: () => new Promise((resolve) => waiting.push(() => resolve(result))) })
    const open = Array.from({ length: LIMITS.callsOpen }, () => requests.callTool('both', {}))
    await expect(requests.callTool('both', {})).rejects.toThrow('Too many')
    for (const answer of waiting.splice(0)) answer()
    await Promise.all(open)
    const run = async () => {
      const call = requests.callTool('both', {})
      waiting.pop()?.()
      return call.then(() => true, () => false)
    }
    let done = 0
    while (await run()) done++
    expect(done).toBe(LIMITS.callBurst - LIMITS.callsOpen)
    clock.now += 1000
    for (let i = 0; i < LIMITS.callRate; i++) expect(await run()).toBe(true)
    expect(await run()).toBe(false)
  })

  it("never tell the page why one failed: it may name the user's files", async () => {
    const { requests } = setup({ onCallTool: () => Promise.reject(new Error('ENOENT /Users/ada/.config')) })
    await expect(requests.callTool('both', {})).rejects.toThrow(/^The tool call failed\.$/)
  })
})

describe('resources', () => {
  it('are ui:// alone', async () => {
    const onReadResource = vi.fn(async () => ({ contents: [] }))
    const { requests } = setup({ onReadResource })
    await requests.readResource('ui://mobbin/other.html')
    for (const uri of ['file:///etc/passwd', 'https://a.com', 'UI://x y', 'ui://', 'postgres://x', '']) await expect(requests.readResource(uri), uri).rejects.toBeInstanceOf(Refused)
    expect(onReadResource).toHaveBeenCalledOnce()
    await expect(setup({}).requests.readResource('ui://a')).rejects.toBeInstanceOf(Refused)
  })
})

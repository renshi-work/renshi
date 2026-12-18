import { describe, expect, it } from 'vitest'
import { ExtensionUiMarker, findExtensionUi, sheetRules, SHOT_ATTRIBUTE, WALL_ATTRIBUTE, withoutExtensionUi, type ShotPage } from './walls-dom'

const VAULT = 'a'.repeat(32)
const DARK = 'b'.repeat(32)
const at = (id: string, file: string) => `chrome-extension://${id}/${file}`

/** A login page: Fake Vault's icon in a closed shadow root, its menu iframe, Dark's style in a shadow root, a site frame. */
function loginPage(marked = new Map<number, string>()) {
  const attrs = (id: number, list: string[]) => (marked.has(id) ? [...list, marked.get(id)!, ''] : list)
  return {
    nodeId: 1,
    backendNodeId: 100,
    nodeName: '#document',
    children: [
      {
        nodeId: 2,
        nodeName: 'BODY',
        attributes: [],
        children: [
          { nodeId: 3, nodeName: 'INPUT', attributes: ['id', 'username'] },
          { nodeId: 4, nodeName: 'DIV', attributes: attrs(4, ['data-fakevault-icon', '']), shadowRoots: [{ nodeId: 5, nodeName: '#document-fragment', children: [{ nodeId: 6, nodeName: 'IMG', attributes: ['src', at(VAULT, 'icon.svg')] }] }] },
          { nodeId: 7, nodeName: 'IFRAME', attributes: attrs(7, ['src', at(VAULT, 'menu.html')]), frameId: 'menu' },
          { nodeId: 8, nodeName: 'DARK-HOST', attributes: attrs(8, []), shadowRoots: [{ nodeId: 9, nodeName: '#document-fragment', children: [{ nodeId: 10, nodeName: 'STYLE', children: [{ nodeId: 11, nodeType: 3, nodeName: '#text', nodeValue: `.x { background: url(${at(DARK, 'bg.png')}) }` }] }] }] },
          { nodeId: 12, nodeName: 'IFRAME', attributes: ['src', 'https://pay.test/'], frameId: 'pay', contentDocument: { nodeId: 13, backendNodeId: 130, nodeName: '#document', children: [{ nodeId: 14, nodeName: 'SPAN', attributes: attrs(14, ['style', `background:url(${at(VAULT, 'i.png')})`]) }] } }
        ]
      }
    ]
  }
}

describe('the DOM wall', () => {
  it("finds the outermost host of what an extension drew, closed shadow roots and frames' documents included", () => {
    const found = findExtensionUi(loginPage(), new Set([VAULT]), WALL_ATTRIBUTE, 'main')
    expect([...found.hosts].sort((a, b) => a - b)).toEqual([4, 7, 14])
    expect([...found.documents]).toEqual([
      ['main', 100],
      ['pay', 130]
    ])
    expect([...findExtensionUi(loginPage(), null, WALL_ATTRIBUTE, 'main').hosts].sort((a, b) => a - b)).toEqual([4, 7, 8, 14])
    expect([...findExtensionUi(loginPage(new Map([[4, WALL_ATTRIBUTE]])), new Set([VAULT]), WALL_ATTRIBUTE, 'main').marked]).toEqual([4])
  })

  it("hides the wall's marks and the walled extensions' frames by address; a screenshot's only its marks, in place", () => {
    const wall = sheetRules({ attribute: WALL_ATTRIBUTE, ids: new Set([VAULT]), how: 'none' })
    expect(wall).toContain(`[${WALL_ATTRIBUTE}]`)
    expect(wall).toContain(`iframe[src^="${at(VAULT, '')}"]`)
    expect(wall).toContain('display: none !important')
    expect(sheetRules({ attribute: SHOT_ATTRIBUTE, ids: null, how: 'invisible' })).toBe(`[${SHOT_ATTRIBUTE}] { visibility: hidden !important }`)
  })

  /** A tab whose debugger answers from a DOM that follows the attributes set and removed. */
  function fakePage(extensions = 1) {
    const log: string[] = []
    const marked = new Map<number, string>()
    let attached = false
    const page: ShotPage = {
      isDestroyed: () => false,
      session: { extensions: { getAllExtensions: () => Array.from({ length: extensions }) } },
      debugger: {
        isAttached: () => attached,
        attach: () => void (attached = true),
        detach: () => void (attached = false),
        sendCommand: (async (method: string, params: Record<string, unknown> = {}, sessionId?: string) => {
          log.push(`${method}${sessionId ? ` @${sessionId}` : ''}${params.nodeId ? ` ${params.nodeId} ${params.name}` : ''}`)
          if (method === 'Target.getTargetInfo') return { targetInfo: { targetId: 'main' } }
          if (method === 'Target.attachToTarget') return { sessionId: 'walls' }
          if (method === 'DOM.getDocument') return { root: loginPage(marked) }
          if (method === 'DOM.setAttributeValue') marked.set(params.nodeId as number, params.name as string)
          if (method === 'DOM.removeAttribute') marked.delete(params.nodeId as number)
          if (method === 'Page.createIsolatedWorld') return { executionContextId: 5 }
          return {}
        }) as never,
        on: (() => {}) as never,
        removeListener: (() => {}) as never
      }
    }
    return { page, log, marked }
  }

  it('marks on a session of its own, once, and takes its marks off when closed', async () => {
    const { page, log, marked } = fakePage()
    const marker = new ExtensionUiMarker(page, { attribute: WALL_ATTRIBUTE, ids: new Set([VAULT]), how: 'none' })
    await marker.scan()
    expect([...marked.keys()].sort((a, b) => a - b)).toEqual([4, 7, 14])
    expect(log.filter((l) => l.startsWith('DOM.') || l.startsWith('Page.') || l.startsWith('Runtime.')).every((l) => l.includes('@walls'))).toBe(true)
    expect(log.filter((l) => l.startsWith('Page.createIsolatedWorld'))).toHaveLength(2)
    const before = log.length
    await marker.scan()
    expect(log.slice(before).filter((l) => l.startsWith('DOM.setAttributeValue'))).toEqual([])
    // Dark becomes walled too, Fake Vault not: its marks come off.
    await marker.setIds(new Set([DARK]))
    await marker.scan()
    expect([...marked.keys()]).toEqual([8])
    await marker.close()
    expect([...marked.keys()]).toEqual([])
    expect(log.at(-1)).toBe('Target.detachFromTarget')
  })

  it("leaves a screenshot alone on an identity without extensions, else hides every extension's drawing for it", async () => {
    const none = fakePage(0)
    expect(await withoutExtensionUi(none.page, async () => 'png')).toBe('png')
    expect(none.log).toEqual([])
    const { page, log, marked } = fakePage()
    let during: number[] = []
    expect(await withoutExtensionUi(page, async () => ((during = [...marked.keys()].sort((a, b) => a - b)), 'png'))).toBe('png')
    expect(during).toEqual([4, 7, 8, 14])
    await new Promise((r) => setTimeout(r, 10))
    expect(marked.size).toBe(0)
    expect(log.filter((l) => l.startsWith('DOM.setAttributeValue')).every((l) => l.endsWith(SHOT_ATTRIBUTE))).toBe(true)
  })
})

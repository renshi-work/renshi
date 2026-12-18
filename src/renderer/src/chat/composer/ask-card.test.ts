import '@/test-window-api'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ChatId } from '../../../../shared/core/ids'
import type { PermissionRequest } from '../../../../shared/core/transcript'
import { EXTENSION_ASK_ANSWERS, type ExtensionAsk } from '../../../../features/browsers/shared'

// The overlay store has no server side, which this static rendering asks for.
vi.mock('@/hooks/use-overlay-open', () => ({ useOverlayOpen: () => false, useOverlayHold: () => {} }))

const { AskCard } = await import('./AskCard')
const { permissionDetail } = await import('./permissions')

const RD = 'fmkadmapgofadopljbjfkapdkoienihi'
const OP = 'aeblfdkhhhdcdjpifhhbdiojplfjncoa'

function request(input: ExtensionAsk, question: string, labels: readonly string[]): PermissionRequest {
  return {
    id: 'r1',
    sessionId: 's1',
    chatId: 'c1' as ChatId,
    toolName: 'mcp__qa__request_browser_extension',
    input,
    canAlwaysAllow: false,
    questions: [{ question, options: labels.map((label) => ({ label })), freeform: false }]
  }
}

const add = request(
  {
    extensionAsk: true,
    kind: 'add',
    identity: { id: 'work', name: 'Work' },
    extension: { id: RD, name: 'React DevTools', version: '7.0.1' },
    can: ['Read and change your data on every site you open in Work'],
    gaps: [{ what: 'Its panel in DevTools.', why: 'Renshi’s DevTools load no extension.' }]
  },
  'Add React DevTools to Work?',
  [EXTENSION_ASK_ANSWERS.add.no, EXTENSION_ASK_ANSWERS.add.mine, EXTENSION_ASK_ANSWERS.add.agents]
)

const access = request(
  {
    extensionAsk: true,
    kind: 'agents',
    identity: { id: 'work', name: 'Work' },
    extension: { id: OP, name: '1Password' },
    can: ['While 1Password is unlocked, an agent that controls a Work browser can have it fill your logins.'],
    warning: { title: 'An agent could sign in with your passwords', body: '' }
  },
  'Let agents use 1Password in Work?',
  [EXTENSION_ASK_ANSWERS.agents.no, EXTENSION_ASK_ANSWERS.agents.yes]
)

const card = (r: PermissionRequest) =>
  renderToStaticMarkup(
    createElement(AskCard, { requests: [r], takeFocus: false, active: true, scope: { current: null }, onRespond: () => {}, onAnswer: () => {}, onLeave: () => {} })
  )
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => text(m[1]).trim())

describe('AskCard with an agent’s ask about an extension', () => {
  it('draws 5f: the identity, what it can do, what does not work, the three answers with the agent’s choice last', () => {
    const html = card(add)
    expect(text(html)).toContain('Add React DevTools to Work?')
    expect(text(html)).toContain('The agent asks to add an extension on Work')
    expect(text(html)).toContain('7.0.1, from the Chrome Web Store')
    expect(text(html)).toContain('It can Read and change your data on every site you open in Work')
    expect(text(html)).toContain('Doesn’t work in Renshi Its panel in DevTools. Renshi’s DevTools load no extension.')
    expect(buttons(html)).toEqual(['Don’t add Esc', 'Add for me only', 'Add and let agents use it'])
    // Never the generic questions' list nor a typed answer.
    expect(html).not.toContain('Something else')
    // The focus, so ↵, is on the refusal: no stray Enter adds or grants anything.
    expect(html).toMatch(/data-ask-default[^>]*>Don’t add/)
    expect(html.match(/data-ask-default/g)).toHaveLength(1)
  })

  it('draws 5g: the warning of the switch and the two answers', () => {
    const html = card(access)
    expect(text(html)).toContain('The agent asks to use an extension on Work')
    expect(text(html)).toContain('Agents can’t use it today.')
    expect(html).toContain('role="note"')
    expect(text(html)).toContain('An agent could sign in with your passwords')
    expect(text(html)).toContain('For every chat, until you turn it off in Settings.')
    expect(buttons(html)).toEqual(['Don’t allow Esc', 'Let agents use it'])
    expect(html).toMatch(/data-ask-default[^>]*>Don’t allow/)
  })

  it('reads in one line where a request is summed up', () => {
    expect(permissionDetail(access)).toMatchObject({
      summary: 'let agents use 1Password on Work',
      argsLine:
        'Let agents use 1Password in Work? An agent could sign in with your passwords While 1Password is unlocked, an agent that controls a Work browser can have it fill your logins.'
    })
  })
})

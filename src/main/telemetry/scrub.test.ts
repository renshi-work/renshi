import { describe, expect, it } from 'vitest'
import type { Event } from '@sentry/electron/main'
import { keptBreadcrumb, scrubEvent, scrubSpan } from './scrub'

describe('keptBreadcrumb', () => {
  it('keeps Electron events without the URL of the page', () => {
    const crumb = { category: 'electron', message: 'renderer.dom-ready', type: 'ui', data: { id: 2, url: 'https://client.example.com/admin' } }
    expect(keptBreadcrumb(crumb)).toEqual({ category: 'electron', message: 'renderer.dom-ready', type: 'ui' })
  })

  it('keeps child processes without their path', () => {
    const crumb = { category: 'child_process', message: "Child process exited with code '128'", data: { spawnfile: '/Users/ana/.local/bin/claude' } }
    expect(keptBreadcrumb(crumb)).toEqual({ category: 'child_process', message: "Child process exited with code '128'" })
  })

  it('drops console lines, requests, clicks and navigation', () => {
    for (const category of ['console', 'http', 'fetch', 'xhr', 'electron.net', 'navigation', 'ui.click', 'ui.input', 'sentry.event', undefined])
      expect(keptBreadcrumb({ category, message: 'https://client.example.com /Users/ana' })).toBeNull()
  })
})

describe('scrubEvent', () => {
  it('scrubs the breadcrumbs, the timezone and the boot time, and keeps the rest', () => {
    const event: Event = {
      type: 'feedback',
      breadcrumbs: [
        { category: 'electron', message: 'window.show', data: { url: 'file:///Users/ana/secret.html' } },
        { category: 'ui.click', message: 'button#feedback-log' }
      ],
      contexts: {
        culture: { locale: 'en-US', timezone: 'Europe/Brussels' },
        device: { arch: 'arm64', boot_time: '2026-12-12T09:17:56.567Z' },
        os: { name: 'macOS', version: '27.2.1' }
      }
    }
    expect(scrubEvent(event)).toEqual({
      type: 'feedback',
      breadcrumbs: [{ category: 'electron', message: 'window.show' }],
      contexts: { culture: { locale: 'en-US' }, device: { arch: 'arm64' }, os: { name: 'macOS', version: '27.2.1' } }
    })
  })

  it('takes an event with none of them', () => {
    expect(scrubEvent({ message: 'hi' })).toEqual({ message: 'hi' })
  })
})

describe('scrubSpan', () => {
  it('takes the timezone and the boot time off a span, and keeps the rest', () => {
    const span = { name: 'feedback conversation', attributes: { 'culture.timezone': 'Europe/Brussels', 'device.boot_time': '2026-12-12T09:17:56Z', 'culture.locale': 'en-US', 'gen_ai.conversation.id': 'fb_1' } }
    expect(scrubSpan(span).attributes).toEqual({ 'culture.locale': 'en-US', 'gen_ai.conversation.id': 'fb_1' })
  })
})

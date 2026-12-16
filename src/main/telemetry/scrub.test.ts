import { describe, expect, it } from 'vitest'
import type { ErrorEvent, Event } from '@sentry/electron/main'
import { keptBreadcrumb, scrubCrash, scrubEvent, scrubSpan, scrubText } from './scrub'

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

const ROOTS = [
  { path: '/Users/ana', as: '~' },
  { path: '/Users/ana/work/Acme shop', as: '<project>' },
  { path: '/Applications/Renshi.app/Contents/Resources/app.asar', as: '<app>' }
]

describe('scrubText', () => {
  const cases: [string, string, string][] = [
    ['the home folder', "ENOENT: no such file, open '/Users/ana/Clients/Acme/plan.md'", "ENOENT: no such file, open '~/…'"],
    ['a project, spaces included', 'cannot read /Users/ana/work/Acme shop/src/pay roll/a.ts', 'cannot read <project>/…'],
    ['a project alone', "spawn git in '/Users/ana/work/Acme shop' failed", "spawn git in '<project>' failed"],
    ['a folder nobody named', 'EACCES: /Volumes/Acme disk/2026/plan.md', 'EACCES: <path>'],
    ['right after a colon', 'PATH=/opt/acme/bin:/srv/acme/bin', 'PATH=<path>'],
    ['Windows paths', String.raw`open 'C:\Work\Acme\a.ts' and "\\\\nas\acme\b.ts"`, `open '<path>' and "<path>"`],
    ['Windows paths in JSON', String.raw`{"cwd":"D:\\work\\acme"}`, '{"cwd":"<path>"}'],
    ['web addresses, host included', 'GET https://admin.acme.com/users/42?token=abc failed', 'GET <url> failed'],
    ['other schemes', 'load file:///Users/ana/a.html then renshi-app://acme/x', 'load <url> then <url>'],
    ['Git remotes over ssh', "repository 'git@github.com:acme/shop.git' not found", "repository '<url>' not found"],
    ["Renshi's own files stay", 'at run (/Applications/Renshi.app/Contents/Resources/app.asar/out/main/index.js:12:3)', 'at run (<app>/out/main/index.js:12:3)'],
    ["and as Sentry's SDK names them", 'at run (app:///out/main/index.js:12:3)', 'at run (app:///out/main/index.js:12:3)'],
    ['plain words, commands and packages', 'run /compact and/or @sentry/electron (application/json), 10/12', 'run /compact and/or @sentry/electron (application/json), 10/12'],
    ['Node internals', 'node:internal/fs/promises', 'node:internal/fs/promises']
  ]
  it.each(cases)('%s', (_name, text, expected) => {
    expect(scrubText(text, ROOTS)).toBe(expected)
  })

  it('stays fast on a long text', () => {
    const started = performance.now()
    scrubText('a-b.c/'.repeat(20_000) + ' /x'.repeat(20_000) + '/'.repeat(20_000), ROOTS)
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('scrubCrash', () => {
  it('leaves no path or address in the message, stack, tags and contexts, and keeps the rest', () => {
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    const event: ErrorEvent = {
      type: undefined,
      release: 'renshi@0.7.0',
      user: { id: 'install-1', username: 'Ana' },
      tags: { 'event.process': 'renderer', cwd: '/Users/ana/work/Acme shop' },
      contexts: { electron: { crashed_url: 'https://admin.acme.com/users', details: { reason: 'crashed', exitCode: 5 } } },
      exception: {
        values: [
          {
            type: 'Error',
            value: 'open /Users/ana/work/Acme shop/a.ts',
            stacktrace: {
              frames: [
                { filename: 'app:///out/main/index.js', lineno: 12, context_line: 'ours()' },
                { filename: '/Users/ana/work/Acme shop/a.ts', lineno: 3, pre_context: ['theirs'], context_line: 'theirs()', post_context: ['theirs'] }
              ]
            }
          }
        ]
      },
      debug_meta: { images: [{ type: 'sourcemap', code_file: 'app:///out/main/index.js', debug_id: 'd1' }] },
      sdkProcessingMetadata: cyclic
    }
    expect(scrubCrash(event, {}, ROOTS)).toEqual({
      type: undefined,
      release: 'renshi@0.7.0',
      user: { id: 'install-1', username: 'Ana' },
      tags: { 'event.process': 'renderer', cwd: '<project>' },
      contexts: { electron: { crashed_url: '<url>', details: { reason: 'crashed', exitCode: 5 } } },
      exception: {
        values: [
          {
            type: 'Error',
            value: 'open <project>/…',
            stacktrace: {
              frames: [
                { filename: 'app:///out/main/index.js', lineno: 12, context_line: 'ours()' },
                { filename: '<project>/…', lineno: 3 }
              ]
            }
          }
        ]
      },
      debug_meta: { images: [{ type: 'sourcemap', code_file: 'app:///out/main/index.js', debug_id: 'd1' }] },
      sdkProcessingMetadata: cyclic
    })
  })

  it('takes the memory dump off a native crash, and says which process ended and why', () => {
    const hint = { attachments: [{ filename: 'a.dmp', data: 'ANTHROPIC_API_KEY=sk-1', attachmentType: 'event.minidump' as const }] }
    const event: ErrorEvent = { type: undefined, platform: 'native', tags: { 'event.process': 'renderer', 'exit.reason': 'crashed' } }
    expect(scrubCrash(event, hint, ROOTS).message).toBe('Crash: renderer process (crashed)')
    expect(hint.attachments).toEqual([])
  })
})

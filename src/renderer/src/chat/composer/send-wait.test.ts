import { describe, expect, it } from 'vitest'
import type { Download } from '../../../../features/downloads/shared'
import type { BrowserId } from '../../../../shared/core/ids'
import { sendWait } from './send-wait'

const MB = 1024 * 1024
const download = (over: Partial<Download>): Download => ({
  kind: 'download',
  id: 'd1',
  dir: '/staged/downloads/d1',
  createdAt: 0,
  file: 'invoice-2291.pdf',
  mimeType: 'application/pdf',
  totalBytes: 4 * MB,
  receivedBytes: 1.2 * MB,
  state: 'progressing',
  url: 'https://mail.example/invoice.pdf',
  page: { url: '', title: '' },
  byAgent: false,
  browser: 'b1' as BrowserId,
  ...over
})
const names = (id: BrowserId) => (id === 'b1' ? 'Tidemail' : undefined)

describe("a draft's Send waiting for its downloads", () => {
  it('names the browser, how far it is, and which download Cancel download stops', () => {
    expect(sendWait([download({})], names)).toEqual({ text: 'Send waits for Tidemail’s download', bytes: { receivedBytes: 1.2 * MB, totalBytes: 4 * MB }, downloads: ['d1'] })
  })

  it('waits for nothing once each one ended', () => {
    expect(sendWait([download({ state: 'completed' }), download({ state: 'interrupted' })], names)).toBeNull()
  })

  it('counts several together, and one size unknown leaves the whole unknown', () => {
    expect(sendWait([download({}), download({ id: 'd2', browser: 'b2' as BrowserId })], names)).toMatchObject({
      text: 'Send waits for 2 downloads',
      bytes: { receivedBytes: 2.4 * MB, totalBytes: 8 * MB },
      downloads: ['d1', 'd2']
    })
    expect(sendWait([download({ totalBytes: 0 }), download({ id: 'd2' })], names)?.bytes).toEqual({ receivedBytes: 2.4 * MB, totalBytes: 0 })
  })

  it('a browser closed since, or a download from before browsers were named, waits as "a download"', () => {
    expect(sendWait([download({ browser: 'gone' as BrowserId })], names)?.text).toBe('Send waits for a download')
    expect(sendWait([download({ browser: undefined })], names)?.text).toBe('Send waits for a download')
  })
})

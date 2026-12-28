import { describe, expect, it } from 'vitest'
import type { Download } from '../../../../features/downloads/shared'
import type { BrowserId } from '../../../../shared/core/ids'
import { sendWait, waitAmount } from './send-wait'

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
  it("names the browser and counts in the total's unit", () => {
    expect(sendWait([download({})], names)).toEqual({ text: 'Send waits for Tidemail’s download', amount: '1.2 of 4.0 MB', value: 30 })
    expect(waitAmount(900 * 1024, 4 * MB)).toBe('0.9 of 4.0 MB')
    expect(waitAmount(512, 2048)).toBe('0.5 of 2.0 KB')
  })

  it('waits for nothing once each one ended', () => {
    expect(sendWait([download({ state: 'completed' }), download({ state: 'interrupted' })], names)).toBeNull()
  })

  it('counts several together, and a size unknown leaves the bar without a value', () => {
    expect(sendWait([download({}), download({ id: 'd2', browser: 'b2' as BrowserId })], names)).toMatchObject({ text: 'Send waits for 2 downloads', amount: '2.4 of 8.0 MB' })
    expect(sendWait([download({ totalBytes: 0 })], names)).toMatchObject({ amount: '1.2 MB', value: null })
  })

  it('a browser closed since, or a download from before browsers were named, waits as "a download"', () => {
    expect(sendWait([download({ browser: 'gone' as BrowserId })], names)?.text).toBe('Send waits for a download')
    expect(sendWait([download({ browser: undefined })], names)?.text).toBe('Send waits for a download')
  })
})

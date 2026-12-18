import { describe, expect, it } from 'vitest'
import type { WebContents } from 'electron'
import { agentTabs } from './playwright'

const tab = (url: string) => ({ getURL: () => url }) as unknown as WebContents

describe('agentTabs', () => {
  it("leaves out a tab showing an extension's page, in tab order", () => {
    const tabs = [tab('https://a.test/'), tab('chrome-extension://abcdefghijklmnopabcdefghijklmnop/welcome.html'), tab('about:blank'), tab('https://b.test/')]
    expect(agentTabs({ tabs: () => tabs }).map((wc) => wc.getURL())).toEqual(['https://a.test/', 'about:blank', 'https://b.test/'])
  })
})

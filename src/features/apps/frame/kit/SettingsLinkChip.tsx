import type { ReactNode } from 'react'
import { settingsLink, type SettingsLink } from '../../../../shared/core/settings-links'
import { FrameLinkChip } from './LinkChip'

/**
 * `SettingsLinkChip` in the app's frame (main/frame-bundle.ts swaps it in): the page has no settings to read or write,
 * so Renshi draws the chip's look and opens it (a variable's value is entered in Renshi's own dialog, over the page).
 */
export function SettingsLinkChip({ link, children }: { link: SettingsLink; children: ReactNode }) {
  return <FrameLinkChip href={settingsLink(link)}>{children}</FrameLinkChip>
}

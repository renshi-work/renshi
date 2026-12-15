import { useEffect, useState } from 'react'
import { appKey, parsePreviewTabLink } from '../../shared'
import type { FrameLinkState } from '../../shared/frame'
import { parseSettingsLink } from '../../../../shared/core/settings-links'
import { usePreviewNotifications } from '../../../notifications/renderer'
import { useSettings } from '@/hooks/use-settings'
import { useArtifactReveal } from '@/lib/artifact-reveal'
import type { VariableLink } from '@/settings/asked-variables'
import { settingsLinkLook } from '@/settings/SettingsLinkChip'
import { useSettingsLinkTarget } from '@/settings/settings-link-context'
import { VariablesDialog } from '@/settings/VariablesDialog'
import { requestPreviewTab } from '../install/preview-tab-requests'

/**
 * The `renshi://` links an app's page shows in its frame (frame/kit/link-states.ts), worked out here as Renshi's own chips
 * would be where the page is: a settings link opens Settings from a session, a preview's tab link reveals it. Outside a
 * session their state is null, and the page shows their words. `send` takes each state as it changes.
 */
export function FrameLinkStates({ hrefs, send }: { hrefs: string[]; send: (href: string, state: FrameLinkState | null) => void }) {
  return hrefs.map((href) =>
    parsePreviewTabLink(href) ? <PreviewLinkState key={href} href={href} send={send} /> : <SettingsLinkState key={href} href={href} send={send} />
  )
}

function useSend(href: string, state: FrameLinkState | null, send: (href: string, state: FrameLinkState | null) => void) {
  const json = JSON.stringify(state)
  useEffect(() => {
    send(href, JSON.parse(json) as FrameLinkState | null)
  }, [href, json, send])
}

function SettingsLinkState({ href, send }: { href: string; send: (href: string, state: FrameLinkState | null) => void }) {
  const target = useSettingsLinkTarget()
  const settings = useSettings()
  const link = parseSettingsLink(href)
  const look = target && link ? settingsLinkLook(link, settings, target.project) : null
  const state: FrameLinkState | null = !look
    ? null
    : look.kind === 'variable'
      ? { kind: 'settings', variable: { key: look.key, set: look.set } }
      : { kind: 'settings', ...(look.label !== undefined && { label: look.label }) }
  useSend(href, state, send)
  return null
}

function PreviewLinkState({ href, send }: { href: string; send: (href: string, state: FrameLinkState | null) => void }) {
  const reveal = useArtifactReveal()
  const link = parsePreviewTabLink(href)
  const holder = reveal && link ? appKey({ kind: 'artifact', sessionId: reveal.sessionId, artifactId: link.artifactId }) : ''
  const { items, app } = usePreviewNotifications(holder)
  useSend(href, reveal && link ? { kind: 'preview', ...(app && { count: items.length }) } : null, send)
  return null
}

/** What pressing a link's chip in the page opens (a variable's: its value's `dialog`, over the page's pane). */
export function useOpenFrameLink(): { open(href: string): void; dialog: React.ReactNode } {
  const target = useSettingsLinkTarget()
  const reveal = useArtifactReveal()
  const settings = useSettings()
  const [variable, setVariable] = useState<{ link: VariableLink; open: boolean; n: number } | null>(null)
  const open = (href: string) => {
    const preview = parsePreviewTabLink(href)
    if (preview) {
      if (!reveal) return
      requestPreviewTab(preview.artifactId, preview.tab)
      reveal.reveal(preview.artifactId)
      return
    }
    const link = parseSettingsLink(href)
    const look = target && link && settingsLinkLook(link, settings, target.project)
    if (!target || !look) return
    if (look.kind === 'variable') setVariable((before) => ({ link: { kind: 'variable', key: look.key, scope: look.scope }, open: true, n: (before?.n ?? 0) + 1 }))
    else target.openSettings(look.page, look.row)
  }
  const dialog =
    variable && target ? (
      <VariablesDialog
        key={variable.n}
        open={variable.open}
        onClose={() => setVariable((before) => before && { ...before, open: false })}
        project={target.project}
        variables={[variable.link]}
        clicked={variable.link}
      />
    ) : null
  return { open, dialog }
}

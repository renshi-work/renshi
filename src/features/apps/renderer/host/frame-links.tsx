import { useEffect, useRef, useState } from 'react'
import { appKey, parsePreviewTabLink } from '../../shared'
import type { FrameLinkState } from '../../shared/frame'
import type { Rect } from '../../frame/geometry'
import { parseSettingsLink } from '../../../../shared/core/settings-links'
import { usePreviewNotifications } from '../../../notifications/renderer'
import { useSettings } from '@/hooks/use-settings'
import { useArtifactReveal } from '@/lib/artifact-reveal'
import { settingsLinkLook, VariableChipButton } from '@/settings/SettingsLinkChip'
import { useSettingsLinkTarget } from '@/settings/settings-link-context'
import { VariableValuePopover } from '@/settings/VariableValuePopover'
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

/** What pressing a link's chip in the page opens. */
export function useOpenFrameLink(): { open(href: string, at: Rect): void; popover: React.ReactNode } {
  const target = useSettingsLinkTarget()
  const reveal = useArtifactReveal()
  const settings = useSettings()
  const [variable, setVariable] = useState<{ href: string; at: Rect; n: number } | null>(null)
  const open = (href: string, at: Rect) => {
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
    if (look.kind === 'variable') setVariable((before) => ({ href, at, n: (before?.n ?? 0) + 1 }))
    else target.openSettings(look.page, look.row)
  }
  const link = variable && parseSettingsLink(variable.href)
  const look = target && link ? settingsLinkLook(link, settings, target.project) : null
  const popover =
    variable && target && look?.kind === 'variable' ? (
      <VariableAt key={variable.n} at={variable.at}>
        {(trigger) => (
          <VariableValuePopover
            project={target.project}
            variable={look.key}
            scope={look.scope}
            description={look.description}
            set={look.set}
            onOpenSettings={() => target.openSettings(look.page, look.row)}
          >
            {trigger}
          </VariableValuePopover>
        )}
      </VariableAt>
    ) : null
  return { open, popover }
}

/**
 * A variable's value field, as its chip in Renshi opens it: the chip is in the page's frame, so an unseen copy of it at the
 * same place in the window anchors the popover, and opens it.
 */
function VariableAt({ at, children }: { at: Rect; children: (trigger: React.ReactElement) => React.ReactNode }) {
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => trigger.current?.click(), [])
  return children(
    <VariableChipButton
      ref={trigger}
      name=""
      set
      tabIndex={-1}
      aria-hidden
      className="pointer-events-none fixed opacity-0"
      style={{ left: at.x, top: at.y, width: at.width, height: at.height }}
    />
  )
}

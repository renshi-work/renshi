import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BanIcon, MessagesSquareIcon, UndoIcon } from 'lucide-react'
import type { BrowserId, ChatId } from '../../../../shared/core/ids'
import { Button } from '@renshi/design/components/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@renshi/design/components/context-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { Spinner } from '@renshi/design/components/spinner'
import { ToolbarButton } from '@/components/ToolbarButton'
import { useOverlayOpen } from '@/hooks/use-overlay-open'
import { report } from '@/lib/report'
import type { BrowserExtensionsState, ExtensionId, PreparedExtension, ToolbarExtension } from '../../shared'
import { browserExtensionsClient } from '../client'
import type { OpenInIdentities } from './ExtensionRows'
import { ExtensionIcon } from './ExtensionIcon'
import { ExtensionItems, type ExtensionActions } from './ExtensionIconMenu'
import { ExtensionsMenu, ExtensionsSubmenu } from './ExtensionsMenu'
import { extensionLabel, extensionsMenuRows, toolbarExtensions, type AddingExtension } from './toolbar-extensions'

/** The chat that controls the browser, as the hidden icons and the menu name it. */
export interface ControllingChat {
  id: ChatId
  slot: number
}

/** What a browser's panel needs about its identity's extensions (given by `useWorkspaceBrowsers`). */
export interface PanelExtensions {
  /** Its identity; null for a Private browser, which has none (its ⋯ says why, 6a). */
  identity: { id: string; name: string } | null
  /** The chat that controls it, when one does. */
  driver?: ControllingChat
  onTakeBack: () => void
  onShowChat: (chatId: ChatId) => void
  /** Settings → Browser → the identity's page, its Extensions (4a). */
  onManage: () => void
  /** "Remove from ‹identity›…": asked inside the workspace (4j). */
  onRemove: (extension: { id: ExtensionId; name: string }) => void
  /** An extension read again (Try again) asks its question inside the workspace (2b). */
  onConsent: (prepared: PreparedExtension) => void
  /** Where the Private store's row opens the page (6b). */
  openIn: OpenInIdentities
}

/** Opens an extension's popup under its icon: the pinned one, else the puzzle (CSS px of the window). */
export function openExtensionPopup(toolbar: HTMLElement | null, browserId: BrowserId, item: { id: ExtensionId; name: string }) {
  const anchor =
    toolbar?.querySelector<HTMLElement>(`[data-extension-id="${item.id}"]`) ?? toolbar?.querySelector<HTMLElement>('[data-extensions-anchor]')
  if (!anchor) return
  const r = anchor.getBoundingClientRect()
  report(browserExtensionsClient.openPopup(browserId, item.id, { x: r.left, y: r.top, width: r.width, height: r.height }), `Could not open ${item.name}`)
}

/**
 * The toolbar's extensions (1a–1d, 2c, 5a, 5b): the pinned icons after the address bar (the extension's badge; pressed
 * while its popup is open; grey with a mark when hidden from a chat's browser, a click saying why), a turning place
 * while one is added, then the puzzle. A right-click on an icon gives its menu at the pointer. Nothing here sets
 * whether agents can use one: that is Settings' only.
 */
export function ToolbarExtensions({
  identity,
  state,
  compact,
  folded,
  adding,
  driver,
  actions,
  onStore,
  onTakeBack,
  onShowChat
}: {
  identity: string
  state: BrowserExtensionsState | undefined
  /** Narrow: the pinned icons fold into the puzzle. */
  compact: boolean
  /** The narrowest: the puzzle folds into ⋯ too (`MoreMenuExtensions`), nothing shows here. */
  folded?: boolean
  adding?: AddingExtension
  driver?: ControllingChat
  actions: ExtensionActions
  onStore: () => void
  onTakeBack: () => void
  onShowChat: (chatId: ChatId) => void
}) {
  const view = toolbarExtensions(state, { compact, adding })
  const chat = driver ? `Chat ${driver.slot}` : 'A chat'
  const [hiddenOpen, setHiddenOpen] = useState<ExtensionId | null>(null)
  if (!view.puzzle || folded) return null
  return (
    <div className="ml-1 flex items-center gap-0.5">
      {view.pinned.map((item) =>
        item.hidden ? (
          <Popover key={item.id} open={hiddenOpen === item.id} onOpenChange={(open) => setHiddenOpen(open ? item.id : null)}>
            <IconMenu item={item} identity={identity} actions={actions}>
              <PopoverAnchor asChild>
                <ToolbarButton
                  data-focus-part="extension"
                  data-extension-id={item.id}
                  variant={hiddenOpen === item.id ? 'secondary' : 'ghost'}
                  aria-label={extensionLabel(item)}
                  aria-haspopup="dialog"
                  className="relative"
                  onClick={() => setHiddenOpen((open) => (open === item.id ? null : item.id))}
                >
                  <ExtensionIcon icon={item.icon} off />
                  <span aria-hidden className="absolute right-px bottom-px flex size-3.5 items-center justify-center rounded-full bg-background text-muted-foreground ring-1 ring-border">
                    <BanIcon className="size-2.5" strokeWidth={2.6} />
                  </span>
                </ToolbarButton>
              </PopoverAnchor>
            </IconMenu>
            <PopoverContent align="center" className="flex w-78 flex-col gap-3">
              <div className="flex items-start gap-2">
                <ExtensionIcon icon={item.icon} off className="mt-0.5 size-5" />
                <h3 className="text-sm font-semibold">Hidden while {chat} controls this browser</h3>
              </div>
              <p className="text-sm text-muted-foreground">
                Agents can’t use {item.name}. Take the browser back to use it here; it still works in your other {identity} browsers.
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setHiddenOpen(null)
                    onTakeBack()
                  }}
                >
                  <UndoIcon data-icon="inline-start" />
                  Take back
                </Button>
                {driver && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setHiddenOpen(null)
                      onShowChat(driver.id)
                    }}
                  >
                    <MessagesSquareIcon data-icon="inline-start" />
                    Show chat
                  </Button>
                )}
              </div>
            </PopoverContent>
          </Popover>
        ) : (
          <IconMenu key={item.id} item={item} identity={identity} actions={actions}>
            <ToolbarButton
              data-focus-part="extension"
              data-extension-id={item.id}
              variant={state?.popup === item.id ? 'secondary' : 'ghost'}
              aria-pressed={state?.popup === item.id}
              aria-label={extensionLabel(item)}
              className="relative"
              onClick={() => actions.open(item)}
            >
              <ExtensionIcon icon={item.icon} />
              {item.badge?.text && (
                <span
                  aria-hidden
                  className="absolute right-px bottom-px flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-0.5 text-2xs font-semibold text-primary-foreground tabular-nums ring-2 ring-background"
                >
                  {item.badge.text.slice(0, 4)}
                </span>
              )}
            </ToolbarButton>
          </IconMenu>
        )
      )}
      {view.adding && (
        <span role="status" aria-label={`Adding ${view.adding.name}`} className="flex size-7 items-center justify-center text-muted-foreground">
          <Spinner />
        </span>
      )}
      <ExtensionsMenu
        identity={identity}
        rows={extensionsMenuRows(state)}
        controlled={state?.controlled ? { chat } : null}
        actions={actions}
        onStore={onStore}
        onTakeBack={onTakeBack}
      />
    </div>
  )
}

/** The puzzle folded into ⋯ in the narrowest panel: ⋯'s "Extensions" submenu, once the identity has one. */
export function MoreMenuExtensions({
  identity,
  state,
  driver,
  actions,
  onStore,
  onTakeBack,
  onClose
}: {
  identity: string
  state: BrowserExtensionsState | undefined
  driver?: ControllingChat
  actions: ExtensionActions
  onStore: () => void
  onTakeBack: () => void
  /** Closes ⋯ (a row's click opens its popup). */
  onClose: () => void
}) {
  if (!state?.items.length) return null
  const chat = driver ? `Chat ${driver.slot}` : 'A chat'
  return (
    <ExtensionsSubmenu
      identity={identity}
      rows={extensionsMenuRows(state)}
      controlled={state.controlled ? { chat } : null}
      actions={actions}
      onStore={onStore}
      onTakeBack={onTakeBack}
      onClose={onClose}
    />
  )
}

/** A pinned icon's menu at the pointer (1d). */
function IconMenu({ item, identity, actions, children }: { item: ToolbarExtension; identity: string; actions: ExtensionActions; children: ReactNode }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-60">
        <ExtensionItems menu="context" item={item} identity={identity} actions={actions} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/**
 * The extension whose popup waits for the Renshi menu it was picked in to be gone (a popup and a menu never share the
 * place: an overlay opening closes the popup), then opens.
 */
export function useDeferredPopup(open: (item: ToolbarExtension) => void) {
  const overlayOpen = useOverlayOpen()
  const waiting = useRef<ToolbarExtension | null>(null)
  const latest = useRef(open)
  useEffect(() => {
    latest.current = open
  })
  useEffect(() => {
    const item = waiting.current
    if (!item || overlayOpen) return
    waiting.current = null
    latest.current(item)
  }, [overlayOpen])
  return (item: ToolbarExtension) => {
    if (!overlayOpen) return open(item)
    waiting.current = item
  }
}

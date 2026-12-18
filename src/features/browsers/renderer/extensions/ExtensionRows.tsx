import type { ReactNode } from 'react'
import { ChevronDownIcon, CircleAlertIcon, XIcon } from 'lucide-react'
import type { BrowserId } from '../../../../shared/core/ids'
import { Button } from '@renshi/design/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { PopoverAnchor } from '@renshi/design/components/popover'
import { Progress } from '@renshi/design/components/progress'
import { Spinner } from '@renshi/design/components/spinner'
import { report } from '@/lib/report'
import { createStore, useStore } from '@/lib/store'
import { isNoProject } from '../../../../shared/core/no-project'
import type { ExtensionId } from '../../shared'
import { BrowserKindMark } from '../BrowserKindMark'
import { browserExtensionsClient } from '../client'
import { NewIdentityPopover, useNewIdentityNaming } from '../NewBrowserMenu'
import { ExtensionIcon } from './ExtensionIcon'
import {
  addedAction,
  addingBytes,
  addingOn,
  addingPercent,
  NO_EXTENSION_ROWS,
  reduceExtensionRows,
  type AddingExtension,
  type ExtensionRow,
  type ExtensionRowsEvent
} from './toolbar-extensions'

/*
 * The rows under a browser's toolbar about extensions (2c–2e, 6b), kept per browser for the launch: main's `progress`
 * and `privateStore` events land here whichever browser is on screen, so the row is there when it shows again.
 */
const rowsStore = createStore(NO_EXTENSION_ROWS, (store) => {
  const dispatch = (event: ExtensionRowsEvent) => store.set((s) => reduceExtensionRows(s, event))
  browserExtensionsClient.on('progress', (progress) => dispatch({ type: 'progress', progress }))
  browserExtensionsClient.on('privateStore', ({ browserId, url }) => dispatch({ type: 'private-store', browserId, url }))
})

const dismiss = (browserId: BrowserId) => rowsStore.set((s) => reduceExtensionRows(s, { type: 'dismiss', browserId }))

export const useExtensionRow = (browserId: BrowserId): ExtensionRow | undefined => useStore(rowsStore, (s) => s.rows[browserId])

/** The extension being added to the identity, for the toolbar's turning place (2c). */
export const useAddingOn = (identity: string | undefined): AddingExtension | undefined => useStore(rowsStore, (s) => (identity ? addingOn(s, identity) : undefined))

/** Where "Open in" of the Private store's row (6b) can take the page: the project's identities, or a new one. */
export interface OpenInIdentities {
  project: string
  identities: { id: string; name: string }[]
  /** Opens `url` in a new browser on the identity, and shows it. */
  onOpen: (identity: string, url: string) => void
}

const ROW = 'flex h-8 shrink-0 animate-in items-center gap-2 border-b bg-accent pr-2 pl-3 text-xs text-accent-foreground duration-150 fade-in slide-in-from-top-1 motion-reduce:animate-none'

/**
 * The browser's extension row, under the toolbar with its own space above the page (nothing is drawn over the native
 * view): adding (bytes, Cancel), added (the one thing to know, its next step), failed (Try again), a Private
 * browser's "Add to Chrome" (Open in ▸).
 */
export function ExtensionRows({
  browserId,
  identityName,
  iconOf,
  compact,
  openIn,
  onOpenPopup,
  onRetry
}: {
  browserId: BrowserId
  /** An identity's name by its id. */
  identityName: (id: string) => string
  /** An extension's icon, once the toolbar has it. */
  iconOf: (id: ExtensionId) => string | undefined
  compact: boolean
  openIn: OpenInIdentities
  /** Opens the extension's popup under its icon (the added row's button). */
  onOpenPopup: (id: ExtensionId) => void
  /** Try again: the extension read again from the store, then asked about as before. */
  onRetry: (row: AddingExtension) => void
}) {
  const row = useExtensionRow(browserId)
  if (!row) return null
  const close = (
    <Button variant="ghost" size="icon-xs" aria-label="Dismiss" onClick={() => dismiss(browserId)}>
      <XIcon />
    </Button>
  )
  switch (row.kind) {
    case 'adding': {
      const percent = addingPercent(row.received, row.total)
      const bytes = addingBytes(row.received, row.total)
      return (
        <div role="status" className={ROW}>
          <Spinner className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate font-medium">
            Adding {row.name} to {identityName(row.identity)}
          </span>
          {percent !== undefined && !compact && <Progress value={percent} aria-label="Downloaded" className="w-24 shrink-0" />}
          {bytes && <span className="shrink-0 text-muted-foreground tabular-nums">{bytes}</span>}
          <Button variant="ghost" size="xs" className="ml-auto" onClick={() => report(browserExtensionsClient.cancel(row.token), `Could not stop adding ${row.name}`)}>
            Cancel
          </Button>
        </div>
      )
    }
    case 'added': {
      const action = addedAction(row)
      return (
        <div role="status" className={ROW}>
          <ExtensionIcon icon={iconOf(row.id)} />
          <span className="shrink-0 font-medium">
            {row.name} added to {identityName(row.identity)}
          </span>
          {row.note && !compact && <span className="truncate text-muted-foreground">{row.note}</span>}
          <span className="ml-auto flex shrink-0 items-center gap-1">
            {action && (
              <Button
                variant="outline"
                size="xs"
                onClick={() => {
                  dismiss(browserId)
                  onOpenPopup(row.id)
                }}
              >
                {action}
              </Button>
            )}
            {close}
          </span>
        </div>
      )
    }
    case 'failed':
      return (
        <div role="alert" className={ROW}>
          <CircleAlertIcon className="size-3.5 shrink-0 text-destructive" />
          <span className="shrink-0 font-medium">Could not add {row.name}</span>
          <span className="truncate text-muted-foreground">{row.message}</span>
          <span className="ml-auto flex shrink-0 items-center gap-1">
            {row.retry && (
              <Button
                variant="outline"
                size="xs"
                onClick={() => {
                  dismiss(browserId)
                  onRetry(row)
                }}
              >
                Try again
              </Button>
            )}
            {close}
          </span>
        </div>
      )
    case 'private-store':
      return <PrivateStoreRow url={row.url} compact={compact} openIn={openIn} close={close} onOpened={() => dismiss(browserId)} />
  }
}

/** 6b: "Add to Chrome" in a Private browser. The row says why it has none and opens the same page on an identity. */
function PrivateStoreRow({ url, compact, openIn, close, onOpened }: { url: string; compact: boolean; openIn: OpenInIdentities; close: ReactNode; onOpened: () => void }) {
  const { naming, setNaming, onNewIdentity, onCloseAutoFocus } = useNewIdentityNaming()
  const open = (identity: string) => {
    onOpened()
    openIn.onOpen(identity, url)
  }
  // Identities are a project's: No project has none to add.
  const canAdd = !isNoProject(openIn.project)
  return (
    <div role="status" className={ROW}>
      <BrowserKindMark kind="private" className="text-muted-foreground" />
      <span className="shrink-0 font-medium">A Private browser has no extensions</span>
      {!compact && <span className="truncate text-muted-foreground">It keeps nothing. Add this one to an identity.</span>}
      <span className="ml-auto flex shrink-0 items-center gap-1">
        {(canAdd || openIn.identities.length > 0) && (
        <NewIdentityPopover project={openIn.project} open={naming} onOpenChange={setNaming} onOpen={({ identity }) => identity && open(identity)}>
          <DropdownMenu>
            <PopoverAnchor asChild>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="xs">
                  Open in
                  <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
            </PopoverAnchor>
            <DropdownMenuContent align="end" className="w-52" onCloseAutoFocus={onCloseAutoFocus}>
              {openIn.identities.map((identity) => (
                <DropdownMenuItem key={identity.id} onSelect={() => open(identity.id)}>
                  <BrowserKindMark kind="identity" />
                  <span className="truncate">{identity.name}</span>
                </DropdownMenuItem>
              ))}
              {canAdd && openIn.identities.length > 0 && <DropdownMenuSeparator />}
              {canAdd && <DropdownMenuItem onSelect={onNewIdentity}>New identity…</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </NewIdentityPopover>
        )}
        {close}
      </span>
    </div>
  )
}

import * as React from 'react'
import { EmbeddedContext } from '../runtime/embedded'
import { cn } from '@/lib/utils'

/**
 * An app's own row (`@renshi/ui`), right under Renshi's row: its tabs, search, filters, previous / next,
 * its actions. Optional: an app renders it at the top of its pages when it has something to put
 * there, so every app's row has the same height and edges. Never a back arrow or a refresh button:
 * Renshi's row above has them. Nothing where the page is embedded (Notifications shows its own bar).
 */
function AppToolbar({ className, ...props }: React.ComponentProps<'div'>) {
  if (React.useContext(EmbeddedContext)) return null
  return <div data-slot="app-toolbar" className={cn('flex h-10 shrink-0 items-center gap-1 border-b px-3', className)} {...props} />
}

/** Pushes what follows to the right end of the row. */
function AppToolbarSpacer({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="app-toolbar-spacer" className={cn('flex-1', className)} {...props} />
}

export { AppToolbar, AppToolbarSpacer }

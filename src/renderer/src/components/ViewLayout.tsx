import type * as React from 'react'
import { cn } from '@/lib/utils'

/**
 * The frame of an app's page (`@renshi/ui`): the app gets the whole pane, and these give it
 * Renshi's own edges, spacing and scrolling so it never sits against the borders. Compose:
 *
 *   ViewLayout
 *     ViewLayoutSidebar (left or right, scrolls on its own)
 *     ViewLayoutMain
 *       ViewLayoutToolbar (stays at the top)
 *       ViewLayoutContent (scrolls, padded)
 */
function ViewLayout({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="view-layout" className={cn('flex size-full min-h-0', className)} {...props} />
}

/** The working area beside the sidebars: a toolbar on top, the content under it. */
function ViewLayoutMain({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="view-layout-main" className={cn('flex min-h-0 min-w-0 flex-1 flex-col', className)} {...props} />
}

/** A row of controls that stays put above the content: search, view switches, counts, actions. */
function ViewLayoutToolbar({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div data-slot="view-layout-toolbar" className={cn('flex shrink-0 flex-wrap items-center gap-2 border-b px-6 py-3', className)} {...props} />
  )
}

/** What scrolls: padded on every side. `bleed` drops the side padding (a table or board that runs edge to edge). */
function ViewLayoutContent({ className, bleed = false, ...props }: React.ComponentProps<'div'> & { bleed?: boolean }) {
  return (
    <div data-slot="view-layout-content" className={cn('min-h-0 flex-1 overflow-y-auto', bleed ? 'py-4' : 'p-6')}>
      <div className={cn('flex flex-col gap-6', className)} {...props} />
    </div>
  )
}

/** A side panel (filters, details, a summary) that scrolls on its own. */
function ViewLayoutSidebar({ className, side = 'left', ...props }: React.ComponentProps<'aside'> & { side?: 'left' | 'right' }) {
  return (
    <aside
      data-slot="view-layout-sidebar"
      data-side={side}
      className={cn(
        'flex w-64 shrink-0 flex-col gap-6 overflow-y-auto p-4',
        side === 'left' ? 'order-first border-r' : 'order-last border-l',
        className
      )}
      {...props}
    />
  )
}

/** A titled group: a sidebar's filter, a block of the content. */
function ViewLayoutSection({ title, action, className, children, ...props }: React.ComponentProps<'section'> & { title?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section data-slot="view-layout-section" className={cn('flex flex-col gap-2', className)} {...props}>
      {(title || action) && (
        <div className="flex min-h-6 items-center justify-between gap-2">
          {title && <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export { ViewLayout, ViewLayoutContent, ViewLayoutMain, ViewLayoutSection, ViewLayoutSidebar, ViewLayoutToolbar }

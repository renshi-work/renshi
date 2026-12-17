import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Kbd } from '@renshi/design/components/kbd'
import { KeysKbd } from '@/components/KeysKbd'
import { cn } from '@/lib/utils'
import { AppLogo } from '../AppLogo'
import { hideShortcuts, usePlaceCommands, useShortcutsSheet } from './store'

/**
 * The page's keys on one sheet, drawn by Renshi: a column per group of its commands that have keys. Opened by `?` on the
 * page (`shortcuts`) or the palette's "‹App›'s keyboard shortcuts". Mounted once, by App.
 */
export function AppShortcutsSheet() {
  const place = useShortcutsSheet()
  const shown = usePlaceCommands(place)
  const groups = (shown?.groups ?? []).map((g) => ({ ...g, commands: g.commands.filter((c) => c.keys?.length) })).filter((g) => g.commands.length)
  const columns = Math.min(groups.length, 3)
  return (
    <Dialog open={!!shown} onOpenChange={(open) => !open && hideShortcuts()}>
      <DialogContent className={cn(columns > 2 ? 'sm:max-w-4xl' : columns === 2 ? 'sm:max-w-2xl' : 'sm:max-w-sm')}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {shown && <AppLogo icon={shown.icon} name={shown.name} size="md" />}
            Keyboard shortcuts
          </DialogTitle>
          <DialogDescription className="sr-only">{shown ? `${shown.name}'s keys on this page` : ''}</DialogDescription>
        </DialogHeader>
        <div className={cn('grid gap-x-8 gap-y-6', columns > 2 ? 'sm:grid-cols-3' : columns === 2 && 'sm:grid-cols-2')}>
          {groups.map((group) => (
            <section key={group.title} className="flex min-w-0 flex-col gap-1">
              <h3 className="pb-1 text-xs text-muted-foreground">{group.title}</h3>
              {group.commands.map((command) => (
                <div key={command.id} className="flex items-center justify-between gap-3 py-1 text-sm">
                  <span className="min-w-0 truncate">{command.label}</span>
                  <KeysKbd keys={command.keys ?? []} />
                </div>
              ))}
            </section>
          ))}
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Kbd>?</Kbd> shows this list. Keys do nothing while you type in a field.
        </p>
      </DialogContent>
    </Dialog>
  )
}

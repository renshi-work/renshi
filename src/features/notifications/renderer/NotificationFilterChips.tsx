import { useState } from 'react'
import { XIcon } from 'lucide-react'
import type { NotificationApp, NotificationFilter, NotificationView } from '../shared'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Input } from '@renshi/design/components/input'
import { applySettings } from '@/hooks/use-settings'
import { appNameOf, kindChoices, suggestedViewName } from './list'
import { report } from '@/lib/report'

/** The filters on, once they differ from the tab's own: each with its ×, then Save as view (a saved view: Update view). */
export function NotificationFilterChips({
  apps,
  filter,
  view,
  onChange,
  onSaved
}: {
  apps: NotificationApp[]
  filter: NotificationFilter
  /** The saved view shown, if it is one. */
  view?: NotificationView
  onChange: (filter: NotificationFilter) => void
  onSaved: (view: NotificationView) => void
}) {
  const [naming, setNaming] = useState(false)
  const save = (next: NotificationView) => report(applySettings({ type: 'notification.view.save', view: next }).then(() => onSaved(next)), 'Could not save the view')

  if (naming) {
    return (
      <form
        className="flex shrink-0 items-center gap-1.5 border-b px-2 py-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          const name = String(new FormData(e.currentTarget).get('name')).trim()
          save({ id: crypto.randomUUID(), name: name || suggestedViewName(apps, filter), filter: { ...filter, query: filter.query.trim() } })
          setNaming(false)
        }}
      >
        <Input
          autoFocus
          name="name"
          aria-label="View name"
          defaultValue={suggestedViewName(apps, filter)}
          className="h-7 flex-1 px-2 text-sm"
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setNaming(false)
          }}
        />
        <Button type="submit" size="sm">
          Save
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setNaming(false)}>
          Cancel
        </Button>
      </form>
    )
  }

  const chips = [
    ...(filter.unread ? [{ label: 'Unread', without: { ...filter, unread: false } }] : []),
    ...filter.apps.map((id) => ({ label: appNameOf(apps, id), without: { ...filter, apps: filter.apps.filter((a) => a !== id) } })),
    ...kindChoices(apps)
      .filter(({ keys }) => keys.some((k) => filter.kinds.includes(k)))
      .map(({ label, keys }) => ({ label, without: { ...filter, kinds: filter.kinds.filter((k) => !keys.includes(k)) } }))
  ]
  return (
    <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-1.5 border-b px-2 py-1.5">
      {chips.map(({ label, without }) => (
        <Badge key={label} variant="secondary" className="pr-0.5">
          {label}
          <Button variant="ghost" size="icon-xs" aria-label={`Remove ${label}`} className="size-4" onClick={() => onChange(without)}>
            <XIcon />
          </Button>
        </Badge>
      ))}
      <Button variant="ghost" size="sm" className="ml-auto" onClick={() => (view ? save({ ...view, filter }) : setNaming(true))}>
        {view ? 'Update view' : 'Save as view'}
      </Button>
    </div>
  )
}

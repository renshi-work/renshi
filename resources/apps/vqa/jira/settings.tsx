import { useNavigate } from 'react-router'
import { Button, Skeleton, StatusDot } from '@renshi/ui'
import { useEmbedded, useQuery, useStored } from '@renshi/app'
import { CheckIcon, PlusIcon } from 'lucide-react'
import { jira } from './data'
import { attempt, Picker, Trouble } from './parts'

/** With more spaces than this, only the picked ones show, the others behind a search. */
const FEW = 12

/**
 * The spaces the lists cover: asked once, when Jira is installed, with those of the user's recent work ticked; then the
 * page Renshi shows under Settings → Jira. Saved with useStored, so the open pages follow at once.
 */
export function JiraSettings() {
  const navigate = useNavigate()
  // Full window (just installed, or reopened where it was left), Done leads to the tickets; under Settings → Jira there is nowhere to go.
  const embedded = useEmbedded()
  const [saved, setSaved, read] = useStored<string[]>('spaces', [])
  const { data, reload } = useQuery(() =>
    attempt(async () => {
      const [me, spaces, recent] = await Promise.all([jira.me(), jira.spaces(), jira.recentSpaces()])
      return { me, spaces, recent }
    })
  )

  if (data?.error)
    return (
      <div className="p-4">
        <Trouble error={data.error} onRetry={reload} />
      </div>
    )
  if (!data || !read)
    return (
      <div className="flex max-w-xl flex-col gap-4 p-4">
        <Skeleton className="h-4 w-72" />
        <Skeleton className="h-24 w-full" />
      </div>
    )

  const { me, spaces, recent } = data.value
  const picked = saved.length ? saved : recent
  // The lists need at least one.
  const toggle = (key: string) => (picked.includes(key) ? picked.length > 1 && setSaved(picked.filter((k) => k !== key)) : setSaved([...picked, key]))
  const shown = spaces.length > FEW ? spaces.filter((s) => picked.includes(s.key)) : spaces
  const rest = spaces.length - shown.length

  return (
    <div className="flex max-w-xl flex-col gap-4 p-4">
      <span className="flex items-center gap-2 text-xs text-muted-foreground">
        <StatusDot status="idle" />
        Connected to {new URL(me.site).host} as {me.name}
      </span>
      <div className="flex flex-col gap-2.5 rounded-xl border bg-card px-3.5 py-3">
        <h3 className="text-xs font-medium text-muted-foreground">Spaces</h3>
        <div className="flex flex-wrap gap-1.5">
          {shown.map((s) => {
            const on = picked.includes(s.key)
            return (
              <Button key={s.key} size="sm" variant={on ? 'secondary' : 'outline'} aria-pressed={on} className="max-w-full font-normal" onClick={() => toggle(s.key)}>
                {on && <CheckIcon data-icon="inline-start" />}
                <span className="truncate">
                  {s.key} · {s.name}
                </span>
              </Button>
            )
          })}
          {rest > 0 && (
            <Picker
              options={spaces.map((s) => ({ value: s.key, label: `${s.key} · ${s.name}` }))}
              value={picked}
              multi
              onChange={(keys) => keys.length > 0 && setSaved(keys)}
              placeholder="Search spaces"
            >
              <Button size="sm" variant="outline" className="font-normal" aria-label={`${rest} more spaces`}>
                <PlusIcon data-icon="inline-start" />
                {rest}
              </Button>
            </Picker>
          )}
        </div>
      </div>
      {!embedded && (
        <Button
          className="self-end"
          disabled={!picked.length}
          onClick={() => {
            setSaved(picked)
            void navigate('/')
          }}
        >
          Done
        </Button>
      )}
    </div>
  )
}

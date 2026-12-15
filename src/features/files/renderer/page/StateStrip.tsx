import { GitCompareIcon, LinkIcon, LockIcon, Trash2Icon, TriangleAlertIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { StatusBar } from './StatusBar'
import type { Strip, StripAction } from './strip'

const ICONS = {
  writing: <span className="size-1.5 animate-pulse rounded-full bg-agent" />,
  alert: <TriangleAlertIcon />,
  compare: <GitCompareIcon />,
  deleted: <Trash2Icon />,
  lock: <LockIcon />,
  link: <LinkIcon />
}

/** The state of the open file in one line, with what can be done about it (`stripOf`). */
export function StateStrip({ strip, busy, onAction }: { strip: Strip; busy?: boolean; onAction: (action: StripAction) => void }) {
  return (
    <StatusBar
      tone={strip.tone}
      icon={strip.icon && ICONS[strip.icon]}
      actions={
        strip.actions.length > 0 &&
        strip.actions.map(({ id, label }, i) => (
          <Button key={id} variant={i === 0 ? 'outline' : 'ghost'} size="xs" disabled={busy} onClick={() => onAction(id)}>
            {label}
          </Button>
        ))
      }
    >
      {strip.message}
    </StatusBar>
  )
}

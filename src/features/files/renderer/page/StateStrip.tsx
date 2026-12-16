import type { ReactNode } from 'react'
import { GitCompareIcon, LinkIcon, LockIcon, Trash2Icon, TriangleAlertIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { MiddleText } from '@/components/MiddleText'
import { StatusBar } from './StatusBar'
import { keepFocus } from './keep-focus'
import type { Strip, StripAction } from './strip'

const ICONS = {
  writing: <span className="size-1.5 animate-pulse rounded-full bg-agent" />,
  alert: <TriangleAlertIcon />,
  compare: <GitCompareIcon />,
  deleted: <Trash2Icon />,
  lock: <LockIcon />,
  link: <LinkIcon />
}

/** The state of the open file in one line, with what can be done about it (`stripOf`). `children` come before its actions. */
export function StateStrip({ strip, busy, onAction, children }: { strip: Strip; busy?: boolean; onAction: (action: StripAction) => void; children?: ReactNode }) {
  return (
    <StatusBar
      tone={strip.tone}
      icon={strip.icon && ICONS[strip.icon]}
      actions={
        strip.actions.length > 0 && (
          <>
            {children}
            {strip.actions.map(({ id, label }, i) => (
              <Button key={id} variant={i === 0 ? 'outline' : 'ghost'} size="xs" disabled={busy} onMouseDown={keepFocus} onClick={() => onAction(id)}>
                {label}
              </Button>
            ))}
          </>
        )
      }
    >
      {strip.path === undefined ? (
        strip.message
      ) : (
        <span className="flex min-w-0 gap-1">
          <span className="shrink-0">{strip.message}</span>
          <MiddleText text={strip.path} tail={strip.path.split(/[\\/]/).at(-1)!.length + 1} tooltip={strip.path} />
        </span>
      )}
    </StatusBar>
  )
}

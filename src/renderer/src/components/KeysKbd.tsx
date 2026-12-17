import { Fragment } from 'react'
import { Kbd, KbdGroup } from '@renshi/design/components/kbd'
import { shortcutSteps, spokenShortcut, stepLabel } from '@/lib/shortcuts'

/**
 * A command's keys as keycaps, as Settings → Shortcuts and an app's `?` sheet draw them: alternatives with "or" between
 * ("↵ or O"), a sequence with "then" ("G then I"), each step one keycap ("⇧U").
 */
export function KeysKbd({ keys }: { keys: readonly string[] }) {
  return (
    <KbdGroup>
      <span className="sr-only">{keys.map(spokenShortcut).join(' or ')}</span>
      {keys.map((key, i) => (
        <Fragment key={key}>
          {i > 0 && <Word>or</Word>}
          {shortcutSteps(key).map((step, at) => (
            <Fragment key={at}>
              {at > 0 && <Word>then</Word>}
              <Kbd aria-hidden>{stepLabel(step)}</Kbd>
            </Fragment>
          ))}
        </Fragment>
      ))}
    </KbdGroup>
  )
}

const Word = ({ children }: { children: string }) => (
  <span aria-hidden className="font-sans text-xs text-muted-foreground">
    {children}
  </span>
)

import { useRef, type ReactNode } from 'react'
import { BellIcon, CircleAlertIcon, CircleCheckIcon, SettingsIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { openLink, useLinkState } from './link-states'

/**
 * A `renshi://` link's chip in an app's page, drawn as Renshi draws it in its own frame (`SettingsLinkChip`,
 * `PreviewLinkChip`), from the look Renshi sends; pressing it asks Renshi to open what it names. Plain text until then.
 */
export function FrameLinkChip({ href, children }: { href: string; children: ReactNode }) {
  const state = useLinkState(href)
  const button = useRef<HTMLButtonElement>(null)
  const press = () => void openLink(href, button.current)
  if (!state) return <>{children}</>
  if (state.kind === 'preview') {
    return (
      <Button ref={button} variant="outline" size="xs" className="mx-0.5 align-baseline" onClick={press}>
        <BellIcon data-icon="inline-start" />
        {children}
        {state.count !== undefined && <span className="text-muted-foreground">· {state.count}</span>}
      </Button>
    )
  }
  if (state.variable) {
    const { key, set } = state.variable
    return (
      <Button ref={button} variant="outline" size="xs" className="mx-0.5 align-baseline" aria-label={`${key}: ${set ? 'set' : 'value missing'}`} onClick={press}>
        {set ? <CircleCheckIcon data-icon="inline-start" className="text-success" /> : <CircleAlertIcon data-icon="inline-start" className="text-warning" />}
        <span className="font-mono">{key}</span>
        <span className="font-sans text-muted-foreground">· {set ? 'set' : 'value missing'}</span>
        {!set && <span className="font-sans">· Enter value</span>}
      </Button>
    )
  }
  return (
    <Button ref={button} variant="outline" size="xs" className="mx-0.5 align-baseline" onClick={press}>
      <SettingsIcon data-icon="inline-start" />
      {state.label ?? children}
    </Button>
  )
}

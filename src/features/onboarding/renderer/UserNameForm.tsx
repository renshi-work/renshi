import { useState } from 'react'
import { ArrowUpIcon } from 'lucide-react'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@renshi/design/components/input-group'
import { AGENT_GREETING_INDENT, AgentGreeting } from './AgentGreeting'
import { useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { settingsClient } from '@/lib/clients'

/**
 * The agent asks what to call the user (onboarding's first step, and once at launch for installs
 * onboarded before it was asked). Saves `Settings.userName`, then `onSaved` with it.
 */
export function UserNameForm({ onSaved }: { onSaved: (name: string) => void }) {
  const settings = useSettings()
  const [name, setName] = useState(settings.userName ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const trimmed = name.trim()

  return (
    <form
      className="mx-auto flex w-full max-w-md flex-col gap-5"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!trimmed || saving) return
        setSaving(true)
        setError('')
        try {
          await settingsClient.apply({ type: 'user.name', name: trimmed })
          onSaved(trimmed)
        } catch (err) {
          setError(errorMessage(err))
        } finally {
          setSaving(false)
        }
      }}
    >
      <AgentGreeting>
        <p>👋 Welcome! What's your name?</p>
      </AgentGreeting>
      <div className={cn('flex flex-col gap-2', AGENT_GREETING_INDENT)}>
        {/* Looks like the chat composer: no focus halo, round send button. */}
        {/* eslint-disable-next-line shadcn/no-restyle -- The one field of the first screen, drawn as the composer it leads to. */}
        <InputGroup className="h-11 rounded-2xl bg-card shadow-xs has-[[data-slot=input-group-control]:focus-visible]:border-ring/60 has-[[data-slot=input-group-control]:focus-visible]:ring-0">
          <InputGroupInput
            autoFocus
            aria-label="Your name"
            autoComplete="given-name"
            placeholder="Your name"
            // eslint-disable-next-line shadcn/no-restyle -- Clears the rounder corner of this one field.
            className="pl-4"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupButton type="submit" variant="default" size="icon-sm" shape="pill" aria-label="Continue" disabled={!trimmed || saving}>
              <ArrowUpIcon />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </form>
  )
}

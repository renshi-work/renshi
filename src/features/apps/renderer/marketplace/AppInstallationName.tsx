import { useState } from 'react'
import type { AppInstallation } from '../../shared'
import { Input } from '@renshi/design/components/input'
import { saveSettings } from '@/hooks/use-settings'

/** An installation's name, which renames in place. */
export function AppInstallationName({ installation }: { installation: AppInstallation }) {
  const [naming, setNaming] = useState(false)
  if (!naming) {
    return (
      <h1 className="cursor-text truncate text-xl font-semibold tracking-tight" onClick={() => setNaming(true)}>
        {installation.name}
      </h1>
    )
  }
  return (
    <Input
      autoFocus
      aria-label="Name"
      defaultValue={installation.name}
      className="h-8 text-xl font-semibold tracking-tight"
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => {
        setNaming(false)
        const name = e.currentTarget.value.trim()
        if (name && name !== installation.name) saveSettings({ type: 'app.rename', installation: installation.id, name })
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          // Esc gives up the name, it does not leave Settings.
          e.preventDefault()
          setNaming(false)
        }
      }}
    />
  )
}

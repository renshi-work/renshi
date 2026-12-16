import { useState } from 'react'
import { updatesClient } from './client'
import { report } from '@/lib/report'

/**
 * What the Update buttons do: quit, install and relaunch. `installing` from the press until the app is gone, or the user
 * stays (unsaved files, the password dialog closed); a failure is shown, and the update stays offered.
 */
export function useInstallUpdate() {
  const [installing, setInstalling] = useState(false)
  const install = () => {
    setInstalling(true)
    const done = updatesClient.install().then(setInstalling, (err: unknown) => {
      setInstalling(false)
      throw err
    })
    report(done, 'Could not install the update')
  }
  return { installing, install }
}

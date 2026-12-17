import type { UpdateState } from '../shared'

/** Where the app's update stands, in words. */
export function statusLine(update: UpdateState): string | undefined {
  switch (update.status) {
    case 'unavailable':
      return update.unavailable === 'package' ? 'Install new versions from renshi.work.' : 'Updates only run in the installed app.'
    case 'checking':
      return 'Checking for updates…'
    case 'downloading':
      return `Downloading ${update.version}…`
    case 'ready':
      return `${update.version} is ready to install.${update.password ? ' Your system will ask for your password.' : ''}`
    case 'latest':
      return 'Up to date.'
    case 'error':
      return update.error
  }
}

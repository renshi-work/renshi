/**
 * The words about an extension that more than one place says: the warning before "Agents can use it" (Settings 4f, 4g,
 * and the agent's ask 5g, built by main), and what the project page says of each (6c). Wave 0's first wording; task F
 * owns this file and keeps it to the boards.
 */
import type { IdentityExtension } from './extensions'

/** Extensions that fill passwords (store ids): letting agents use one warns as 4f does. To check against the store. */
export const PASSWORD_MANAGERS: ReadonlySet<string> = new Set([
  'aeblfdkhhhdcdjpifhhbdiojplfjncoa', // 1Password
  'nngceckbapebfimnlniiiahkandclblb', // Bitwarden
  'hdokiejnpimakedhajhdlcegeplioahd', // LastPass
  'fdjamakpfbbddfjaooikfcpapjohcfmg' // Dashlane
])

/** "a", "a and b", "a, b and c". */
export function nameList(names: string[]): string {
  if (names.length < 2) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** The question before agents may use an extension (4f for a password manager, 4g otherwise). Turning it off asks nothing. */
export function agentAccessWarning(
  extension: Pick<IdentityExtension, 'id' | 'name'>,
  identity: string,
  projects: string[]
): { title: string; heading?: string; lines: string[]; scope: string } {
  const scope = `For every chat that controls a ${identity} browser${projects.length ? `, in ${nameList(projects)}` : ''}. You can turn it off here at any time.`
  const title = `Let agents use ${extension.name} in ${identity}?`
  if (PASSWORD_MANAGERS.has(extension.id))
    return {
      title,
      heading: 'An agent could sign in with your passwords',
      lines: [
        `While ${extension.name} is unlocked, an agent that controls a ${identity} browser can have it fill your logins on the sites it opens, and read what was filled.`,
        `It still can’t open ${extension.name}’s own window or pages.`
      ],
      scope
    }
  return {
    title,
    lines: [`${extension.name} stays in the browsers a chat controls. It can read and change the pages an agent opens there, as it does on yours.`],
    scope
  }
}

/** What the project page's Browser tab says of an extension (6c). */
export function extensionAgentWords(extension: Pick<IdentityExtension, 'off' | 'agents'>): 'Off' | 'Agents can use it' | 'Hidden from agents' {
  if (extension.off) return 'Off'
  return extension.agents ? 'Agents can use it' : 'Hidden from agents'
}

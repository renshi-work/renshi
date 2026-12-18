/**
 * The words about an extension that more than one place says: the warning before "Agents can use it" (Settings 4f, 4g,
 * and the agent's ask 5g, built by main), the consent (2b, 2f, 4k's review), Remove (4j), the row's lines (4a–4k) and
 * what the project page says of each (6c).
 */
import type { ExtensionConsent, ExtensionGap, IdentityExtension } from './extensions'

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

/** A sentence's first letter lowered, to follow a colon ("Works: signing in to your account…"). */
export const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1)

/** A row's warning (4a): "1 feature doesn’t work in Renshi", "2 features don’t work in Renshi". */
export function gapsLine(count: number): string {
  return count === 1 ? '1 feature doesn’t work in Renshi' : `${count} features don’t work in Renshi`
}

/** "It runs in every Work browser, in harbour-ops and harbourline-website." */
export function runsIn(identity: string, projects: string[]): string {
  return `It runs in every ${identity} browser${projects.length ? `, in ${nameList(projects)}` : ''}.`
}

/** The consent's callout: what does not work in Renshi (2b, 2f), or why it cannot be added at all. */
export interface ConsentCallout {
  tone: 'warning' | 'destructive'
  title: string
  /** Each gap: what, in bold, then why. */
  gaps: ExtensionGap[]
  /** Lines after the gaps: what is left of a mostly broken one (2f), or why it is refused. */
  lines: string[]
}

/**
 * What the one question before adding says (2b, 2f, a refusal, an update's review 4k). `action` null (and no `scope`):
 * nothing to add. `notices`: callouts after the gaps' (agents could change its folder; agents can use it).
 */
export function consentWords(consent: ExtensionConsent): {
  title: string
  source: string
  canLabel: string
  callout?: ConsentCallout
  notices: ConsentCallout[]
  scope: string
  action: string | null
} {
  const { extension, identity } = consent
  const scope = consent.agents
    ? `${runsIn(identity.name, consent.projects)} Agents can use it, in the browsers a chat controls too.`
    : `${runsIn(identity.name, consent.projects)} Agents can’t use it unless you say so.`
  if (consent.refused)
    return {
      title: `Add ${extension.name} to ${identity.name}?`,
      source: sourceLine(consent),
      canLabel: 'It can',
      callout: { tone: 'destructive', title: 'This extension can’t be added', gaps: [], lines: [consent.refused] },
      notices: [],
      scope: '',
      action: null
    }
  const notices: ConsentCallout[] = []
  if (consent.workFolder)
    notices.push({
      tone: 'warning',
      title: 'An agent could change this extension',
      gaps: [],
      lines: [`Its folder is inside ${consent.workFolder}, where agents work. What they change there runs in every ${identity.name} browser once it loads again.`]
    })
  if (consent.agents) {
    const warning = agentAccessWarning(extension, identity.name, consent.projects)
    notices.push({ tone: 'warning', title: warning.heading ?? 'Agents can use it', gaps: [], lines: warning.lines })
  }
  const most = consent.support === 'most-missing'
  const callout: ConsentCallout | undefined = consent.gaps.length
    ? {
        tone: 'warning',
        title: most
          ? 'Most of this extension doesn’t work in Renshi'
          : consent.gaps.length === 1
            ? 'One feature of this extension doesn’t work in Renshi'
            : `${consent.gaps.length} features of this extension don’t work in Renshi`,
        gaps: consent.gaps,
        lines: most ? consent.gaps.flatMap((gap) => (gap.works ? [`What is left: ${lowerFirst(gap.works)}`] : [])) : []
      }
    : undefined
  if (consent.update)
    return {
      title: `Update ${extension.name} in ${identity.name}?`,
      source:
        extension.source === 'unpacked'
          ? `${extension.name} ${extension.version} in ${extension.folder ?? 'its folder'} asks for more than when you added it. It stays off until you say yes.`
          : `${extension.name} ${extension.version} asks for more than when you added it. It stays off until you say yes.`,
      canLabel: 'Now it also asks to',
      callout,
      notices,
      scope,
      action: 'Update and turn on'
    }
  return {
    title: `Add ${extension.name} to ${identity.name}?`,
    source: sourceLine(consent),
    canLabel: 'It can',
    callout,
    notices,
    scope,
    action: most ? 'Add anyway' : 'Add extension'
  }
}

function sourceLine({ extension }: ExtensionConsent): string {
  if (extension.source === 'store') return `${extension.name} ${extension.version}, from the Chrome Web Store.`
  return `${extension.name} ${extension.version}, unpacked from ${extension.folder ?? 'a folder on this computer'}: not from the Chrome Web Store.`
}

/** "Remove 1Password from Work?" (4j): what goes, and for a password manager what does not. */
export function removeWords(extension: Pick<IdentityExtension, 'id' | 'name'>, identity: string): { title: string; body: string } {
  const kept = PASSWORD_MANAGERS.has(extension.id) ? ` Your ${extension.name} account and its vaults are not touched; added again, it asks you to sign in.` : ''
  return { title: `Remove ${extension.name} from ${identity}?`, body: `What it keeps on this computer goes with it.${kept}` }
}

/** The project page's list of an identity's extensions (6c): what agents can use first, then what is hidden, then what is off. */
export function projectExtensions<E extends Pick<IdentityExtension, 'off' | 'agents'>>(extensions: E[]): { extension: E; words: ReturnType<typeof extensionAgentWords> }[] {
  const rank = { 'Agents can use it': 0, 'Hidden from agents': 1, Off: 2 }
  return extensions
    .map((extension) => ({ extension, words: extensionAgentWords(extension) }))
    .sort((a, b) => rank[a.words] - rank[b.words])
}

const MB = 1024 * 1024
const mb = (bytes: number) => (bytes / MB).toFixed(1)

/** An extension being added (4d, 2c): "Adding · 0.4 of 1.1 MB". */
export function addingLine(received?: number, total?: number): string {
  if (!received && !total) return 'Adding'
  if (!total) return `Adding · ${mb(received ?? 0)} MB`
  return `Adding · ${mb(received ?? 0)} of ${mb(total)} MB`
}

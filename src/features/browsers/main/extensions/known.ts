import type { ExtensionGap, ExtensionSupport } from '../../shared'

/**
 * Extensions whose gaps need their own words (the consent 2b/2f, the note after adding 2d, their row 4e): what the
 * generic words of `manifest.ts` would say wrong or too vaguely. Ids checked against the Chrome Web Store (2026-12-18:
 * each downloaded, its signature and id checked, its manifest read).
 */
export interface KnownExtension {
  /** Replaces the gaps read from the manifest. */
  gaps?: ExtensionGap[]
  support?: ExtensionSupport
  /** The one thing to know once it is added (2d). */
  note?: string
}

const NO_APP_LINK = 'Renshi can’t connect an extension to another app.'

export const ONE_PASSWORD = 'aeblfdkhhhdcdjpifhhbdiojplfjncoa'
export const BITWARDEN = 'nngceckbapebfimnlniiiahkandclblb'
export const LOOM = 'liecbddmkiiihnedobmlmillhodjkdmb'

const KNOWN: Record<string, KnownExtension> = {
  // Its manifest also asks for downloads, management and privacy: none of what people use it for needs them.
  [ONE_PASSWORD]: {
    gaps: [
      {
        what: 'Unlocking with the 1Password app or Touch ID.',
        why: `${NO_APP_LINK} You sign in to your 1Password account in the extension instead.`,
        works: 'Signing in to your account, filling and saving logins, the popup.'
      }
    ],
    support: 'partial',
    note: 'It can’t use the 1Password app here: sign in to your account in it.'
  },
  // Its side panel is a placeholder (sidepanel-disabled.html); the app link is an optional permission it asks for later.
  [BITWARDEN]: {
    gaps: [
      {
        what: 'Unlocking with the Bitwarden app or biometrics.',
        why: `${NO_APP_LINK} You unlock it with your master password instead.`,
        works: 'Signing in to your account, filling and saving logins, the popup.'
      }
    ],
    support: 'partial',
    note: 'It can’t use the Bitwarden app here: unlock it with your master password.'
  },
  [LOOM]: {
    gaps: [
      {
        what: 'Recording the screen, a tab or the camera.',
        why: 'Renshi’s browser does not offer these to extensions.',
        works: 'Its settings and your library of recordings.'
      }
    ],
    support: 'most-missing'
  }
}

export const knownExtension = (id: string): KnownExtension | undefined => KNOWN[id]

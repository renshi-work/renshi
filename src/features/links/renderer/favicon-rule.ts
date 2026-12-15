import { originOf } from './links'

/**
 * Who wrote the link decides whether its site may be contacted for its icon:
 * - `user`: the user typed or pasted it (their messages, their notes): the icon is fetched.
 * - `agent`: the agent wrote it, maybe told to by a page or ticket it read. Contacting the site
 *   would tell its owner the address the moment the answer shows (data hidden in a made-up
 *   subdomain leaks that way), so only sites the user gave are fetched: the ones they linked
 *   themselves (already in the cache) and the project environments' addresses from
 *   Settings. Any other site gets the globe.
 */
export type LinkAuthor = 'user' | 'agent'

interface EnvironmentAddresses {
  projects?: Record<string, { environments?: Array<{ url?: string }> }>
}

/** Whether `url`'s site may be contacted for its icon. */
export function mayAskFavicon(url: string, author: LinkAuthor, settings: EnvironmentAddresses): boolean {
  const origin = originOf(url)
  if (!origin || origin === 'null') return false
  if (author === 'user') return true
  return Object.values(settings.projects ?? {}).some((project) => (project.environments ?? []).some((environment) => !!environment.url && originOf(environment.url) === origin))
}

/** An absolute http(s) URL: the only links the chat (and main's link handlers) open. */
export function isWebUrl(href: string | undefined): href is string {
  return !!href && /^https?:\/\/\S+$/i.test(href)
}

/** What the user typed in an address field, as a URL: a scheme kept, a local host over http, a domain over https, else a search. */
export function normalizeUrl(input: string): string {
  const url = input.trim()
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url) || url.startsWith('about:') || url.startsWith('data:')) return url
  if (/^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(url)) return `http://${url}`
  if (/^[^\s/]+\.[^\s/]+/.test(url)) return `https://${url}`
  return `https://www.google.com/search?q=${encodeURIComponent(url)}`
}

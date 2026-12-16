/** Written as a place of its own: a scheme, a path from somewhere, a place in the page. */
const WHOLE = /^([a-z][a-z\d+.-]*:|#|\/|\.{1,2}\/)/i

/**
 * The address a typed link gets: as typed when it says where it goes, else a web address ("acme.com" is
 * "https://acme.com"). Where documents link to files (`files`), one that has folders and no site is a file's
 * ("docs/checkout.md"), and so is any name typed in place of a file's (`was`).
 */
export function linkAddress(typed: string, { files = false, was }: { files?: boolean; was?: 'file' } = {}): string {
  const address = typed.trim()
  if (!address || WHOLE.test(address)) return address
  if (files && !/^www\./i.test(address)) {
    const [first, ...rest] = address.split('/')
    if (was === 'file' ? !rest.length || !first.includes('.') || first.startsWith('.') : rest.length > 0 && !first.includes('.')) return address
  }
  return `https://${address}`
}

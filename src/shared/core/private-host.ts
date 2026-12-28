/* Whether an address names this computer or its network: main never fetches one without the user's word. */

/**
 * A loopback, private, link-local or unspecified address, or a name only this network knows (`localhost`, `*.localhost`,
 * `*.local`), as a URL's `hostname` writes it (IPv6 in brackets; the URL parser already turned other IPv4 forms into
 * dotted ones). The name is not resolved.
 */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true
  const v4 = ipv4(host)
  if (v4) return privateV4(v4)
  if (!host.startsWith('[')) return false
  const v6 = host.slice(1, -1)
  if (v6 === '::1' || v6 === '::') return true
  if (/^f[cd][0-9a-f]{0,2}:/.test(v6) || /^fe[89ab][0-9a-f]?:/.test(v6)) return true
  // An IPv4 address mapped into IPv6: `::ffff:192.168.0.1`, which the URL parser writes `::ffff:c0a8:1`.
  const mapped = /^::ffff:(?:([\d.]+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/.exec(v6)
  if (!mapped) return false
  if (mapped[1]) return !!ipv4(mapped[1]) && privateV4(ipv4(mapped[1])!)
  const [hi, lo] = [parseInt(mapped[2], 16), parseInt(mapped[3], 16)]
  return privateV4([hi >> 8, hi & 255, lo >> 8, lo & 255])
}

function ipv4(host: string): number[] | undefined {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return undefined
  const parts = host.split('.').map(Number)
  return parts.every((n) => n <= 255) ? parts : undefined
}

const privateV4 = ([a, b]: number[]) => a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)

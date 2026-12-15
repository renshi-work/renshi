/** The `[mcp_servers.<name>]` tables of a Codex config.toml, without those turned off: their name and address. */
export function codexTomlServers(toml: string): { name: string; url?: string }[] {
  const out: { name: string; url?: string }[] = []
  for (const m of toml.matchAll(/^\[mcp_servers\.(?:"([^"]+)"|'([^']+)'|([\w-]+))\]\s*$([^[]*)/gm)) {
    const body = m[4]
    if (/^\s*enabled\s*=\s*false/m.test(body)) continue
    const url = /^\s*url\s*=\s*"([^"]+)"/m.exec(body)?.[1]
    out.push({ name: m[1] ?? m[2] ?? m[3], ...(url && { url }) })
  }
  return out
}

/** The `[mcp_servers.<name>]` tables of a Codex config.toml, each with its name and address; `off`: turned off there. */
export function codexTomlServers(toml: string): { name: string; url?: string; off?: true }[] {
  const out: { name: string; url?: string; off?: true }[] = []
  for (const m of toml.matchAll(/^\[mcp_servers\.(?:"([^"]+)"|'([^']+)'|([\w-]+))\]\s*$([^[]*)/gm)) {
    const body = m[4]
    const off = /^\s*enabled\s*=\s*false/m.test(body)
    const url = /^\s*url\s*=\s*"([^"]+)"/m.exec(body)?.[1]
    out.push({ name: m[1] ?? m[2] ?? m[3], ...(url && { url }), ...(off && { off }) })
  }
  return out
}

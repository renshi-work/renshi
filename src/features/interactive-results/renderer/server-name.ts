/** A server's name as the user knows it: Claude Code calls a claude.ai connector "claude.ai Mobbin". */
export const serverName = (server: string) => server.replace(/^claude\.ai\s+/i, '').trim() || server

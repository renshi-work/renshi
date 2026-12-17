/**
 * A server's name as the user knows it, as its tool rows say it: Claude Code calls a claude.ai connector "claude.ai Mobbin",
 * an app's connector is `linear_globex` ("linear globex").
 */
export const serverName = (server: string) => server.replace(/^claude\.ai\s+/i, '').replace(/_/g, ' ').trim() || server

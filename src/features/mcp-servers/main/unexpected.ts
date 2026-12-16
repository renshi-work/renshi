import { basename } from 'node:path/posix'

/** "readRows (index.js:12:5)": the function and the file of a stack's line, without its folders; nothing for another package's. */
function frame(line: string): string[] {
  const [, name, file] = /^\s+at (?:async )?(?:([\w$.<># []+\]?) \()?((?:file:\/\/|[a-z]:)?[\\/][^()]+:\d+:\d+)\)?$/i.exec(line) ?? []
  if (!file || /[\\/]node_modules[\\/]/.test(file)) return []
  const at = basename(file.replaceAll('\\', '/'))
  return [name ? `${name} (${at})` : at]
}

/**
 * Logs an error nobody foresaw in the list: its class and where in Renshi it was thrown. Never its message, which may hold
 * what the list hides: no place is given when the message cannot be told from the stack.
 */
export function logUnexpected(doing: string, err: unknown) {
  if (!(err instanceof Error)) return console.error(`MCP servers, ${doing}: ${typeof err}`)
  const stack = err.stack ?? ''
  const message = String(err.message)
  const at = stack.indexOf(message)
  // Only its own name comes before it.
  const places = at < 0 || !/^[\w$]*(?: \[\w+\])?(?:: )?$/.test(stack.slice(0, at)) ? [] : stack.slice(at + message.length).split('\n').flatMap(frame).slice(0, 6)
  console.error(`MCP servers, ${doing}: ${err.constructor.name}${places.length ? ` at ${places.join(' < ')}` : ''}`)
}

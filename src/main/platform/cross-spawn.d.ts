/**
 * The part of cross-spawn (pinned exactly in package.json) that `spawnable` uses: `_parse`, exported for this use, turns
 * a command and its arguments into what to spawn, with cmd.exe's escaping for Windows batch files. A rename shows here
 * and in cmd.test.ts.
 */
declare module 'cross-spawn' {
  interface Parsed {
    command: string
    args: string[]
    options: { windowsVerbatimArguments?: boolean }
  }
  const crossSpawn: { _parse(command: string, args: string[], options: object): Parsed }
  export default crossSpawn
}

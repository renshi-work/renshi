/** Quoting for the shells main writes command lines and scripts for. */

/** Single-quoted for a POSIX shell. */
export const shQuote = (text: string) => `'${text.replace(/'/g, "'\\''")}'`

/**
 * Single-quoted for PowerShell. Its tokenizer also ends a quoted string at ‘ ’ ‚ ‛ (U+2018 to U+201B), which file names
 * may hold: each is doubled like `'`, so it stays a character of the string.
 */
export const psQuote = (text: string) => `'${text.replace(/['\u2018\u2019\u201A\u201B]/g, '$&$&')}'`

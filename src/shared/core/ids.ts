/**
 * Ids shared by every process: chats and browsers are addressed by them alone.
 */

/** A chat's id, unique across sessions (chat-scoped calls take it alone). */
export type ChatId = string & { readonly __brand: 'ChatId' }

/** A session browser's id, unique across sessions (browser-scoped calls take it alone). */
export type BrowserId = string & { readonly __brand: 'BrowserId' }

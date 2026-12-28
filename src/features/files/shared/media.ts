/**
 * Media the user adds to a document: a file of the computer, the bytes of one that has no path (a copied picture), or a
 * web address to download. `pasted`: named by a paste's markup, which any page can write: a file only from a temp folder
 * (Word's, Outlook's copies), an address only of a public https site.
 */
export type MediaToAdd = { path: string; pasted?: true } | { name?: string; data: Uint8Array } | { url: string; pasted?: true }

/** The file a document now shows. */
export interface AddedMedia {
  /** Its address as the document writes it: relative to the document, "/"-separated. */
  src: string
}

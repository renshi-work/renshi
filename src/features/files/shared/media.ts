/** Media the user adds to a document: a file of the computer, the bytes of one that has no path (a copied picture), or a web address to download. */
export type MediaToAdd = { path: string } | { name?: string; data: Uint8Array } | { url: string }

/** The file a document now shows. */
export interface AddedMedia {
  /** Its address as the document writes it: relative to the document, "/"-separated. */
  src: string
}

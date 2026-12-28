/**
 * The TipTap editor stack (core, restructure plan "Target shape"): the Notion-like block editor of the Notes tab and
 * of markdown artifacts, its "/" block menu, its bubble menu, find and replace in it (features/find drives the
 * `FindTarget`), and the document's text with positions. Styles in ./tiptap.css (imported by globals.css).
 */
export { NoteEditor } from './NoteEditor'
export { FindHighlights, REPLACE_META, editorFindTarget } from './find-editor'
export { LOADING_SRC, retryMedia, showFoundMedia } from './media-view'
export { addingMedia, addMediaAtCaret, lostPictures, saveWebMedia, type GivenMedia, type NoteMedia, type PasteBrought } from './media-paste'
export { nameWithoutExtension, webMedia, type WebMedia } from './web-media'
export { mediaFromHtml } from './markdown-media'
export { writtenHtml } from './markdown-image'
export { joinFrontMatter, openedMarkdown, splitFrontMatter, type MarkdownSource } from './markdown-source'
export { docText, type DocText } from './doc-text'
export { keepDocument, resumeDocument, type KeptDocument } from './kept-document'
export { askControls } from './NoteEditor'
export { NoteFormatBar, type NoteFormatPicture, type NoteFormatSignature } from './NoteFormatBar'
export { applyFormat, type NoteFormat } from './format'
export type { NoteMode } from './note-schema'
export { ADDING_SRC, EMPTY_SRC } from './media-view'
export { cleanStyle, sameLayout, signatureInput, signatureOutput } from './html-tree'
export { currentSignature, setSignature, signatureMarked, writtenSignature, type NoteSignatureChoice, type NoteSignatures } from './signature-block'
export { NoteSignatureButton, SignatureMenu } from './NoteSignatureMenu'
export { TEXT_COLOURS, TEXT_SIZES } from './format'
export type { AskController, AskPreset, AskRequest, NoteAsk, ProposalOutcome } from './ask/ask-controller'
export { swapPictureTr, webPictureSources } from './web-media'

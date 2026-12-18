import type { Attachable } from '../../../shared/attachables'
import type { ArtifactRef } from '../../../features/agent-artifacts/shared'
import type { TranscriptItem } from '../../../shared/core/transcript'

/** Drag-and-drop type carrying an artifact id, from the Captures / Downloads tabs to the composer. */
export const ARTIFACT_DRAG_TYPE = 'application/x-renshi-artifact'
/** Drag-and-drop type carrying an agent artifact id, from the Artifacts tab to the composer. */
export const AGENT_ARTIFACT_DRAG_TYPE = 'application/x-renshi-agent-artifact'
/** DataTransfer type of a file or folder inside an uploaded folder (Uploads tab) dragged onto the composer: JSON `{ id, file }`. */
export const UPLOAD_PART_DRAG_TYPE = 'application/x-renshi-upload-part'
/** DataTransfer type of a file or sub-folder inside a folder artifact (Artifacts tab) dragged onto the composer: JSON `{ id, file }`. */
export const AGENT_ARTIFACT_PART_DRAG_TYPE = 'application/x-renshi-agent-artifact-part'

/** URL of a file inside an artifact's folder, served by the main process (renshi-artifact://, with Range support). */
export function artifactFileUrl(sessionId: string, artifactId: string, file: string): string {
  const path = file.split('/').map(encodeURIComponent).join('/')
  return `renshi-artifact://file/${encodeURIComponent(sessionId)}/${encodeURIComponent(artifactId)}/${path}`
}

/** URL of a file inside an agent artifact (images, PDFs), served by the main process on renshi-artifact://agent. */
export function agentArtifactFileUrl(sessionId: string, artifactId: string, file: string): string {
  const path = file.split('/').map(encodeURIComponent).join('/')
  return `renshi-artifact://agent/${encodeURIComponent(sessionId)}/${encodeURIComponent(artifactId)}/${path}`
}

/**
 * URL of a picture, video or PDF of the session's folder (`path` relative to it, "/"-separated), served by the main
 * process on renshi-artifact://project. `version` (the file's, from `readText` or `fileChanged`) shows a changed file
 * again: the page keeps what it loaded from an address.
 */
export function projectFileUrl(sessionId: string, path: string, version?: string): string {
  const file = path.split('/').map(encodeURIComponent).join('/')
  return `renshi-artifact://project/${encodeURIComponent(sessionId)}/${file}${version ? `?v=${encodeURIComponent(version)}` : ''}`
}

/** URL of an image a tool returned (`ToolImage.file`), served by the main process on renshi-artifact://tool. */
export function toolImageUrl(sessionId: string, file: string): string {
  return `renshi-artifact://tool/${encodeURIComponent(sessionId)}/${encodeURIComponent(file)}`
}

/** The chip of an agent artifact going out with a message. */
export const isArtifactRef = (a: Attachable): a is ArtifactRef => a.kind === 'artifact-ref'

/** Ids of the artifacts that already went out with a message. */
export function sentAttachables(items: TranscriptItem[]): Set<string> {
  const ids = new Set<string>()
  for (const item of items) if (item.kind === 'user') for (const a of item.artifacts ?? []) ids.add(a.id)
  return ids
}

/** "localhost:3000/settings" from a full URL. */
/** The bytes of a base64 data URL (an image read through artifactImage, to copy it). */
export function dataUrlBytes(url: string): Uint8Array {
  const binary = atob(url.slice(url.indexOf(',') + 1))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function shortUrl(url: string): string {
  try {
    const u = new URL(url)
    return `${u.host}${u.pathname === '/' ? '' : u.pathname}`
  } catch {
    return url
  }
}

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export function attachableTime(a: Attachable): string {
  const date = new Date(a.createdAt)
  return date.toDateString() === new Date().toDateString() ? timeFormat.format(date) : dateFormat.format(date)
}

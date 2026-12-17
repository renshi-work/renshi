import type { ToolImage } from '../../../../shared/core/agents'
import { toolImagePlace } from '../../../../features/agents/shared'
import { formatSize } from '../../../../features/files/shared'
import { toolSummary } from '@/chat/transcript/tool-labels'
import { timelineTools, type ToolItem, type Turn } from '@/chat/transcript/transcript'

/** How many images a row of thumbnails shows before its "+N". */
export const THUMBNAILS_MAX = 4

const THUMBNAIL_HEIGHT = 104
/** One image alone shows larger, never above its own height. */
const ALONE_HEIGHT = 200
/** Its least height: a click needs somewhere to land. */
const ALONE_HEIGHT_MIN = 40
/** Narrowest and widest shape of a thumbnail (width over height): past them its picture is cut. */
const SHAPE_MIN = 0.62
const SHAPE_MAX = 1.9

type LostImage = Extract<ToolImage, { lost: string }>
export type KeptImage = Extract<ToolImage, { file: string }>

/** An image of a row of thumbnails and the call that returned it. */
export interface CallImage {
  /** Unique in the chat. */
  id: string
  image: ToolImage
  /** What the call was asked ("scheduled tasks"), "" when it says nothing. */
  asked: string
}

/** The images of one tool in a turn. */
export interface ToolImageGroup {
  /** The tool's name, as its rows have it. */
  name: string
  images: CallImage[]
}

/** The images of a call, as a row of thumbnails takes them. */
export const callImages = (tool: ToolItem): CallImage[] =>
  (tool.images ?? []).map((image, i) => ({ id: `${tool.id}:${i}`, image, asked: toolSummary(tool.name, tool.input) }))

/** The images a call's opened row shows (`toolImagePlace`). */
export const rowImages = (tool: ToolItem): CallImage[] => (toolImagePlace(tool) === 'row' ? callImages(tool) : [])

/**
 * The images a turn shows above its answer, by tool, in the order the tools first returned one: several calls of one tool
 * share a row, so asking for five screens one by one does not push the answer down five rows.
 */
export function turnImages(turn: Turn): ToolImageGroup[] {
  const groups = new Map<string, CallImage[]>()
  for (const tool of timelineTools(turn.body)) {
    // A call with a page shows its images there, or in its place when the page cannot show (`ResultFrames`).
    if (!tool.images?.length || toolImagePlace(tool) !== 'thread' || tool.page) continue
    groups.set(tool.name, [...(groups.get(tool.name) ?? []), ...callImages(tool)])
  }
  return [...groups].map(([name, images]) => ({ name, images }))
}

/** One row: its thumbnails, how many more there are, and where the large view, which holds the kept images only, opens. */
export interface Thumbnails {
  /** `at`: the image's place in `kept`; absent for one that was not kept. */
  shown: Array<CallImage & { at?: number }>
  /** The N of "+N", 0 for none. */
  more: number
  /** Where "+N" opens the large view; absent when none of those images was kept. */
  moreAt?: number
  kept: Array<CallImage & { image: KeptImage }>
}

const isKept = (image: CallImage): image is CallImage & { image: KeptImage } => 'file' in image.image

export function thumbnails(images: CallImage[]): Thumbnails {
  const kept = images.filter(isKept)
  const place = (image: CallImage) => {
    const at = kept.findIndex((k) => k.id === image.id)
    return at < 0 ? {} : { at }
  }
  const hidden = images.slice(THUMBNAILS_MAX)
  const firstHidden = hidden.find(isKept)
  return {
    shown: images.slice(0, THUMBNAILS_MAX).map((image) => ({ ...image, ...place(image) })),
    more: hidden.length,
    ...(firstHidden && { moreAt: place(firstHidden).at }),
    kept
  }
}

/** The box a thumbnail takes, known before it loads so nothing moves; `alone`: the only image of its row. */
export function thumbnailSize(image: ToolImage, alone: boolean): { width: number; height: number } {
  if ('lost' in image) return { width: 153, height: THUMBNAIL_HEIGHT }
  const height = alone ? Math.max(ALONE_HEIGHT_MIN, Math.min(ALONE_HEIGHT, image.height)) : THUMBNAIL_HEIGHT
  const shape = Math.max(SHAPE_MIN, Math.min(SHAPE_MAX, image.width / image.height))
  return { width: Math.round(height * shape), height }
}

/** Why an image was not kept, under "Not kept". */
export function lostReason({ lost, bytes }: LostImage): string {
  switch (lost) {
    case 'too-large':
      return `too large, ${formatSize(bytes)}`
    case 'too-many-pixels':
      return 'too many pixels'
    case 'session-full':
      return 'too many images in this session'
    case 'unknown-type':
      return 'not a PNG, JPEG, GIF or WebP'
    case 'unsaved':
      return 'could not be saved'
  }
}

/** The calls of one MCP server in a turn that came with a page: one frame, a tab each. */
export interface PageGroup {
  server: string
  calls: ToolItem[]
}

/** A turn's calls with a page, by server, in the order each server first answered with one (a subagent's have none). */
export function turnPages(turn: Turn): PageGroup[] {
  const groups = new Map<string, ToolItem[]>()
  for (const tool of timelineTools(turn.body)) {
    if (!tool.page || tool.parent) continue
    groups.set(tool.page.server, [...(groups.get(tool.page.server) ?? []), tool])
  }
  return [...groups].map(([server, calls]) => ({ server, calls }))
}

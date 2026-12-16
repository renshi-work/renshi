/** The bounds on a page, whatever it or its server does. Sizes in bytes or characters, times in ms. */
export const LIMITS = {
  /** A page's HTML. A page may carry its whole code (a map, a 3D view). */
  pageBytes: 10_000_000,
  /** Addresses served at a time, all chats together. */
  pages: 100,
  /** The frame's height: a taller page scrolls inside it. */
  height: 560,
  /** One message from the page. */
  messageSize: 1_000_000,
  /** One message to it: the tool's input or result, images included. */
  resultSize: 20_000_000,
  /** Messages a second, and at once. */
  messageRate: 100,
  messageBurst: 300,
  /** Messages over the rate before the page is closed. */
  floodDrops: 1000,
  /** Tool calls and reads of the page: a second, at once, and unanswered. */
  callRate: 2,
  callBurst: 10,
  callsOpen: 4,
  /** What it may put in the message box. */
  draftSize: 10_000,
  linkSize: 8192,
  /** Loading, until it says it is ready. */
  readyMs: 20_000,
  /** With its result: until one that says it has no height is given up, and one that says nothing of it is shown. */
  emptyMs: 10_000,
  unsizedMs: 1000,
  /** Told it is closing, until it is closed. */
  teardownMs: 500,
  /** How long a press allows the one link or draft it was for. */
  pressMs: 1000,
  /** The page's request may arrive before main's word of the press. */
  pressWaitMs: 150
} as const

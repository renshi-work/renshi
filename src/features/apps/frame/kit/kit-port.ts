import type { FramePort } from '../port'

/**
 * The port the kit's own components ask through (the modules the frame build swaps for the window's clients,
 * main/frame-bundle.ts `FRAME_SUBSTITUTES`). Set once the parent connects; a call made before waits for it.
 */
let port: FramePort | undefined
const waiting: ((port: FramePort) => void)[] = []

export function setKitPort(next: FramePort) {
  port = next
  for (const resolve of waiting.splice(0)) resolve(next)
}

export function kitPort(): Promise<FramePort> {
  return port ? Promise.resolve(port) : new Promise((resolve) => waiting.push(resolve))
}

import { createContext, destroyContext, domToCanvas } from 'modern-screenshot'
import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import {
  BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, getFirstEncodableVideoCodec,
} from 'mediabunny'

export type ExportFormat = 'gif' | 'mp4'

export interface ExportOptions {
  /** The element to film. */
  node: HTMLElement
  format: ExportFormat
  /** Number of steps; playback time runs from 0 to n. */
  n: number
  /** Seconds of video per unit of playback time (one step). */
  secondsPerStep: number
  /** Move the app to playback time t and resolve once it has rendered. */
  renderAt: (t: number) => Promise<void>
  onProgress: (done: number, total: number) => void
  signal: AbortSignal
}

/** Seconds to hold the final frame so viewers can read the end state. */
const END_HOLD = 2
/** Frames per second, and the widest frame, for each format. GIFs stay small enough to share. */
const SETTINGS = { gif: { fps: 10, maxWidth: 900 }, mp4: { fps: 24, maxWidth: 1920 } }

/**
 * Films the app frame by frame at exact playback times, so the result is smooth no matter
 * how long each frame takes to capture. Returns the encoded file.
 */
export async function exportAnimation(o: ExportOptions): Promise<Blob> {
  const { fps, maxWidth } = SETTINGS[o.format]
  const playSeconds = o.n * o.secondsPerStep
  const total = Math.ceil((playSeconds + END_HOLD) * fps)

  // Fix the output size from the element's current size (the caller hides the controls first), rounded to even numbers for video codecs.
  const rect = o.node.getBoundingClientRect()
  const scale = Math.min(o.format === 'mp4' ? 2 : 1, maxWidth / rect.width)
  const width = Math.floor((rect.width * scale) / 2) * 2
  const height = Math.floor((rect.height * scale) / 2) * 2
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: o.format === 'gif' })!
  const background = getComputedStyle(document.body).backgroundColor

  // One capture context for all frames: styles and resources are prepared once and reused.
  const context = await createContext(o.node, { scale, backgroundColor: background, font: false, autoDestruct: false })
  const capture = async (t: number) => {
    await o.renderAt(t)
    const shot = await domToCanvas(context)
    ctx.fillStyle = background
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(shot, 0, 0, width, height)
  }
  const timeAt = (f: number) => Math.min(o.n, f / fps / o.secondsPerStep)
  const check = () => {
    if (o.signal.aborted) throw new DOMException('Export cancelled', 'AbortError')
  }

  try {
    return await encode()
  } finally {
    destroyContext(context)
  }

  async function encode(): Promise<Blob> {
  if (o.format === 'gif') {
    const gif = GIFEncoder()
    const delay = Math.round(1000 / fps)
    for (let f = 0; f < total; f++) {
      check()
      await capture(timeAt(f))
      const { data } = ctx.getImageData(0, 0, width, height)
      const palette = quantize(data, 256)
      gif.writeFrame(applyPalette(data, palette), width, height, { palette, delay, repeat: 0 })
      o.onProgress(f + 1, total)
    }
    gif.finish()
    return new Blob([gif.bytes().slice()], { type: 'image/gif' })
  }

  if (typeof VideoEncoder === 'undefined') {
    throw new Error('This browser cannot encode video. Try GIF, or use a current Chrome, Edge, Safari or Firefox.')
  }
  const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height })
  if (!codec) throw new Error('This browser has no video encoder for this size. Try GIF instead.')
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
  const source = new CanvasSource(canvas, { codec, quality: QUALITY_HIGH })
  output.addVideoTrack(source, { frameRate: fps })
  await output.start()
  try {
    for (let f = 0; f < total; f++) {
      check()
      await capture(timeAt(f))
      await source.add(f / fps, 1 / fps)
      o.onProgress(f + 1, total)
    }
    await output.finalize()
  } catch (e) {
    await output.cancel()
    throw e
  }
  return new Blob([output.target.buffer!], { type: 'video/mp4' })
  }
}

/** Waits for React to commit a state change and the browser to paint it. */
export const nextPaint = () =>
  new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))

type DownloadsNs = { save: (r: { filename: string; data: Blob }) => Promise<unknown> }
type ClaudeHost = { use: (name: string) => Promise<DownloadsNs | null> }
let downloads: Promise<DownloadsNs | null> | null = null

/** When the app runs inside a Claude artifact, saves go through its downloads capability. */
export function initDownloads() {
  const host = (window as unknown as { claude?: ClaudeHost }).claude
  if (host?.use) downloads = host.use('downloads').catch(() => null)
}

export async function saveFile(blob: Blob, filename: string): Promise<void> {
  if (!downloads) initDownloads()
  const ns = downloads
    ? await Promise.race([downloads, new Promise<null>((r) => setTimeout(() => r(null), 3000))])
    : null
  if (ns) {
    try {
      await ns.save({ filename, data: blob })
    } catch (e) {
      // Inside Claude only common file types can be saved; plain-text formats fall back to .txt.
      if ((e as { code?: string }).code !== 'rejected_extension' || !/\.(mmd|puml|dbml|sql)$/.test(filename)) throw e
      await ns.save({ filename: `${filename}.txt`, data: blob })
    }
    return
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

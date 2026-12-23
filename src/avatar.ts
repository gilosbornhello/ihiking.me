// The user's own figure. A small redrawn picture and the chosen presets stay in this
// browser. The original file, its name and its metadata are never kept.
import { hatStyles, packStyles, plain, presets, type Look, type Portrait } from './look'

export const avatarKey = 'ihiking:avatar:1'
export const portraitSize = 256
export const limits = { bytes: 20 * 1024 * 1024, pixels: 60_000_000, stored: 120_000 }
export type Avatar = { look: Look; picture?: string }
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const counts: Record<keyof Look, number> = {
  skin: presets.skin.length,
  coat: presets.coat.length,
  pack: presets.pack.length,
  hat: presets.hat.length,
  hatStyle: hatStyles.length,
  packStyle: packStyles.length,
}
const picture = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/]+=*$/
// Anything unexpected in storage falls back to the default figure.
export function parse(text: string | null): Avatar | undefined {
  try {
    const raw = JSON.parse(text ?? 'null')
    if (!raw || typeof raw !== 'object') return
    const look = { ...plain }
    for (const key of Object.keys(counts) as (keyof Look)[])
      if (Number.isInteger(raw[key]) && raw[key] >= 0 && raw[key] < counts[key]) look[key] = raw[key]
    const ok = typeof raw.picture === 'string' && raw.picture.length <= limits.stored && picture.test(raw.picture)
    return { look, picture: ok ? raw.picture : undefined }
  } catch {
    return
  }
}
export function load(store: () => Store): Avatar | undefined {
  try {
    return parse(store().getItem(avatarKey))
  } catch {
    return
  }
}
// False when the browser keeps nothing, as in some private windows.
export function save(store: () => Store, { look, picture }: Avatar) {
  try {
    store().setItem(avatarKey, JSON.stringify({ ...look, picture }))
    return true
  } catch {
    return false
  }
}
export function clear(store: () => Store) {
  try {
    store().removeItem(avatarKey)
    return store().getItem(avatarKey) === null
  } catch {
    return false
  }
}
export function refusal(file: { type: string; size: number }) {
  if (file.type && !file.type.startsWith('image/')) return '这不是图片，请选 JPG、PNG 或 WebP。形象没有改变。'
  if (!file.size) return '这个文件是空的，请换一张。形象没有改变。'
  if (file.size > limits.bytes) return '图片超过 20 MB，请先裁小再选。形象没有改变。'
}

export type Crop = { zoom: number; x: number; y: number }
// The square of the source that the circle shows. x and y run from -1 to 1.
export function cropBox(w: number, h: number, { zoom, x, y }: Crop) {
  const size = Math.min(w, h) / zoom
  return { size, left: ((w - size) * (1 + x)) / 2, top: ((h - size) * (1 + y)) / 2 }
}
export function square(source: CanvasImageSource, w: number, h: number, crop: Crop): Portrait {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = portraitSize
  const { size, left, top } = cropBox(w, h, crop)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  // Under a picture with transparent parts, and outside the circle: what the user
  // framed out must not stay in the corners of the kept picture.
  ctx.fillStyle = '#dfe6e2'
  ctx.fillRect(0, 0, portraitSize, portraitSize)
  ctx.beginPath()
  ctx.arc(portraitSize / 2, portraitSize / 2, portraitSize / 2, 0, Math.PI * 2)
  ctx.clip()
  ctx.drawImage(source, left, top, size, size, 0, 0, portraitSize, portraitSize)
  return canvas
}
const jpeg = 'data:image/jpeg;base64,'
// WebKit writes an Exif block of its own into every JPEG it encodes. This drops APP1
// (Exif, XMP) and comments from the segments ahead of the image data. Everything else,
// colour profiles included, is copied as it is. Anything unexpected returns unchanged.
function bare(data: string) {
  if (!data.startsWith(jpeg)) return data
  try {
    const raw = atob(data.slice(jpeg.length))
    if (!raw.startsWith('\xff\xd8')) return data
    let kept = '\xff\xd8'
    for (let at = 2; ; ) {
      const start = at
      if (raw.charCodeAt(at) !== 0xff) return data
      // A marker may follow any number of fill bytes.
      while (raw.charCodeAt(at) === 0xff) at++
      const marker = raw.charCodeAt(at)
      const length = raw.charCodeAt(at + 1) * 256 + raw.charCodeAt(at + 2)
      // Markers below C0 and D0 to D9 carry no length and do not belong here.
      if (!(marker >= 0xc0) || (marker >= 0xd0 && marker <= 0xd9)) return data
      at += 1 + length
      if (!(length >= 2 && at <= raw.length)) return data
      // The image data starts here and is never searched for segments.
      if (marker === 0xda) {
        if (!raw.includes('\xff\xd9', at) || kept.length === start) return data
        return jpeg + btoa(kept + raw.slice(start))
      }
      if (marker !== 0xe1 && marker !== 0xfe) kept += raw.slice(start, at)
    }
  } catch {
    return data
  }
}
// Drawing the pixels again leaves camera, place and time behind.
export const encode = (portrait: Portrait) => bare(portrait.toDataURL('image/jpeg', 0.86))
export async function decode(data: string): Promise<Portrait | undefined> {
  try {
    const bytes = Uint8Array.from(atob(data.slice(data.indexOf(',') + 1)), (c) => c.charCodeAt(0))
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
    const portrait = square(image, image.width, image.height, { zoom: 1, x: 0, y: 0 })
    image.close()
    return portrait
  } catch {
    return
  }
}

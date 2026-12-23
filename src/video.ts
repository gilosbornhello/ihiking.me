// What this browser can record and play, and how a finished file is handed over.
const kinds = [
  'video/mp4;codecs=avc1.42E01F',
  'video/mp4;codecs=avc1.4D401F',
  'video/mp4;codecs=avc1.640028',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
]
export const recordable = (records: (type: string) => boolean, plays: (type: string) => boolean) =>
  kinds.filter((k) => records(k) && plays(k))
export const describe = (type: string) =>
  /mp4/.test(type) ? (/avc1/.test(type) ? 'MP4 · H.264' : 'MP4') : 'WebM'
export function fileFor(blob: Blob, name: string) {
  const [type] = blob.type.split(';')
  return new File([blob], `${name}-模拟预览.${/mp4/.test(type) ? 'mp4' : 'webm'}`, { type })
}

type Sheet = Partial<Pick<Navigator, 'share' | 'canShare'>>
export function shareable(file: File, by: Sheet) {
  try {
    return !!by.share && !!by.canShare?.({ files: [file] })
  } catch {
    return false
  }
}
// Only ever called from a tap on the save button. The file goes to the system sheet
// of this device. What the user picks there is not reported back.
export async function handOver(file: File, by: Sheet): Promise<'shared' | 'cancelled' | 'failed'> {
  try {
    await by.share!({ files: [file] })
    return 'shared'
  } catch (e) {
    return (e as Error)?.name === 'AbortError' ? 'cancelled' : 'failed'
  }
}

const once = (target: EventTarget, name: string, ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const limit = setTimeout(() => reject(Error(name)), ms)
    const done = (fn: () => void) => () => {
      clearTimeout(limit)
      fn()
    }
    const fail = done(() => reject(Error('error')))
    target.addEventListener(name, done(resolve), { once: true })
    target.addEventListener('error', fail, { once: true })
    if (signal?.aborted) fail()
    else signal?.addEventListener('abort', fail, { once: true })
  })
// Success means that the file itself decodes here and shows a real picture.
// When aborted it lets go of the file at once.
export async function verify(url: string, least: number, signal?: AbortSignal) {
  const video = document.createElement('video')
  video.muted = video.playsInline = true
  video.preload = 'auto'
  try {
    const loaded = once(video, 'loadeddata', 12000, signal)
    video.src = url
    await loaded
    const seek = async (time: number) => {
      const sought = once(video, 'seeked', 8000, signal)
      video.currentTime = time
      await sought
    }
    // Recorded WebM files do not state their length until the end was visited.
    if (!Number.isFinite(video.duration)) await seek(1e6)
    const seconds = Number.isFinite(video.duration) ? video.duration : video.currentTime
    await seek(seconds / 2)
    const canvas = document.createElement('canvas')
    canvas.width = 36
    canvas.height = 64
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(video, 0, 0, 36, 64)
    const { data } = ctx.getImageData(0, 0, 36, 64)
    const colors = new Set<number>()
    for (let i = 0; i < data.length; i += 4) colors.add(((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4))
    return seconds >= least && video.videoWidth >= 540 && colors.size > 12
      ? { seconds, width: video.videoWidth, height: video.videoHeight }
      : undefined
  } catch {
    return
  } finally {
    video.pause()
    video.removeAttribute('src')
    video.load()
  }
}

// The windows the page opens by itself: the frame they all share, the words to send and the
// text of a report. What is only read after a click is in library.ts.
import type { Destination } from './destinations'
import type { Scope } from './directory'
import { el, icon, tool } from './icons'
import type { Trail } from './model'
import { domestic, regional } from './places'
import { copyText, systemShare } from './report'
import { headline, replies, replyText, shareText } from './stations'

const dialog = el<HTMLDialogElement>('dialog')
const close = tool('close', '关闭', 'X')

// What the route list showed, so that returning to it changes nothing.
export type ListState = {
  scope: Scope
  q: string
  province: string
  city: string
  filter: string
  sort: string
  scenic: boolean
  scroll: number
  matches?: string[]
}
let snapshot: (() => ListState) | undefined
export const keep = (list: () => ListState) => void (snapshot = list)
export const listState = () => (dialog.className === 'library' ? snapshot?.() : undefined)

// Opens the window of a destination. See openWalks in main.ts.
export const walksButton = (d: Destination) =>
  `<button class="spots" data-spot="${d.choices[0].id}" title="查看和对照这几条走法">${icon('MapPin', 13)}${d.words[0]} · ${d.choices.length} 条走法${icon('ChevronRight', 13)}</button>`
export function open(variant: string, title: string, body: string) {
  dialog.className = variant
  dialog.innerHTML = `<div class="heading"><h2 id="modal-title">${title}</h2>${close}</div>${body}`
  dialog.setAttribute('aria-labelledby', 'modal-title')
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
  dialog.querySelector<HTMLButtonElement>('[data-act=close]')!.onclick = () => dialog.close()
}
dialog.addEventListener('click', (e) => {
  if (e.target !== dialog) return
  const b = dialog.getBoundingClientRect()
  if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
    dialog.close()
})

export function locations(trails: Trail[]) {
  const places = el('#places')
  const own = trails.filter(domestic).length
  places.innerHTML = `
    <div class="eyebrow">${icon('Globe2', 18)} iHiking.me</div>
    <h1>全球徒步地图</h1>
    <p>从中国 ${own} 条 3D 路线出发，探索六大洲的山海与古道。</p>
    <div class="collections" aria-label="可浏览的 3D 路线">
      <button data-act="china">${icon('MountainSnow', 21)}中国索引<b>${own}</b>${icon('ChevronRight', 17)}</button>
      <button data-act="jzh">${icon('Footprints', 21)}江浙沪<b>${trails.filter(regional).length}</b>${icon('ChevronRight', 17)}</button>
      <button data-act="world">${icon('Globe2', 21)}海外精选<b>${trails.length - own}</b>${icon('ChevronRight', 17)}</button>
    </div>`
}

// A window of its own on top, so that closing it uncovers the one it came from.
export function manualReport(text: string) {
  const box = document.createElement('dialog')
  box.className = 'information report-copy'
  box.setAttribute('aria-label', '复制现场')
  box.innerHTML = `<div class="heading"><h2>复制现场</h2>${close}</div>
    <div class="reading"><p>浏览器没有允许自动复制。请复制下面的文字，再发给我们。</p>
      <textarea aria-label="现场信息" readonly></textarea>
      <p><button class="copy">复制文字</button></p></div>`
  const field = box.querySelector('textarea')!
  const copy = box.querySelector<HTMLButtonElement>('.copy')!
  const select = () => {
    field.focus()
    field.setSelectionRange(0, text.length)
  }
  field.value = text
  copy.onclick = () => {
    select()
    copy.textContent = document.execCommand('copy') ? '已复制' : '请长按上面的文字复制'
  }
  box.querySelector<HTMLButtonElement>('.tool')!.onclick = () => box.close()
  box.onclose = () => box.remove()
  el('#app').append(box)
  box.showModal()
  select()
}
// The words to send, with four answers to choose from. Nothing leaves this window
// until the user shares or copies it.
export async function sharePanel(
  t: Trail,
  url: string,
  sheet?: Pick<Navigator, 'share'>,
  refused = false,
) {
  // Until the panel is painted, the browser still hands taps to the embedded panorama
  // underneath. So the panorama stops taking them first, and the panel opens after that.
  const player = document.querySelector<HTMLElement>('.host-player')
  if (player) {
    player.style.pointerEvents = 'none'
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
    if (!player.isConnected) return
  }
  document.querySelector<HTMLDialogElement>('.share-panel')?.close()
  const box = document.createElement('dialog')
  box.className = 'information share-panel'
  box.setAttribute('aria-label', '回话与分享')
  box.innerHTML = `<div class="heading"><h2>去不去？</h2>${close}</div>
    <div class="reading">
      <div class="replies" role="group" aria-label="选一句回话">${replies.map((r) => `<button aria-pressed="false">${r}</button>`).join('')}</div>
      <textarea id="share-text" aria-label="要发送的文字" readonly></textarea>
      <div class="send">${sheet ? '<button class="system">分享</button>' : ''}<button id="copy-text"></button></div>
      ${sheet ? '' : `<p>${refused ? '没有自动复制成功。' : ''}微信里点右上角 ··· 发给朋友，或复制文字后粘贴。</p>`}
      <input id="share-url" aria-label="分享链接" readonly>
      <button id="copy-url"></button>
    </div>`
  const get = <T extends HTMLElement>(s: string) => box.querySelector<T>(s)!
  const field = get<HTMLTextAreaElement>('#share-text')
  const link = get<HTMLInputElement>('#share-url')
  const copyWords = get<HTMLButtonElement>('#copy-text')
  const copyLink = get<HTMLButtonElement>('#copy-url')
  const choices = [...box.querySelectorAll<HTMLButtonElement>('.replies button')]
  let text = ''
  const select = (from: HTMLTextAreaElement | HTMLInputElement) => {
    from.focus()
    from.setSelectionRange(0, from.value.length)
  }
  function write(words: string) {
    text = words
    field.value = text + '\n' + url
    copyWords.textContent = '复制文字和链接'
    copyLink.textContent = '只复制链接'
  }
  async function copy(
    from: HTMLTextAreaElement | HTMLInputElement,
    button: HTMLButtonElement,
    name: string,
  ) {
    let done = await copyText(from.value, navigator.clipboard)
    if (!done) {
      select(from)
      // Works without the clipboard permission, which plain http pages never get.
      done = document.execCommand('copy')
    }
    button.textContent = done ? '已复制' : `请长按上面的${name}复制`
  }
  for (const button of choices)
    button.onclick = () => {
      const chosen = button.getAttribute('aria-pressed') !== 'true'
      for (const b of choices) b.setAttribute('aria-pressed', String(chosen && b === button))
      write(chosen ? replyText(t, button.textContent!) : shareText(t))
    }
  copyWords.onclick = () => void copy(field, copyWords, '文字')
  copyLink.onclick = () => void copy(link, copyLink, '链接')
  if (sheet)
    get('.system').onclick = async () => {
      const result = await systemShare({ title: headline(t), text, url }, sheet)
      if (result === 'failed') await copy(field, copyWords, '文字')
    }
  link.value = url
  write(shareText(t))
  get('.tool').onclick = () => box.close()
  box.onclose = () => {
    box.remove()
    if (player && !document.querySelector('.share-panel')) player.style.pointerEvents = ''
  }
  el('#app').append(box)
  box.showModal()
  if (refused) select(field)
  else choices[0].focus()
}

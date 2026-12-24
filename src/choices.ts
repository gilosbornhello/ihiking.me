// The walks of one destination side by side. Loaded once somebody asks for them, with its
// styles in the same file, so that a second try never comes without them.
import css from './choices.css?inline'
import { coverageOf, rangeOf, returnOf, walkOf } from './directory'
import { el } from './icons'
import type { Trail } from './model'
import type { Compared } from './stage'
import { figures } from './stations'

type Desk = {
  // In the order shown.
  trails: Trail[]
  // The route on the map, if it is one of these.
  main: () => Trail | undefined
  compared: () => string | undefined
  // With restore, ground around the map that is missing is loaded as well.
  compare: (id: string, restore: boolean) => Promise<Compared>
  uncompare: () => void
  // Give up a line that is still being loaded.
  forget: () => void
  view: (t: Trail) => void
}
// Said only where the tracks prove it. qa/v6.test.mjs compares their ends.
const joined = '五云山经十里琅珰的终点，就是老和山游步道的起点，在北高峰附近。其他路线之间的接驳尚未核实。'
const reasons = {
  'not-ready': '地图还没载完，画不了',
  'not-grouped': '不能与当前路线对照',
  'no-surroundings': '外围地形没有载入，画不了',
  unread: '没有读到',
  invalid: '轨迹不完整，画不了',
}
const cell = (name: string, value: string, unit = '') =>
  `<div><dt>${name}</dt><dd>${value}${unit && ` <small>${unit}</small>`}</dd></div>`

export function walks(body: HTMLElement, say: HTMLElement, desk: Desk) {
  const dialog = el<HTMLDialogElement>('dialog')
  if (!document.querySelector('#choices-style')) {
    const style = document.createElement('style')
    style.id = 'choices-style'
    style.textContent = css
    document.head.append(style)
  }
  // The latest request. An older one has nothing more to say.
  let asking: object | undefined
  // This window has said that the ground around is missing. Whoever asks again wants it.
  let lacking = false
  const tell = (html: string) => (say.innerHTML = html)

  function card(t: Trail, main?: Trail) {
    const { length, ascent, gap } = figures(t)
    const current = t === main
    const second = !current && t.id === desk.compared()
    const role = current
      ? '<span><i></i>当前路线</span>'
      : second
        ? '<span><i class="dashed"></i>对照中</span>'
        : ''
    const pick = second
      ? `<button data-cancel aria-label="取消对照${t.name}">取消对照</button>`
      : `<button data-compare="${t.id}" aria-label="对照${t.name}">对照</button>`
    return `<li data-choice="${t.id}"${current ? ' aria-current="true"' : ''}>
      <div class="who"><div><h3>${t.name}</h3>${role}</div>
      ${current ? '' : `<button data-view="${t.id}" aria-label="查看${t.name}">查看</button>${main ? pick : ''}`}</div>
      <p>${coverageOf(t)} · ${rangeOf(walkOf(t.id))}</p>
      <dl>${cell('本段里程', length, 'km')}${ascent ? cell('估算爬升', ascent, 'm') : cell('估算爬升', '未知')}${gap ? cell('最长未拍', gap.replace(' km', ''), 'km') : cell('最长未拍', '整段')}${cell('照片', String(t.photoCount ?? 0), '张')}</dl></li>`
  }
  function draw() {
    if (!body.isConnected || !dialog.open) return
    const main = desk.main()
    const backs = new Set(desk.trails.map((t) => returnOf(walkOf(t.id))))
    const back = backs.size === 1 ? `返程都${[...backs][0]}。` : ''
    const held = document.activeElement as HTMLElement | null
    const from = held?.closest?.<HTMLElement>('[data-choice]')?.dataset.choice
    body.className = 'walks'
    body.innerHTML = `<p>起点各不相同，${back}${joined}</p>
      ${main ? '' : '<p>先查看其中一条，再选另一条对照。</p>'}
      <ul>${desk.trails.map((t) => card(t, main)).join('')}</ul>
      <p>剖面、里程、实景、成片和分享都只跟当前路线，分享链接不带对照线。外围为高程示意。</p>
      <p class="warning">仅供预览，不能用于导航。</p>`
    // The button in use was replaced. Its row has the one to go on with.
    if (from) body.querySelector<HTMLElement>(`[data-choice="${from}"] button:last-of-type`)?.focus()
    tell('')
  }
  async function compare(t: Trail) {
    const mine = (asking = {})
    tell(`正在读取${t.name}… <button data-hush>取消</button>`)
    const result = await desk.compare(t.id, lacking)
    if (asking !== mine) return
    asking = undefined
    if (result.state === 'drawn') return dialog.close()
    if (result.state === 'stale') return tell('')
    lacking ||= result.reason === 'no-surroundings'
    tell(
      `<span>${t.name}${reasons[result.reason]}。地图没有变。</span><button data-compare="${t.id}">重试</button><button data-hush>取消</button>`,
    )
  }
  function hush() {
    if (asking) desk.forget()
    asking = undefined
    tell('')
  }
  body.onclick = say.onclick = (e) => {
    const { view, compare: other, cancel, hush: quiet } =
      (e.target as Element).closest('button')?.dataset ?? {}
    const find = (id: string) => desk.trails.find((t) => t.id === id)!
    if (view) desk.view(find(view))
    else if (other) void compare(find(other))
    else if (cancel != null) {
      hush()
      desk.uncompare()
    } else if (quiet != null) hush()
  }
  dialog.addEventListener('close', hush, { once: true })
  draw()
  return draw
}

import { closureSentence, closuresOf } from './closures'
import css from './discover.css?inline'
import { coverageOf, localRoutes, placeOf, rangeOf, walkOf } from './places'
import {
  blank,
  choices,
  groundGap,
  keys,
  minutesOf,
  openingLine,
  origins,
  readConditions,
  sizeOf,
  sortOut,
  withClosures,
  wording,
  writeConditions,
  type Conditions,
  type Fact,
  type Key,
  type Stop,
  type Verdict,
} from './find'
import { icon, meters, tool } from './icons'
import type { Trail } from './model'
import { copyText, systemShare } from './report'
import { coverage, figures, gapLine } from './stations'

// The window of 发现下一站. Its rules are in find.ts, its place in the history in main.ts.
type Row = Stop & { trail: Trail; name: string }
type Sheet = Pick<Navigator, 'share'>
const metres = (m: number) => (m < 1000 ? m + ' m' : (m / 1000).toFixed(1) + ' km')

function rowsOf(trails: Trail[], facts: Record<string, Fact>): Row[] {
  return localRoutes(trails).flatMap((trail) => {
    const fact = facts[trail.id]
    if (!fact) return []
    return { ...withClosures(fact, closuresOf(trail.id), closureSentence), id: trail.id, ...sizeOf(trail), trail, name: trail.name }
  })
}

function driveLine(t: Stop, now: Conditions) {
  const minutes = minutesOf(t, now)
  // A reminder about the last stretch of road belongs right beside the minutes.
  const notes = [minutes == null && t.why, t.note].map((x) => (x ? `<em>${x}</em>` : '')).join('')
  return `<span class="drive"><small>车程</small>${minutes == null ? '<strong class="unsure">未知</strong>' : `<strong>约 ${minutes} 分钟</strong>`}${notes}</span>`
}
function groundLine(t: Stop) {
  const bar = t.ground.map((m, i) => (m ? `<i class="g${i}" style="flex:${m}"></i>` : '')).join('')
  const words = ['铺装', '台阶', '土石'].flatMap((name, i) => (t.ground[i] ? `${name} ${metres(t.ground[i])}` : [])).join(' · ')
  const gap = groundGap(t)
  return `<span class="under"><small>${gap ? `<b>${gap}</b>` : '路面　'}${words}</small><span class="surface" aria-hidden="true">${bar}</span></span>`
}
function wayIn(t: Stop) {
  if (!t.walkIn) return '到起点怎么走未核实'
  const [far, climb] = t.walkIn
  const high = t.above >= 100 && climb == null ? `起点比本段最低处高 ${t.above} m` : ''
  if (!far) return high
  return `停车后先走 ${metres(far)}${climb == null ? `，爬升未知${high && '。' + high}` : `、爬 ${climb} m`}`
}
// Everything else that is known, one line each. The button says how many there are.
function asides(t: Row, opening: string) {
  const words = t.words
    .filter(([name]) => name !== '未知' || t.share)
    .map(([name, m]) => `${name} ${metres(m)}`)
    .join(' · ')
  return [
    t.parking ? `停车：${t.parking}` : '停车未核实',
    ...t.more,
    t.share && `路面明细：${words}${t.softSteps ? `（台阶里 ${metres(t.softSteps)} 是土石）` : ''}`,
    t.seen && `${t.seen}，只代表拍到的地方，不算标注`,
    // Finding nothing is not the same as knowing that it is open.
    !t.limits.length && !t.more.length && !t.paused && '没查到限制，不等于确认开放',
    opening,
    gapLine(t.trail) ||
      (coverage(t.id, t.trail.length)?.empty ? '路线上没有实拍，只有周边画面' : '有实拍，缺口位置未知'),
    `${t.trail.region} · ${placeOf(t.trail)}`,
  ].filter((x): x is string => !!x)
}
function entry({ t, lacks }: Verdict, now: Conditions, open: boolean) {
  const { trail, name } = t as Row
  const kind = coverageOf(trail)
  const walk = walkOf(t.id)
  const way = wayIn(t)
  const opening = openingLine(t.checked, new Date())
  // Too old to be left behind the button.
  const old = opening.includes('没有核对')
  const more = asides(t as Row, old ? '' : opening)
  // The second button stands beside the first, not in it: it never opens the route.
  return `<div class="card"><button class="entry" data-id="${t.id}" data-local="true">
    <img src="/covers/${t.id}.jpg" loading="lazy" alt="" width="78" height="56">
    <span class="entry-title">${name} <span class="kind" data-coverage="${kind}">${kind}${kind === '全线' ? '' : '，不是全程'}</span>
      <small class="ends">${rangeOf(walk)} · ${walk.back}</small>
      ${t.paused && `<small><b>${t.paused}</b></small>`}
      ${driveLine(t, now)}
      <span class="effort"><span><small>本段</small><strong>${figures(trail).length} km</strong></span><span><small>估算爬升</small>${t.up == null ? '<strong class="unsure">未知</strong>' : `<strong>${meters(t.up)} m</strong>`}</span>${way && `<small class="way">${way}</small>`}</span>
      ${groundLine(t)}
      ${(old ? [...t.limits, opening] : t.limits).map((x) => `<small class="remark">${x}</small>`).join('')}
      ${lacks.length ? `<small class="remark">不能确认：${lacks.join('、')}</small>` : ''}</span>
    ${icon('ChevronRight', 17)}</button>
    <button class="more" aria-expanded="${open}" aria-controls="more-${t.id}" aria-label="${name}，另有 ${more.length} 条提醒">另有 ${more.length} 条提醒${icon('ChevronDown', 15)}</button>
    <ul class="asides" id="more-${t.id}"${open ? '' : ' hidden'}>${more.map((x) => `<li>${x}</li>`).join('')}</ul></div>`
}

// What the window showed, so that returning to it changes nothing. Kept in the history of
// this tab only: the address leaves out where someone sets out from.
export type Found = { now?: Conditions; scroll?: number; id?: string; open?: string[] }
export function discover(
  dialog: HTMLDialogElement,
  trails: Trail[],
  facts: Record<string, Fact>,
  search: string,
  start: Found,
  by: {
    changed: (now: Conditions, search: string) => void
    report: (button: HTMLButtonElement) => void
    sheet: () => Sheet | undefined
  },
) {
  // In the same file as the script, so that a second try never comes without them.
  if (!document.querySelector('#discover-style')) {
    const style = document.createElement('style')
    style.id = 'discover-style'
    style.textContent = css
    document.head.append(style)
  }
  const link = readConditions(new URLSearchParams(search))
  let { now, notes } = start.now ? { now: start.now, notes: [] as string[] } : link
  const rows = rowsOf(trails, facts)
  // The cards whose other remarks are shown.
  const open = new Set(start.open)
  const body = dialog.querySelector('.finder')!
  const menu = (key: Key, first: string, values: readonly string[], label = '') =>
    `<select name="${key}"${label && ` aria-label="${label}"`}><option value="">${first}</option>${values
      .map((v) => `<option value="${v}">${wording(key, v)}</option>`)
      .join('')}</select>`
  const places = origins.map(([id]) => id)
  body.innerHTML = `
    <form class="ask" aria-label="条件">
      <div class="sentence"><span>从</span><label class="pick">${menu('from', '选出发点', places, '出发点')}</label><span>开车</span><label class="pick">${menu('within', '选时长', choices.within, '车程上限')}</label></div>
      <div class="bounds">
        <label class="pick"><small>里程</small>${menu('km', '不限', choices.km)}</label>
        <label class="pick"><small>爬升</small>${menu('up', '不限', choices.up)}</label>
        <label class="pick"><small>路面</small>${menu('avoid', '都可以', choices.avoid)}</label>
      </div>
      <div class="count"><span role="status"></span><button type="button">清除条件</button></div>
      <div class="legend" aria-label="路面图例"><div><i></i>铺装：沥青、混凝土、砖、块石</div><div><i class="g1"></i>台阶</div><div><i class="g2"></i>土石：土路、碎石、天然地面</div><div><i class="g3"></i>地图没有标注，未知</div></div>
    </form>
    <div class="results" tabindex="-1"></div>
    <small class="note">里程和爬升上限含停车后走到起点的路。只算图示这一段，不代表全程。仅供预览，不能用于导航。</small>`
  const form = body.querySelector<HTMLFormElement>('.ask')!
  const results = body.querySelector<HTMLElement>('.results')!
  const status = body.querySelector('.count span')!
  const clear = body.querySelector<HTMLButtonElement>('.count button')!
  const field = (key: Key) => form.elements.namedItem(key) as HTMLSelectElement

  function draw() {
    for (const key of keys) {
      field(key).value = now[key]
      field(key).classList.toggle('set', !!now[key])
    }
    const { yes, unknown, no } = sortOut(rows, now)
    status.textContent = `符合 ${yes.length} · 未知 ${unknown.length} · 不符合 ${no.length}`
    clear.hidden = !now.km && !now.up && !now.avoid
    const missing = [!now.from && '出发点', !now.within && '时长'].filter(Boolean).join('和')
    const none = missing
      ? `先选${missing}，才能比车程。`
      : unknown.length
        ? '没有一条能确认符合。可以放宽条件，或看看下面资料不全的。'
        : '没有一条符合，试试放宽条件。'
    const reasons = new Map<string, number>()
    for (const why of no.flatMap((v) => v.why)) reasons.set(why, (reasons.get(why) ?? 0) + 1)
    const shut = no.filter(({ t }) => t.closed).map(({ t }) => `${(t as Row).name}：${t.closed}`)
    const list = (verdicts: Verdict[]) => verdicts.map((v) => entry(v, now, open.has('more-' + v.t.id))).join('')
    results.innerHTML = `<div class="alert" role="alert"${notes.length ? '' : ' hidden'}></div>
      <p class="basis">车程是自驾估算，不含拥堵 · ${rows.find((t) => t.day)!.day} 计算</p>
      <section class="yes"><h3>符合条件 <b>${yes.length}</b></h3>${list(yes) || `<p class="none">${none}</p>`}</section>
      ${unknown.length ? `<section class="unknown"><h3>资料未知 <b>${unknown.length}</b><small>不算符合条件</small></h3>${list(unknown)}</section>` : ''}
      ${no.length ? `<p class="rest">另有 ${no.length} 条已知不符合：${[...reasons].map(([why, n]) => `${why} ${n}`).join('，')}。一条可能占几项。</p>` : ''}
      ${shut.map((x) => `<p class="rest closed"><b>${x}</b></p>`).join('')}
      <p class="rest">道路、路面和车程用的路网 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap 贡献者</a>，ODbL 1.0。没算好的一律写未知。<a href="/find-sources.json" target="_blank" rel="noopener">每条的来源和日期</a></p>
      <p class="rest"><button type="button">报告问题</button></p>`
    // What a link said goes in as text, never as markup.
    for (const note of notes) {
      const p = document.createElement('p')
      p.textContent = note
      results.querySelector('.alert')!.append(p)
    }
    const report = results.querySelector<HTMLButtonElement>('.rest button')!
    report.onclick = () => by.report(report)
  }
  results.onclick = (e) => {
    const button = (e.target as Element).closest<HTMLButtonElement>('.more')
    if (!button) return
    const list = button.nextElementSibling as HTMLElement
    list.hidden = open.delete(list.id)
    if (!list.hidden) open.add(list.id)
    button.setAttribute('aria-expanded', String(!list.hidden))
  }
  form.onsubmit = (e) => e.preventDefault()
  function change(next: Conditions) {
    now = next
    notes = []
    by.changed(now, writeConditions(now))
    draw()
    results.scrollTop = 0
  }
  form.onchange = () =>
    change(Object.fromEntries(keys.map((key) => [key, field(key).value])) as Conditions)
  clear.onclick = () => {
    change({ ...blank, from: now.from, within: now.within })
    field('km').focus()
  }
  const send = document.createElement('button')
  send.type = 'button'
  send.className = 'send-find'
  send.innerHTML = icon('Share2', 17) + '发给朋友'
  send.onclick = () => shareFind(dialog, now, rows, by.sheet())
  dialog.querySelector('.heading .send-find')?.remove()
  dialog.querySelector('.heading .tool')!.before(send)
  draw()
  results.scrollTop = start.scroll ?? 0
  if (start.id)
    results.querySelector<HTMLElement>(`[data-id="${start.id}"]`)?.focus({ preventScroll: true })
  return (): Found => ({ now, scroll: results.scrollTop, open: [...open] })
}

function message(now: Conditions, rows: Row[], withOrigin: boolean) {
  const { yes, unknown } = sortOut(rows, now)
  const from = withOrigin ? `从${wording('from', now.from)}` : ''
  const parts = [
    now.within ? `${from}开车 ${wording('within', now.within)}` : from && from + '出发',
    now.km && '里程 ' + wording('km', now.km),
    now.up && '爬升 ' + wording('up', now.up),
    now.avoid && wording('avoid', now.avoid),
  ].filter(Boolean)
  const found =
    withOrigin && now.within
      ? `能确认符合 ${yes.length} 条，另有 ${unknown.length} 条资料未知。`
      : '选好你的出发点，再看有哪些。'
  return `发现下一站：${parts.join('，') || '还没选条件'}。${found}车程是自驾估算，不含拥堵。`
}
function shareFind(parent: HTMLElement, now: Conditions, rows: Row[], sheet?: Sheet) {
  const box = document.createElement('dialog')
  // main.ts closes every share panel when the page moves on.
  box.className = 'information share-panel find-share'
  box.setAttribute('aria-label', '发给朋友')
  box.innerHTML = `<div class="heading"><h2>发给朋友</h2>${tool('close', '关闭', 'X')}</div>
    <div class="reading"><textarea aria-label="要发送的文字" readonly></textarea>
      ${now.from ? `<label><input type="checkbox">带上出发点（${wording('from', now.from)}）</label>` : ''}
      <div class="send">${sheet ? '<button class="system">分享</button>' : ''}<button class="copy"></button></div></div>`
  const area = box.querySelector('textarea')!
  const origin = box.querySelector('input')
  const copy = box.querySelector<HTMLButtonElement>('.copy')!
  let text = ''
  let url = ''
  function fill() {
    text = message(now, rows, !!origin?.checked)
    url = location.origin + '/' + writeConditions(now, !!origin?.checked)
    area.value = text + '\n' + url
    copy.textContent = '复制文字和链接'
  }
  async function put() {
    let done = await copyText(area.value, navigator.clipboard)
    if (!done) {
      area.focus()
      area.setSelectionRange(0, area.value.length)
      done = document.execCommand('copy')
    }
    copy.textContent = done ? '已复制' : '请长按上面的文字复制'
  }
  fill()
  if (origin) origin.onchange = fill
  copy.onclick = () => void put()
  const system = box.querySelector<HTMLButtonElement>('.system')
  if (system)
    system.onclick = async () => {
      if ((await systemShare({ title: '发现下一站', text, url }, sheet!)) === 'failed') await put()
    }
  box.querySelector<HTMLButtonElement>('.tool')!.onclick = () => box.close()
  box.onclose = () => box.remove()
  parent.after(box)
  box.showModal()
}

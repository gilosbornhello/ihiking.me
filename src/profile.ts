import { el, icon, km, meters } from './icons'
import { clamp, lerp, type Trail } from './model'
import type { Stage } from './stage'
import { coverage } from './stations'

export const compact = () => matchMedia('(max-width:760px), (max-height:530px)').matches
// Shape and label tell the lanes apart. Stretches without a mark have no picture.
function lane(name: string, metres: number[], length: number) {
  if (!metres.length) return ''
  const marks = metres.map((m) => `<i style="left:${((m / length) * 100).toFixed(3)}%"></i>`)
  return `<div data-lane="${name}"><b>${name}</b>${marks.join('')}</div>`
}

export function profile(t: Trail, stage: Stage, moved: () => void) {
  const host = el('#profile')
  const n = t.profile.length - 1
  const span = Math.max(1, t.peak - t.low)
  const y = (a: number) => 94 - (88 * (a - t.low)) / span
  const points = t.profile
    .map((alt, i) => ((400 * i) / n).toFixed(1) + ',' + y(alt).toFixed(2))
    .join(' ')
  const views = coverage(t.id, t.length)
  const lanes = views && !views.empty
  const about = views?.empty
    ? '整段没有站内实景，所以剖面上没有标记。'
    : `最长无实拍 ${views?.gap} · 位置按拍摄坐标推算`
  host.innerHTML = `
    <div class="profile-title">${icon('ChartArea', 17)}海拔剖面
      <span id="sample"></span><button data-act="fold" aria-expanded="true" aria-label="收起或展开海拔剖面">${icon('ChevronDown', 18)}${icon('ChartArea', 19)}</button>
    </div>
    <div class="graph${lanes ? ' with-lanes' : ''}">
      <div class="levels"><span>${meters(t.peak)} m</span><span>${meters(t.low)} m</span></div>
      <div class="plot">
        <svg viewBox="0 0 400 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="fill" x1="0" x2="0" y1="0" y2="1">
              <stop stop-color="currentColor" stop-opacity=".54" />
              <stop offset="100%" stop-color="currentColor" stop-opacity=".025" />
            </linearGradient>
          </defs>
          <path d="M0 6H400M0 50H400M0 94H400" stroke="#ffffff44" fill="none" stroke-dasharray="3 5"/>
          <polygon fill="url(#fill)" points="0,100 ${points} 400,100"/>
          <polyline stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round" points="${points}" vector-effect="non-scaling-stroke"/>
        </svg>
        <div id="cursor" hidden><i></i></div>
        <input id="seek" type="range" aria-label="按里程查看地形" min="0" max="1000" value="0">
        <div class="km"><span>0 km</span><span>${km(t.length * 0.5)}</span><span>本段 ${km(t.length)} km</span></div>
        ${lanes ? `<div class="lanes">${lane('照片', views.photos, t.length)}${lane('全景', views.spheres, t.length)}</div>` : ''}
      </div>
    </div>
    ${views ? `<p class="lane-note">${about}</p>` : ''}`
  const cursor = el('#cursor'),
    sample = el('#sample'),
    seek = el<HTMLInputElement>('#seek')
  const show = (value: number, visible: boolean) => {
    const f = clamp(value)
    const base = Math.min(Math.floor(f * n), n - 1)
    const altitude = lerp(t.profile[base], t.profile[base + 1], f * n - base)
    cursor.hidden = !visible
    cursor.style.left = f * 100 + '%'
    cursor.style.setProperty('--level', y(altitude) + '%')
    const label = km(t.length * f) + ' km · ' + meters(altitude) + ' m'
    sample.textContent = visible ? label : ''
    seek.setAttribute('aria-valuetext', label)
  }
  seek.oninput = () => {
    const f = seek.valueAsNumber / 1000
    stage.seek(f)
    show(f, true)
    moved()
  }
  seek.onpointermove = (e) => {
    if (stage.tour || e.buttons) return
    const rect = seek.getBoundingClientRect()
    const f = clamp((e.clientX - rect.x) / rect.width)
    stage.preview(f)
    show(f, true)
  }
  seek.onpointerleave = () => {
    stage.preview()
    show(stage.position, stage.tour || stage.position > 0)
  }
  const folded = compact()
  host.classList.toggle('fold', folded)
  el('[data-act="fold"]').setAttribute('aria-expanded', String(!folded))
  return (progress: number) => {
    seek.value = String(Math.round(progress * 1000))
    show(progress, stage.tour || progress > 0)
  }
}

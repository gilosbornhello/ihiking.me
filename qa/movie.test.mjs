// 我的形象与智能成片：选镜、镜头、落地、完播判断、头像存储和文件交付。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { Vector3 } from 'three'
import { build } from 'vite'
import { avatarKey, clear, cropBox, encode, limits, load, parse, refusal, save } from '../src/avatar.ts'
import { direct, footing, reliefOf, script, tall } from '../src/director.ts'
import { Finish } from '../src/finish.ts'
import { createHiker, faceGeometry } from '../src/hiker.ts'
import { plain } from '../src/look.ts'
import { trace } from '../src/model.ts'
import * as shots from '../src/shots.ts'
import { describe, fileFor, handOver, recordable, shareable, verify } from '../src/video.ts'

const { choose } = shots

const raw = (name) => readFileSync(new URL('../public/' + name, import.meta.url))
const catalog = JSON.parse(raw('catalog.json'))
const grid = (name) => new Int16Array(new Uint8Array(raw(name)).buffer)
const scene = (id) => {
  const t = catalog.find((t) => t.id === id)
  const data = grid(`terrain/${id}.bin`)
  const broad = grid(`horizon/${id}.bin`)
  const path = trace(JSON.parse(raw(`tracks/${id}.json`)).points, t, data)
  return { t, data, path, relief: reliefOf(t, data, broad) }
}
const shortest = catalog.reduce((a, b) => (b.length < a.length ? b : a)).id
const flattest = catalog.reduce((a, b) => (b.peak - b.low < a.peak - a.low ? b : a)).id
const ids = [...new Set(['xiongying', 'jiuxi', 'yubeng', 'annapurna', 'west-lake', 'huashan', shortest, flattest])]
const scenes = ids.map(scene)

test('本机聚类选镜：结果固定、按里程排列、说得出理由，不同路线不同', () => {
  const seen = new Set()
  for (const { t, path, data } of scenes) {
    const a = choose(t, path, data)
    assert.deepEqual(a, choose(t, path, data), t.id)
    assert.equal(a.picks.length, 3, t.id)
    for (const [i, p] of a.picks.entries()) {
      assert.ok(p.metres > 0 && p.metres < t.length && p.reason, t.id)
      if (i) assert.ok(p.metres > a.picks[i - 1].metres, t.id)
    }
    assert.ok(Math.abs(a.picks.reduce((n, p) => n + p.share, 0) - 1) < 1e-9)
    seen.add(a.picks.map((p) => p.progress.toFixed(3) + p.reason).join())
  }
  assert.equal(seen.size, scenes.length)
  // 平缓短线：不把细小噪声当成山，镜头仍然分散。
  const flat = scenes.find((s) => s.t.id === flattest)
  const { picks, level } = choose(flat.t, flat.path, flat.data)
  assert.ok(level)
  assert.ok(picks[2].progress - picks[0].progress > 0.3, picks.map((p) => p.progress).join())
  assert.ok(!picks.some((p) => /山脊|地势较高/.test(p.reason)), picks.map((p) => p.reason).join())
})

test('镜头在真实地形上不穿地、不被山挡，人物够大，段内平滑', () => {
  for (const { t, path, data, relief } of scenes) {
    const shots = script(t, choose(t, path, data).picks)
    assert.deepEqual([shots[0].kind, shots.at(-1).kind, shots.filter((s) => s.kind === 'side').length], ['open', 'end', 1])
    const plan = direct(t, path, relief, shots)
    assert.ok(plan.duration >= 10 && plan.duration <= 15, String(plan.duration))
    let last
    for (let time = 0; time < plan.duration; time += 1 / 30) {
      const f = plan.frame(time)
      const name = `${t.id} ${shots[f.shot].kind} ${f.part.toFixed(2)}`
      assert.ok(f.eye.y > relief(f.eye.x, f.eye.z) + 0.15 * tall, name + ' 镜头进地')
      const distance = f.eye.distanceTo(f.target)
      if (f.pull < 0.02) {
        for (const h of [0.45, 0.9])
          for (let q = 0.04; q < 1; q += 0.04) {
            const p = f.position.clone().add(new Vector3(0, h * tall, 0)).lerp(f.eye, q)
            assert.ok(p.y > relief(p.x, p.z), `${name} 被挡 ${q.toFixed(2)}`)
          }
        // 34 度视野里，拉远之前人物至少占画面高度的三分之一。
        assert.ok(f.pull > 0 || tall / (2 * distance * Math.tan((17 * Math.PI) / 180)) > 0.33, name + ' 太小')
      }
      if (last?.shot === f.shot) {
        const turn = f.eye.clone().sub(f.target).angleTo(last.eye.clone().sub(last.target))
        assert.ok(turn < 0.05, `${name} 转得太急 ${turn}`)
        assert.ok(f.eye.distanceTo(last.eye) < 0.12 * distance, `${name} 跳动`)
      }
      last = f
    }
    // 正面、背面、侧面各就其位。
    const side = (i) => {
      const start = plan.shots.slice(0, i).reduce((n, s) => n + s.seconds, 0)
      const f = plan.frame(start + plan.shots[i].seconds / 2)
      const ahead = new Vector3(-Math.sin(plan.shots[i].course), 0, -Math.cos(plan.shots[i].course))
      return f.eye.clone().sub(f.target).setY(0).normalize().dot(ahead)
    }
    for (const [i, s] of plan.shots.entries()) {
      const d = side(i)
      if (s.kind === 'open') assert.ok(d > 0.6, `${t.id} 开头不是正面 ${d}`)
      if (s.kind === 'back') assert.ok(d < -0.7, `${t.id} 不是背面 ${d}`)
      if (s.kind === 'side') assert.ok(Math.abs(d) < 0.6, `${t.id} 不是侧面 ${d}`)
    }
  }
})

test('脚踩在真实地形上，走得出步子，支撑脚不滑', () => {
  const hiker = createHiker()
  const sole = new Vector3()
  for (const { t, path, data, relief } of scenes) {
    const plan = direct(t, path, relief, script(t, choose(t, path, data).picks))
    const gaps = []
    const strides = new Set()
    for (let time = 0; time < plan.duration; time += 0.05) {
      const f = plan.frame(time)
      hiker.root.position.copy(f.position)
      hiker.root.rotation.y = f.angle
      hiker.root.scale.setScalar(tall)
      hiker.walk(f.phase, footing(f, relief))
      hiker.root.updateMatrixWorld(true)
      const heights = hiker.boots.map((b) => {
        sole.set(0, -0.047, 0)
        b.localToWorld(sole)
        return (sole.y - relief(sole.x, sole.z)) / tall
      })
      gaps.push(Math.min(...heights))
      assert.ok(Math.min(...heights) > -0.06, `${t.id} ${time.toFixed(2)} 陷进地里 ${heights}`)
      strides.add(Math.round((f.phase % 1) * 8))
    }
    assert.ok(gaps.reduce((a, b) => a + b, 0) / gaps.length < 0.05 && Math.max(...gaps) < 0.12, `${t.id} 悬空 ${Math.max(...gaps)}`)
    assert.ok(strides.size >= 8)
  }
  hiker.dispose()
})

test('脸部贴图弯在头上：朝前、不漂浮、比例不变', () => {
  const g = faceGeometry()
  const [p, n, uv] = ['position', 'normal', 'uv'].map((k) => g.getAttribute(k))
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i) - 0.066, p.getZ(i) + 0.009]
    const shell = Math.hypot(x / 0.0645, y / 0.073, z / 0.072)
    assert.ok(shell > 1.01 && shell < 1.04, String(shell))
    if (i > 41) assert.ok(n.getZ(i) < -0.2, `${i} ${n.getZ(i)}`)
    assert.ok(Math.abs(0.5 - uv.getX(i) - x / (0.0645 * 1.025 * 0.93 * 2)) < 1e-6)
  }
})

test('只有从起点真的播放到终点才算走完，而且只算一次', () => {
  const run = (steps) => steps.reduce((f, [name, at]) => { f[name](at); return f }, new Finish()).reached(1)
  assert.equal(run([['play', 0]]), true)
  assert.equal(run([['play', 0], ['play', 0.4]]), true, '中途暂停再继续')
  assert.equal(run([['jump']]), false, '拖到终点')
  assert.equal(run([['play', 0], ['jump']]), false, '走了一半再拖到终点')
  assert.equal(run([['play', 0], ['jump'], ['play', 0.98]]), false, '拖到末尾再播放')
  assert.equal(run([]), false, '刷新后停在终点')
  assert.equal(run([['play', 0.01]]), false, '不是从起点开始')
  assert.equal(run([['play', 0], ['jump'], ['play', 0.01]]), false, '拖到起点附近再播放')
  const f = new Finish()
  f.play(0)
  assert.equal(f.reached(0.6), false)
  assert.deepEqual([f.reached(1), f.reached(1)], [true, false])
  f.play(0)
  assert.equal(f.reached(1), true, '重新走一遍')
})

test('头像只存小图和选择，坏数据、私密模式和清除都有结果', () => {
  const kept = new Map()
  const store = () => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) })
  const picture = 'data:image/jpeg;base64,/9j/4AAQ'
  assert.ok(save(store, { look: { ...plain, coat: 2 }, picture }))
  assert.deepEqual(Object.keys(JSON.parse(kept.get(avatarKey))).sort(), [...Object.keys(plain), 'picture'].sort())
  assert.deepEqual(load(store), { look: { ...plain, coat: 2 }, picture })
  assert.ok(clear(store))
  assert.equal(kept.size, 0)
  assert.equal(load(store), undefined)
  for (const bad of ['', '{', '3', 'null']) assert.equal(parse(bad), undefined)
  assert.deepEqual(parse(JSON.stringify({ coat: 99, hat: -1, skin: '2', picture: 'https://example.com/a.jpg' })), { look: plain, picture: undefined })
  assert.equal(parse(JSON.stringify({ picture: 'data:image/jpeg;base64,' + 'A'.repeat(limits.stored) })).picture, undefined)
  const shut = () => { throw new DOMException('denied', 'SecurityError') }
  assert.deepEqual([save(shut, { look: plain }), clear(shut), load(shut)], [false, false, undefined])
  assert.match(refusal({ type: 'application/pdf', size: 9 }), /不是图片/)
  assert.match(refusal({ type: 'image/png', size: 0 }), /空的/)
  assert.match(refusal({ type: 'image/png', size: limits.bytes + 1 }), /20 MB/)
  assert.equal(refusal({ type: 'image/png', size: 1000 }), undefined)
  for (const zoom of [1, 2.5, 4])
    for (const x of [-1, 0, 1]) {
      const b = cropBox(400, 300, { zoom, x, y: x })
      assert.ok(b.left >= 0 && b.top >= 0 && b.left + b.size <= 400 && b.top + b.size <= 300)
    }
})

// 模拟浏览器编码器给出的 JPEG：标记、两字节长度、内容。
const segment = (marker, body) => {
  const data = Buffer.from(body, 'latin1')
  return Buffer.concat([Buffer.from([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255]), data])
}
const soi = Buffer.from([0xff, 0xd8])
const jfif = segment(0xe0, 'JFIF\0\x01\x01\0\0\x01\0\x01\0\0')
// WebKit 自己加的那一段，长度正好是 FF E1 00 4C。
const exif = segment(0xe1, 'Exif\0\0MM\0*'.padEnd(0x4a, '\0'))
const xmp = segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>')
const icc = segment(0xe2, 'ICC_PROFILE\0\x01\x01profile')
const adobe = segment(0xee, 'Adobe\0d\0\0\0\0\x01')
const comment = segment(0xfe, 'made by a browser')
// 量化表和压缩数据里也放上长得像标记和 Exif 的字节，它们都不能动。
const table = segment(0xdb, '\0' + '\xff\xe1\0\x04Exif'.repeat(8))
const pixels = Buffer.concat([segment(0xda, '\x01\x01\0\0\x3f\0'), Buffer.from('\x12\xff\0\xe1Exif\0\0\xff\xd0\x34\xff\xe1\0\x04ab\xff\xfe\0\x04cd\xff\xd9', 'latin1')])
const url = (bytes, type = 'jpeg') => `data:image/${type};base64,${Buffer.from(bytes).toString('base64')}`
const encoded = (data) => encode({ toDataURL: () => data })
const bytesOf = (data) => Buffer.from(data.slice(data.indexOf(',') + 1), 'base64')

test('头像小图去掉浏览器自己加的 Exif、XMP 和注释，其余字节一个不动', () => {
  assert.equal(exif.subarray(0, 4).toString('hex'), 'ffe1004c')
  const one = Buffer.concat([soi, jfif, exif, table, pixels])
  assert.equal(one.indexOf('Exif'), 24)
  assert.equal(encoded(url(one)), url(Buffer.concat([soi, jfif, table, pixels])))
  // 多个应用段：色彩用的 ICC 和 Adobe 段留下，标记前的填充字节也合法。
  const fill = Buffer.from([0xff, 0xff])
  const many = Buffer.concat([soi, exif, jfif, xmp, icc, fill, exif, comment, adobe, table, comment, pixels])
  assert.equal(encoded(url(many)), url(Buffer.concat([soi, jfif, icc, adobe, table, pixels])))
})

test('头像小图没有 Exif、不是 JPEG 或结构不对时原样返回', () => {
  const asked = []
  const clean = url(Buffer.concat([soi, jfif, icc, table, pixels]))
  assert.equal(encode({ toDataURL: (...a) => (asked.push(a), clean) }), clean)
  assert.deepEqual(asked, [['image/jpeg', 0.86]])
  const head = Buffer.concat([soi, jfif, exif])
  for (const [name, data] of [
    ['浏览器改给 PNG', url(Buffer.concat([head, table, pixels]), 'png')],
    ['空画布', 'data:,'],
    ['内容不是 JPEG', url(Buffer.from('not a picture'))],
    ['不是 base64', 'data:image/jpeg;base64,***'],
    ['没有图像数据', url(head)],
    ['段长超出文件', url(Buffer.concat([head, Buffer.from([0xff, 0xdb, 0xff, 0xff, 1, 2])]))],
    ['段长小于 2', url(Buffer.concat([head, Buffer.from([0xff, 0xdb, 0, 1]), pixels]))],
    ['段之间有杂字节', url(Buffer.concat([head, Buffer.from([0]), table, pixels]))],
    ['还没到图像就结束', url(Buffer.concat([head, Buffer.from([0xff, 0xd9]), pixels]))],
    ['缺结尾', url(Buffer.concat([head, table, pixels]).subarray(0, -2))],
  ])
    assert.equal(encoded(data), data, name)
})

test('去掉 Exif 后的头像仍是有效 JPEG，尺寸和每个像素都不变', async () => {
  const size = 256
  const rgb = Buffer.alloc(size * size * 3)
  for (let i = 0; i < rgb.length; i++) rgb[i] = (i * 7 + (i >> 8) * 13) & 255
  const plainJpeg = await sharp(rgb, { raw: { width: size, height: size, channels: 3 } }).jpeg({ quality: 86 }).toBuffer()
  const marked = Buffer.concat([soi, exif, comment, plainJpeg.subarray(2)])
  const kept = bytesOf(encoded(url(marked)))
  assert.ok(!kept.includes('Exif'))
  assert.deepEqual(kept, plainJpeg)
  const { data, info } = await sharp(kept, { failOn: 'warning' }).raw().toBuffer({ resolveWithObject: true })
  assert.deepEqual([info.width, info.height], [size, size])
  assert.deepEqual(data, await sharp(marked).raw().toBuffer())
  // 存进去还能读回来，格式和以前一样。
  const picture = encoded(url(marked))
  assert.equal(parse(JSON.stringify({ ...plain, picture })).picture, picture)
})

test('片尾和选镜理由只说本段，没有爬升数据就写未知', () => {
  for (const { t, path, data } of scenes) {
    for (const p of choose(t, path, data).picks) assert.doesNotMatch(p.reason, /全线/)
    const [length, climb] = shots.ending(t)
    assert.match(length, /^本段 约 [\d.]+ km$/)
    assert.match(climb, t.peak - t.low < 50 ? /^爬升未知$/ : /^估算爬升 [\d,]+ m$/, t.id)
  }
  assert.equal(shots.ending(scenes.find((s) => s.t.id === flattest).t)[1], '爬升未知')
  assert.doesNotMatch(readFileSync(new URL('../src/film.ts', import.meta.url), 'utf8'), /全线/)
})

test('成片窗口和画面里的每个里程都写明本段', () => {
  const source = readFileSync(new URL('../src/film.ts', import.meta.url), 'utf8')
  // 路线总长、选镜位置、画面上的动态里程。
  const lengths = [...source.matchAll(/(.{0,2})约 \$\{[^}]*\} km/g)]
  assert.equal(lengths.length, 3)
  for (const [text, before] of lengths) assert.equal(before, '本段', text)
})

test('校验途中取消，隐藏的视频马上放开文件', async () => {
  class Video extends EventTarget {
    loads = 0
    removeAttribute(name) {
      if (name === 'src') this.src = ''
    }
    load() {
      this.loads++
    }
    pause() {
      this.stopped = true
    }
  }
  const video = new Video()
  const before = globalThis.document
  globalThis.document = { createElement: () => video }
  try {
    const control = new AbortController()
    let result = 'waiting'
    const work = verify('blob:x', 10, control.signal).then((r) => (result = r))
    assert.equal(video.src, 'blob:x')
    control.abort()
    await new Promise((r) => setTimeout(r, 20))
    const got = [result, video.src, video.loads, video.stopped]
    video.dispatchEvent(new Event('error'))
    await work
    assert.deepEqual(got, [undefined, '', 1, true])
  } finally {
    globalThis.document = before
  }
})

test('优先 MP4 H.264，保存只走系统面板或下载，结果如实', async () => {
  const all = recordable(() => true, () => true)
  assert.match(all[0], /mp4.*avc1/)
  assert.match(recordable((k) => /webm/.test(k), () => true)[0], /webm/)
  assert.deepEqual(recordable(() => true, () => false), [])
  assert.equal(describe('video/mp4;codecs=avc1.42E01F'), 'MP4 · H.264')
  const file = fileFor(new Blob(['x'], { type: 'video/mp4' }), '虞山雄鹰线')
  assert.equal(file.name, '虞山雄鹰线-模拟预览.mp4')
  const sent = []
  const sheet = (error) => ({ canShare: ({ files }) => files.length === 1, share: async (d) => { sent.push(d); if (error) throw new DOMException('', error) } })
  assert.ok(shareable(file, sheet()))
  assert.equal(shareable(file, {}), false)
  assert.equal(shareable(file, { share: async () => {} }), false)
  assert.equal(shareable(file, { ...sheet(), canShare: () => false }), false)
  assert.equal(await handOver(file, sheet()), 'shared')
  assert.equal(await handOver(file, sheet('AbortError')), 'cancelled')
  assert.equal(await handOver(file, sheet('NotAllowedError')), 'failed')
  // 只交出文件，不带链接和文字。
  for (const d of sent) assert.deepEqual(Object.keys(d), ['files'])
})

test('形象和成片单独成包，首页不引用', async () => {
  const { output } = await build({ root: fileURLToPath(new URL('..', import.meta.url)), logLevel: 'silent', build: { write: false } })
  const entry = output.find((f) => f.isEntry)
  const lazy = output.filter((f) => /^assets\/(film|studio|avatar)-/.test(f.fileName))
  assert.ok(lazy.some((f) => f.fileName.includes('film')) && lazy.some((f) => f.fileName.includes('studio')))
  const page = String(output.find((f) => f.fileName === 'index.html').source)
  for (const f of lazy) {
    assert.ok(!entry.imports.includes(f.fileName), f.fileName)
    assert.ok(!page.includes(f.fileName), f.fileName)
  }
  assert.doesNotMatch(entry.code, /captureStream|本机聚类/)
})

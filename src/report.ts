// The text behind "报告问题". It names what is on screen and nothing about the
// person: no unknown parameters, no fragment, no location, no full user agent.

// Beijing time as "2026-12-23 14:05", whatever zone the device or builder is in.
export const beijing = (time: Date) =>
  new Date(time.getTime() + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ')

const allowed = ['trail', 'collection', 'province', 'city', 'view', 'spot', 'at', 'flat']
// What was asked of 发现下一站, only with the values its menus have. Where someone sets out
// from is about the person and never goes along. qa/find.test.mjs compares both lists.
const conditions: Record<string, RegExp> = {
  find: /^1$/,
  within: /^(60|90|120|150|180)$/,
  km: /^(3|5|8|12)$/,
  up: /^(150|300|600|1000)$/,
  avoid: /^(steps|dirt|both)$/,
}
export function publicLink(href: string) {
  const from = new URL(href)
  const link = new URL('/', from.origin)
  for (const [key, value] of from.searchParams)
    if ((allowed.includes(key) || conditions[key]?.test(value)) && !link.searchParams.has(key))
      link.searchParams.set(key, value)
  return link.href
}

// Browsers built on another one also carry its name, so the specific ones come first.
const browsers: [name: string, token: RegExp][] = [
  ['微信', /MicroMessenger\/([\d.]+)/],
  ['QQ 浏览器', /QQBrowser\/([\d.]+)/],
  ['UC 浏览器', /UCBrowser\/([\d.]+)/],
  ['小米浏览器', /MiuiBrowser\/([\d.]+)/],
  ['华为浏览器', /HuaweiBrowser\/([\d.]+)/],
  ['三星浏览器', /SamsungBrowser\/([\d.]+)/],
  ['Edge', /Edg(?:A|iOS)?\/([\d.]+)/],
  ['Opera', /OPR\/([\d.]+)/],
  ['Firefox', /(?:Firefox|FxiOS)\/([\d.]+)/],
  ['Chrome', /(?:Chrome|CriOS)\/([\d.]+)/],
  ['Safari', /Version\/([\d.]+).* Safari\//],
]
export function browserOf(agent: string) {
  for (const [name, token] of browsers) {
    const [major, minor] = token.exec(agent)?.[1].split('.') ?? []
    if (major) return `${name} ${major}${Number(minor) ? '.' + minor : ''}`
  }
  return '未知'
}

export function reportText(now: {
  version: string
  link: string
  agent: string
  screen: { width: number; height: number }
  view: string
  time: Date
}) {
  return [
    '版本：' + now.version,
    '链接：' + publicLink(now.link),
    '浏览器：' + browserOf(now.agent),
    `屏幕：${now.screen.width}×${now.screen.height}`,
    '3D：' + now.view,
    `时间：${beijing(now.time)}（北京时间）`,
  ].join('\n')
}

export type Message = { title: string; text: string; url: string }
// Closing the share sheet is a choice, not a failure, and nothing was sent.
export async function systemShare(message: Message, by: Pick<Navigator, 'share'>) {
  try {
    await by.share(message)
    return 'shared'
  } catch (e) {
    // A second tap while the sheet is still open is refused with InvalidStateError.
    const name = e instanceof Error ? e.name : ''
    return ['AbortError', 'InvalidStateError'].includes(name) ? 'cancelled' : 'failed'
  }
}

// Plain http pages have no clipboard at all, others may refuse it.
export async function copyText(text: string, clipboard?: Pick<Clipboard, 'writeText'>) {
  try {
    await clipboard!.writeText(text)
    return true
  } catch {
    return false
  }
}

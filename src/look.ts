// How the hiker looks. Presets are stored by index, so nothing free-form is kept.
export type Look = {
  skin: number
  coat: number
  pack: number
  hat: number
  hatStyle: number
  packStyle: number
}
export type Portrait = HTMLCanvasElement
export const plain: Look = { skin: 0, coat: 0, pack: 0, hat: 0, hatStyle: 0, packStyle: 0 }
type Preset = { name: string; tones: number[] }
export const presets: Record<'skin' | 'coat' | 'pack' | 'hat', Preset[]> = {
  skin: [
    { name: '麦色', tones: [0xcd8351] },
    { name: '浅色', tones: [0xf2c9a4] },
    { name: '自然', tones: [0xe0a877] },
    { name: '棕色', tones: [0x9a5f38] },
    { name: '深色', tones: [0x5f3a24] },
  ],
  // Main colour, trim, shade.
  coat: [
    { name: '日出橙', tones: [0xff5e14, 0xff9c25, 0xbc380b] },
    { name: '湖水蓝', tones: [0x2478d4, 0x7cc4f5, 0x124a8c] },
    { name: '松针绿', tones: [0x2f9455, 0xa5dc6d, 0x175a35] },
    { name: '杜鹃红', tones: [0xd6336c, 0xff9fbd, 0x8a1745] },
    { name: '雪白', tones: [0xe9edeb, 0xffffff, 0x9aa8a6] },
  ],
  // Body, pocket.
  pack: [
    { name: '青绿', tones: [0x166463, 0x20817a] },
    { name: '砖红', tones: [0xa63423, 0xcb4e38] },
    { name: '靛蓝', tones: [0x2f3f82, 0x4559a8] },
    { name: '卡其', tones: [0x75623e, 0x988156] },
  ],
  // Crown, underside of the brim.
  hat: [
    { name: '沙色', tones: [0xf7d592, 0x97622f] },
    { name: '浅灰', tones: [0xdbe4e6, 0x7d8b90] },
    { name: '正红', tones: [0xd0402f, 0x7a2018] },
    { name: '藏青', tones: [0x2f4a6b, 0x172a42] },
  ],
}
export const hatStyles = ['宽檐帽', '鸭舌帽', '不戴帽']
export const packStyles = ['重装包', '轻装包']

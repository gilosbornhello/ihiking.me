import {
  Bone,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  MeshStandardMaterial,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  Uint16BufferAttribute,
  Vector3,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

const orange = 0xff5e14,
  amber = 0xff9c25,
  red = 0xbc380b,
  ink = 0x152333,
  slate = 0x304256
const pack = 0x166463,
  pocket = 0x20817a,
  webbing = 0x103239,
  sand = 0xf7d592,
  skin = 0xcd8351
const leg = 0.225,
  upper = 0.163,
  fore = 0.166,
  pole = 0.59

/** Rigid pieces share one indexed, vertex-coloured skin, including both poles.
 * Rest pose units are fractions of standing height. +Y up, -Z forward. */
export function createHiker() {
  const root = new Group()
  const bones: Bone[] = []
  const positions: number[] = [],
    normals: number[] = [],
    colors: number[] = [],
    faces: number[] = []
  const joints: number[] = [],
    weights: number[] = []

  function joint(parent?: Bone, x = 0, y = 0, z = 0) {
    const bone = new Bone()
    parent?.add(bone)
    bone.position.set(x, y, z)
    bones.push(bone)
    return bone
  }

  function add(
    b: Bone,
    g: BufferGeometry,
    tint: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    rz = 0,
  ) {
    b.updateWorldMatrix(true, false)
    g.rotateX(rx).rotateZ(rz).translate(x, y, z).applyMatrix4(b.matrixWorld)
    const color = new Color(tint),
      index = bones.indexOf(b),
      start = positions.length / 3
    const p = g.getAttribute('position'),
      n = g.getAttribute('normal')
    for (let i = 0; i < p.count; i++) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i))
      normals.push(n.getX(i), n.getY(i), n.getZ(i))
      colors.push(color.r, color.g, color.b)
      joints.push(index, 0, 0, 0)
      weights.push(1, 0, 0, 0)
    }
    const count = g.index?.count ?? p.count
    for (let i = 0; i < count; i++) faces.push(start + (g.index?.getX(i) ?? i))
    g.dispose()
  }
  function box(
    b: Bone,
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0.008,
    rx = 0,
    rz = 0,
  ) {
    add(b, new RoundedBoxGeometry(w, h, d, 1, r), c, x, y, z, rx, rz)
  }
  function oval(
    b: Bone,
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rx = 0,
  ) {
    add(b, new SphereGeometry(1, 12, 8).scale(w / 2, h / 2, d / 2), c, x, y, z, rx)
  }
  function tube(
    b: Bone,
    c: number,
    x: number,
    y: number,
    z: number,
    top: number,
    bottom: number,
    h: number,
    rz = 0,
  ) {
    add(b, new CylinderGeometry(top, bottom, h, 12), c, x, y, z, 0, rz)
  }

  const base = joint()
  const hips = joint(base, 0, 0.467, 0)
  const torso = joint(hips)
  const head = joint(torso, 0, 0.332, 0)
  oval(hips, slate, 0, 0.006, 0, 0.208, 0.126, 0.152)
  box(torso, orange, 0, 0.165, 0, 0.228, 0.302, 0.17, 0.061)
  oval(torso, orange, 0, 0.26, 0, 0.276, 0.115, 0.172)
  box(torso, red, 0, 0.03, 0, 0.224, 0.052, 0.173, 0.021)
  box(torso, ink, 0, 0.169, -0.085, 0.009, 0.24, 0.009)
  box(torso, webbing, 0, 0.057, 0, 0.239, 0.034, 0.187, 0.015)
  box(torso, slate, 0, 0.057, -0.096, 0.048, 0.024, 0.012)
  oval(torso, red, 0, 0.294, 0.029, 0.214, 0.095, 0.163)
  oval(torso, amber, 0, 0.302, 0.033, 0.206, 0.093, 0.162)

  // Framed rucksack, rolled mat and compression straps.
  box(torso, webbing, 0, 0.19, 0.123, 0.216, 0.294, 0.13, 0.045)
  box(torso, pack, 0, 0.196, 0.16, 0.204, 0.27, 0.127, 0.042)
  box(torso, pocket, 0, 0.162, 0.214, 0.156, 0.152, 0.06, 0.025)
  box(torso, webbing, 0, 0.209, 0.245, 0.125, 0.01, 0.006)
  box(torso, sand, 0, 0.16, 0.244, 0.032, 0.032, 0.005, 0.003, 0, Math.PI / 4)
  box(torso, pack, 0, 0.158, 0.248, 0.012, 0.017, 0.004)
  box(torso, pocket, 0, 0.29, 0.171, 0.224, 0.082, 0.143, 0.032)
  tube(torso, amber, 0, 0.295, 0.224, 0.033, 0.033, 0.286, Math.PI / 2)
  for (const s of [-1, 1]) {
    tube(torso, ink, s * 0.076, 0.295, 0.224, 0.035, 0.035, 0.019, Math.PI / 2)
    tube(torso, red, s * 0.144, 0.295, 0.224, 0.024, 0.024, 0.004, Math.PI / 2)
    box(torso, webbing, s * 0.077, 0.213, -0.077, 0.034, 0.218, 0.037, 0.013, 0, -s * 0.09)
    box(torso, webbing, s * 0.075, 0.297, -0.007, 0.035, 0.038, 0.17, 0.015)
    box(torso, webbing, s * 0.081, 0.128, 0.221, 0.016, 0.139, 0.022)
    box(torso, ink, s * 0.109, 0.116, 0.153, 0.054, 0.109, 0.085, 0.019)
    tube(torso, 0x9ad9d3, s * 0.111, 0.193, 0.153, 0.021, 0.024, 0.078)
    tube(torso, webbing, s * 0.111, 0.236, 0.153, 0.015, 0.015, 0.014)
  }
  box(torso, webbing, 0, 0.205, -0.096, 0.15, 0.014, 0.012)
  box(torso, amber, 0.02, 0.206, -0.107, 0.023, 0.018, 0.008)

  // The shaded underside and dark band keep the brim legible from above.
  tube(head, skin, 0, 0.003, 0, 0.038, 0.041, 0.074)
  oval(head, skin, 0, 0.066, -0.009, 0.129, 0.146, 0.144)
  oval(head, 0x3e3028, 0, 0.074, 0.021, 0.147, 0.154, 0.126)
  oval(head, skin, 0, 0.053, -0.078, 0.026, 0.031, 0.024)
  for (const s of [-1, 1]) {
    oval(head, skin, s * 0.065, 0.055, -0.004, 0.024, 0.037, 0.022)
    box(head, ink, s * 0.032, 0.073, -0.071, 0.057, 0.033, 0.016, 0.01)
    box(head, ink, s * 0.06, 0.075, -0.036, 0.012, 0.012, 0.068)
  }
  box(head, ink, 0, 0.076, -0.078, 0.023, 0.009, 0.01)
  oval(head, 0x97622f, 0, 0.102, 0, 0.284, 0.024, 0.292)
  oval(head, sand, 0, 0.111, 0, 0.287, 0.024, 0.295)
  tube(head, sand, 0, 0.138, 0, 0.071, 0.089, 0.055)
  tube(head, webbing, 0, 0.128, 0, 0.086, 0.09, 0.017)
  oval(head, sand, 0, 0.163, 0, 0.146, 0.027, 0.146)

  const sides = [-1, 1].map((s) => {
    const thigh = joint(hips, s * 0.054)
    const shin = joint(thigh, 0, -leg)
    const boot = joint(shin, 0, -leg)
    tube(thigh, slate, 0, -leg / 2, 0, 0.055, 0.039, leg)
    box(thigh, ink, s * 0.043, -0.096, 0, 0.026, 0.1, 0.078, 0.011)
    oval(shin, slate, 0, 0, 0, 0.081, 0.084, 0.089)
    tube(shin, ink, 0, -0.102, 0, 0.04, 0.028, 0.212)
    oval(shin, slate, 0, -0.022, -0.023, 0.074, 0.094, 0.048, 0.16)
    tube(shin, amber, 0, -0.158, 0, 0.033, 0.032, 0.014)
    tube(boot, 0x784525, 0, 0.012, 0, 0.04, 0.038, 0.065)
    box(boot, 0x985326, 0, -0.005, -0.029, 0.079, 0.063, 0.148, 0.022)
    box(boot, ink, 0, -0.015, -0.079, 0.08, 0.043, 0.052, 0.016)
    box(boot, ink, 0, -0.036, -0.029, 0.083, 0.021, 0.155, 0.009)
    box(boot, amber, 0, -0.004, 0.046, 0.025, 0.033, 0.012)

    const shoulder = joint(hips, s * 0.123, 0.272, 0)
    const elbow = joint(shoulder, 0, -upper)
    oval(shoulder, orange, 0, -0.008, 0, 0.105, 0.106, 0.112)
    tube(shoulder, orange, 0, -upper / 2, 0, 0.05, 0.039, upper)
    tube(shoulder, amber, 0, -0.062, 0, 0.049, 0.048, 0.019)
    oval(elbow, red, 0, 0, 0, 0.086, 0.087, 0.086)
    tube(elbow, orange, 0, -0.073, 0, 0.043, 0.031, 0.15)
    tube(elbow, slate, 0, -0.143, 0, 0.034, 0.032, 0.023)
    const handle = joint(base, s * 0.157, 0.55, -0.13)
    tube(handle, ink, 0, 0.002, 0, 0.015, 0.013, 0.128)
    oval(handle, ink, 0, 0, 0, 0.063, 0.077, 0.074)
    tube(handle, sand, 0, 0.054, 0, 0.017, 0.017, 0.019)
    tube(handle, slate, 0, -0.31, 0, 0.0075, 0.005, 0.52)
    tube(handle, amber, 0, -0.169, 0, 0.008, 0.008, 0.123)
    tube(handle, ink, 0, -pole + 0.027, 0, 0.019, 0.014, 0.012)
    tube(handle, ink, 0, -pole + 0.015, 0, 0.006, 0.002, 0.03)
    return { s, thigh, shin, boot, shoulder, elbow, handle }
  })

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(joints, 4))
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
  geometry.setIndex(faces)
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })
  const mesh = new SkinnedMesh(geometry, material)
  const skeleton = new Skeleton(bones)
  mesh.add(base)
  mesh.bind(skeleton)
  mesh.frustumCulled = false
  root.add(mesh)

  const hand = new Vector3()
  function walk(phase: number) {
    const cycle = phase * Math.PI * 2,
      swing = Math.sin(cycle),
      reach = Math.cos(cycle)
    hips.position.set(0.017 * swing, 0.467 + 0.02 * swing * swing, 0)
    torso.rotation.set(-0.119 - 0.025 * swing * swing, -0.12 * reach, 0.033 * swing)
    head.rotation.set(0.096, 0.084 * reach, -0.026 * swing)
    for (const { s, thigh, shin, boot, shoulder, elbow, handle } of sides) {
      const stride = reach * s,
        flying = Math.max(0, -s * swing)
      // Solve both leg links from the ankle. Roll onto the toe before lifting.
      const tilt = 0.095 * Math.max(0, stride) ** 6 - 0.31 * Math.max(0, -stride) ** 4
      const lift = Math.sin(Math.abs(tilt)) * (tilt > 0 ? 0.045 : 0.106)
      const drop = hips.position.y - (0.047 + lift + 0.071 * flying * flying)
      const forward = 0.13 * stride
      const bend = Math.acos(Math.min(1, Math.hypot(drop, forward) / (2 * leg)))
      thigh.rotation.x = Math.atan2(forward, drop) + bend
      shin.rotation.x = -2 * bend
      boot.rotation.x = tilt - thigh.rotation.x - shin.rotation.x

      shoulder.position.set(s * 0.123, 0.272, 0).applyQuaternion(torso.quaternion)
      shoulder.rotation.set(-0.13 - 0.44 * stride, 0, s * 0.16, 'ZXY')
      elbow.rotation.x = 1.12 - 0.23 * stride - shoulder.rotation.x
      // Keep the grip attached to the wrist and plant the opposite stick.
      hand
        .set(0, -fore, 0)
        .applyQuaternion(elbow.quaternion)
        .add(elbow.position)
        .applyQuaternion(shoulder.quaternion)
        .add(shoulder.position)
        .add(hips.position)
      handle.position.copy(hand)
      const rise = 0.045 * Math.max(0, s * swing) ** 2
      const y = Math.min(pole - 0.002, hand.y - rise)
      handle.rotation.set(-Math.acos(y / (pole * Math.cos(0.074))), 0, s * 0.074, 'ZXY')
    }
  }
  walk(0)
  return {
    root,
    walk,
    dispose() {
      root.removeFromParent()
      skeleton.dispose()
      geometry.dispose()
      material.dispose()
    },
  }
}

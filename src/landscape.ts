import {
  DirectionalLight,
  HemisphereLight,
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  Mesh,
  Scene,
  ShaderMaterial,
  Color,
  PerspectiveCamera,
  Vector3,
  WebGLRenderer,
  type Object3D,
  type Texture,
} from 'three'
import { clamp, surface, type Point, type Trail } from './model'

import { Footpath } from './footpath'
import { createHiker } from './hiker'
import type { Look, Portrait } from './look'

const vertexShader = `
varying vec3 world, normalWS;
varying float range;
void main() {
  world=position;
  normalWS=normalize(normal/vec3(1., modelMatrix[1][1], 1.));
  vec4 local=modelViewMatrix*vec4(position,1.);
  range=-local.z;
  gl_Position=projectionMatrix*local;
}`

const fragmentShader = `
varying vec3 world, normalWS;
varying float range;
uniform sampler2D photo, localMap;
uniform float walking, metres, closeup;
uniform vec3 patchCenter;
uniform float nearFog, farFog, wide, datum, scale, imagery, lines;
float random(vec2 xy) {
  vec3 t=fract(xy.xyx*vec3(.1031,.1030,.0973));
  t+=dot(t,t.yzx+33.33);
  return fract((t.x+t.y)*t.z);
}
float noise(vec2 p) {
  vec2 xy=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(random(xy),random(xy+vec2(1,0)),f.x),
             mix(random(xy+vec2(0,1)),random(xy+vec2(1,1)),f.x),f.y);
}
void main(){
  vec2 p=world.xz;
  vec2 uv=p+.5;
  vec3 n=normalize(normalWS);
  float altitude=world.y*scale+datum;
  float grain=noise(p*1300.)*.12+noise(p*640.)*.12+noise(p*204.)*.09-.165;
  float stone=smoothstep(.61,.87,1.-n.y+grain+.27);
  float snow=smoothstep(4040.,4790.,altitude+grain*1160.-stone*470.);
  float light=dot(normalize(vec3(.73,.64,.25)),n);
  float sun=smoothstep(-.38,.96,light);
  vec3 grass=mix(vec3(.08,.2,.155),vec3(.42,.53,.29),sun);
  vec3 rock=mix(vec3(.15,.21,.24),vec3(.63,.60,.52),sun);
  vec3 base=mix(mix(grass,rock,stone),vec3(.75,.82,.87),snow);
  vec3 pic=texture2D(photo,vec2(uv.x,1.-uv.y)).rgb;
  // Keep the exposed glacier ridges and deep forest shadows readable together.
  vec3 sharp=pic-texture2D(photo,vec2(uv.x,1.-uv.y),2.2).rgb;
  vec3 color=pow(max(vec3(0.),pic),vec3(.88,.82,.88));
  color+=sharp*.27;
  float lum=dot(pic,vec3(.25,.63,.12));
  float forest=smoothstep(.0,.08,pic.g-pic.r*.88)*(1.-smoothstep(.31,.62,lum));
  color+=vec3(.01,.079,.002)*forest;
  color=mix(color,base,.12+.22*(1.-smoothstep(.01,.22,lum)));
  color=mix(color,vec3(.91,.93,.96),.45*smoothstep(.86,.98,lum));
  float water=(1.-smoothstep(.5,3.,altitude))*smoothstep(.96,.995,n.y);
  color=mix(color,vec3(.055,.29,.34)+pic*.47,water*.88);
  float edge=max(abs(p.x),abs(p.y));
  vec3 albedo=mix(base,color,imagery*(1.-smoothstep(.39,.495,edge)));
  vec3 lighting=mix(vec3(.45,.60,.72),vec3(1.23,1.18,1.07),sun);
  vec3 c=albedo*lighting*(1.+grain*1.25);
  c+=vec3(.014,.045,.062)*(1.-smoothstep(.06,.8,lum));
  float h=altitude/100.;
  float isoline=1.-smoothstep(0.,max(.01,fwidth(h)*1.22),abs(fract(h+.5)-.5));
  c=mix(c,base*lighting*.87+vec3(.43,.46,.34)*isoline,lines*.85);
  float rim=mix(edge,pow(pow(abs(p.x),3.)+pow(abs(p.y),3.),1./3.),wide);
  float fog=max(smoothstep(nearFog,farFog,range),smoothstep(.38,.92,edge)*.77*(1.-wide));
  fog=max(fog,smoothstep(1.+.15*wide,1.46,rim));
  vec3 mist=mix(vec3(.44,.64,.73),vec3(.79,.866,.88),fog);
  c=mix(c,mist,fog);
  if(walking>0.5) {
    vec2 xy=p*metres;
    float d=length(xy-cameraPosition.xz*metres);
    if(d<69.){
      vec3 mask=texture2D(localMap,clamp((xy-patchCenter.xy)/patchCenter.z+.5,0.,1.)).rgb;
      float large=noise(xy*.64);
      float small=noise(xy*4.4);
      float grit=noise(xy*47.);
      float fine=noise(xy*16.);
      float rocks=smoothstep(.68,.78,fine*.58+small*.23+noise(xy*8.)*.19);
      float road=smoothstep(.05,.86,mask.r+(small-.5)*.39+(grit-.5)*.21);
      vec3 rough=mix(vec3(.135,.21,.12),vec3(.54,.55,.235),large*.62+small*.38);
      rough=mix(rough,vec3(.44,.41,.35),max(stone,smoothstep(3100.,4070.,altitude)));
      rough=mix(rough,albedo,.33);
      vec3 earth=mix(vec3(.33,.235,.145),vec3(.79,.655,.47),small*.34+large*.48+fine*.18);
      vec3 detail=mix(rough,earth,road);
      detail=mix(detail,vec3(.66,.65,.58),rocks*.75);
      detail=mix(detail,vec3(.82,.87,.90),snow*.77);
      detail*=mix(vec3(.7,.77,.88),vec3(1.2,1.16,1.05),sun);
      detail*=.62+grit*.45+fine*.32;
      detail*=1.-.54*mask.g;
      float lake=smoothstep(.82,.99,pic.b/max(.01,pic.g))*smoothstep(.99,1.19,pic.b/max(.01,pic.r))*smoothstep(.98,.998,n.y);
      detail=mix(detail,albedo, lake*(1.-road));
      detail=mix(detail,vec3(.79,.98,.34),smoothstep(.33,.72,mask.b)*.71);
      c=mix(detail,c,smoothstep(18.,69.,d));
    }
    c=mix(c,vec3(.68,.82,.86),.35*smoothstep(24.,760.,d));
  }
  if(closeup>0.5) c*=1.+(noise(p*3800.)*.42+noise(p*9100.)*.3-.36)*(1.-smoothstep(.03,.22,range));
  c+=.018*(random(gl_FragCoord.xy)-.5);
  gl_FragColor=vec4(c,1.);
}`

// A broad, lower resolution annulus around the detailed DEM. Share seam vertices.
function relief(
  elevations: Int16Array,
  horizon: Int16Array | undefined,
  n: number,
  y: (m: number) => number,
  rings: number,
) {
  const margin = horizon ? rings : 0
  const dim = n + 2 * margin
  const coords = new Float32Array(dim * dim * 3)
  const faces: number[] = []
  const axis = (i: number) =>
    i < 0 ? -0.5 + i / margin : i >= n ? 0.5 + (i - n + 1) / margin : i / (n - 1) - 0.5
  for (let row = 0; row < dim; row++) {
    for (let col = 0; col < dim; col++) {
      const i = row * dim + col
      const a = col - margin,
        b = row - margin
      const x = axis(a),
        z = axis(b)
      const height = surface(elevations, n, horizon, x, z)
      coords[3 * i] = x
      coords[3 * i + 1] = y(height)
      coords[3 * i + 2] = z
      if (row && col) faces.push(i - dim - 1, i - 1, i - dim, i - dim, i - 1, i)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(coords, 3))
  geometry.setIndex(faces)
  geometry.computeVertexNormals()
  return geometry
}

export type Pose = {
  fov?: number
  yaw: number
  pitch: number
  width: number
  cx: number
  cy: number
  focus: Vector3
}

export class Landscape {
  private scene = new Scene()
  private hiker = createHiker()
  private camera = new PerspectiveCamera(30, 1, 0.001, 10)
  private mesh?: Mesh<BufferGeometry, ShaderMaterial>
  private texture?: Texture
  private center = 0
  private scale = 1
  private path?: Footpath
  private shape?: () => BufferGeometry
  // Rows of the distant relief on each side. Slow devices draw fewer.
  private rings = 84
  readonly point = (x: number, altitude: number, z: number) =>
    new Vector3(x, (altitude - this.center) / this.scale, z)

  constructor(private renderer: WebGLRenderer) {
    const sun = new DirectionalLight(0xffefd8, 2.5)
    sun.position.set(0.73, 1, 0.25)
    this.scene.add(sun, new HemisphereLight(0xfffaf1, 0x9aabb4, 1.8), this.hiker.root)
    this.hiker.root.visible = false
    this.scene.background = new Color(0.79, 0.866, 0.88).convertSRGBToLinear()
  }
  install(trail: Trail, data: Int16Array, broad: Int16Array | undefined, photo?: HTMLImageElement) {
    this.dispose()
    this.center = (trail.low + trail.peak) / 2
    const exaggeration = clamp((trail.size * 0.15) / (trail.max - trail.min || 1), 1, 4.5)
    this.scale = trail.size / exaggeration
    this.shape = () =>
      relief(data, broad, trail.samples, (alt) => (alt - this.center) / this.scale, this.rings)
    const material = new ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        photo: { value: null },
        localMap: { value: null },
        patchCenter: { value: new Vector3() },
        walking: { value: 0 },
        closeup: { value: 0 },
        metres: { value: trail.size },
        imagery: { value: 0 },
        scale: { value: this.scale },
        datum: { value: this.center },
        nearFog: { value: 1 },
        farFog: { value: 1.5 },
        wide: { value: 0 },
        lines: { value: 0 },
      },
    })
    this.mesh = new Mesh(this.shape(), material)
    this.scene.add(this.mesh)
    if (photo) this.paint(photo)
  }
  // The satellite picture may arrive after the ground.
  paint(photo: HTMLImageElement) {
    if (!this.mesh) return
    this.texture?.dispose()
    this.texture = new CanvasTexture(photo)
    this.texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
    this.mesh.material.uniforms.photo.value = this.texture
    this.mesh.material.uniforms.imagery.value = 1
  }
  simplify(rings: number) {
    if (this.rings === rings) return
    this.rings = rings
    if (!this.mesh || !this.shape) return
    this.mesh.geometry.dispose()
    this.mesh.geometry = this.shape()
  }
  // Give everything back before the canvas is replaced.
  destroy() {
    this.dispose()
    this.hiker.dispose()
    this.renderer.dispose()
  }
  // The same figure everywhere, dressed as the user chose.
  dress(look?: Look, portrait?: Portrait) {
    const { visible } = this.hiker.root
    this.hiker.dispose()
    this.hiker = createHiker(look, portrait)
    this.hiker.root.visible = visible
    this.scene.add(this.hiker.root)
  }
  walk(
    phase: number,
    position?: Vector3,
    angle = 0,
    height = 0,
    ground?: (x: number, z: number) => number,
  ) {
    const { root, walk } = this.hiker
    root.visible = !!position
    if (!position) return
    root.position.copy(position)
    root.rotation.y = angle
    root.scale.setScalar(height)
    walk(phase, ground)
  }
  prepareWalk(trail: Trail, data: Int16Array, path: Point[], photo?: HTMLImageElement) {
    this.path ??= new Footpath(this.scene, trail, data, path, photo)
  }
  // Wide, from 0 to 1, moves the mist back behind a second route far away. The ground
  // then ends in a rounded shape, still inside the square of the known heights.
  draw(w: number, h: number, pose: Pose, contours: boolean, wide = 0) {
    const { width, yaw, pitch, cx, cy, focus } = pose
    const cam = this.camera
    if (!this.mesh) return
    const uniforms = this.mesh.material.uniforms
    const eye = !!pose.fov && !!this.path
    this.path?.display(eye ? focus : undefined)
    cam.fov = pose.fov ?? 30
    this.mesh.scale.y = eye ? this.scale / uniforms.metres.value : 1
    uniforms.walking.value = eye ? 1 : 0
    const dist = (width * 0.5) / (w / h) / Math.tan((cam.fov * Math.PI) / 360)
    // Two routes far apart need a distant camera on a tall screen. All ground is
    // within 3 of its target, so nothing is cut off at either end.
    const distant = !eye && dist > 7
    cam.near = eye ? 0.14 / uniforms.metres.value : distant ? 1 : 0.00003
    cam.far = eye ? 3.5 : distant ? dist + 3 : 10
    if (eye) {
      uniforms.localMap.value = this.path!.texture
      uniforms.patchCenter.value = this.path!.origin
      cam.position.copy(focus)
      cam.rotation.set(-pitch, yaw, 0, 'YXZ')
    } else {
      cam.position.setFromSphericalCoords(dist, Math.PI * 0.5 - pitch, yaw).add(focus)
      cam.lookAt(focus)
    }
    cam.setViewOffset(w, h, w * (0.5 - cx), h * (0.5 - cy), w, h)
    cam.updateProjectionMatrix()
    uniforms.nearFog.value = eye ? 0.018 : dist - Math.min(0.28, width * 0.43) + 0.6 * wide
    uniforms.farFog.value = eye ? 0.83 : dist + 0.51 + 1.4 * wide
    uniforms.wide.value = wide
    uniforms.lines.value = contours && !eye ? 1 : 0
    this.renderer.render(this.scene, cam)
  }
  add(...parts: Object3D[]) {
    this.scene.add(...parts)
  }
  // A free camera for the film. Mist starts beyond the subject.
  shoot(w: number, h: number, eye: Vector3, target: Vector3, fov: number, sky: Texture) {
    if (!this.mesh) return
    const cam = this.camera
    const { uniforms } = this.mesh.material
    const far = eye.distanceTo(target)
    cam.fov = fov
    cam.aspect = w / h
    cam.near = 0.0006
    cam.far = 10
    cam.position.copy(eye)
    cam.lookAt(target)
    cam.updateProjectionMatrix()
    this.scene.background = sky
    uniforms.closeup.value = 1
    uniforms.nearFog.value = Math.max(0.2, far - 0.28)
    uniforms.farFog.value = Math.max(1.5, far + 0.7)
    this.renderer.render(this.scene, cam)
  }
  project(p: Vector3, w: number, h: number) {
    p.project(this.camera)
    return { x: (1 + p.x) * w * 0.5, y: (1 - p.y) * h * 0.5, visible: p.z >= -1 && p.z <= 1 }
  }
  dispose() {
    this.path?.dispose()
    this.path = undefined
    this.texture?.dispose()
    this.texture = undefined
    if (this.mesh) {
      this.mesh.geometry.dispose()
      this.mesh.material.dispose()
      this.scene.remove(this.mesh)
      this.mesh = undefined
    }
  }
}

import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'

export interface TreeInput {
  /** 归一化水平位置，-1（左）到 1（右） */
  x: number
  /** 归一化垂直位置，-1（下）到 1（上） */
  y: number
  /** 手掌张开程度，0（握拳）到 1（完全张开） */
  spread: number
  /** 是否检测到手势 */
  present: boolean
  /** 手势在屏幕上的归一化位置，用于抓取明信片 */
  screenX?: number
  screenY?: number
  /** 拇指与食指是否捏合，用于抓取明信片 */
  pinch?: boolean
}

const TAU = Math.PI * 2

function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Particle = {
  positions: number[]
  colors: number[]
  sizes: number[]
  phases: number[]
}

function emptyParticle(): Particle {
  return { positions: [], colors: [], sizes: [], phases: [] }
}

function addParticle(
  target: Particle,
  x: number,
  y: number,
  z: number,
  color: THREE.Color,
  size: number,
  phase: number,
) {
  target.positions.push(x, y, z)
  target.colors.push(color.r, color.g, color.b)
  target.sizes.push(size)
  target.phases.push(phase)
}

export const TREE_BASE_Y = -4.8
export const TREE_HEIGHT = 9.6

function coneRadius(t: number) {
  const clamped = Math.min(Math.max(t, 0), 1)
  return 4.5 * Math.pow(1 - clamped, 0.86)
}

export interface TreeAnchor {
  x: number
  y: number
  z: number
  angle: number
}

export interface TreeItemData {
  id: string
  src: string
  caption: string
  blessing?: string
  revealed: boolean
  anchor: TreeAnchor
  kind?: 'photo' | 'gift'
  photoIndex?: number
}

export interface PickResult {
  id: string
  kind: 'gift' | 'photo'
  photoIndex: number
}

type TreeItem = {
  id: string
  kind: 'gift' | 'photo'
  src: string
  group: THREE.Group
  pickables: THREE.Object3D[]
  anchor: TreeAnchor
  treePoint: THREE.Vector3
  scatterPoint: THREE.Vector3
  phase: number
  baseRot: number
  photoIndex: number
}

/** 生成挂在树冠表面的位置；照片随机分布，礼物按参考项目的环形分布 */
export function createTreeAnchor(
  index: number,
  count: number,
  seed = 0,
  kind: 'photo' | 'gift' = 'gift',
): TreeAnchor {
  const rand = mulberry32(7001 + index * 131 + seed * 17 + (kind === 'photo' ? 9973 : 0))
  if (kind === 'photo') {
    const t = 0.16 + rand() * 0.68
    const angle = rand() * TAU + seed * 0.31
    const radius = coneRadius(t) + 0.2
    return {
      x: Math.cos(angle) * radius,
      y: TREE_BASE_Y + t * TREE_HEIGHT,
      z: Math.sin(angle) * radius,
      angle,
    }
  }
  const t = 0.18 + (index / Math.max(count, 1)) * 0.6 + rand() * 0.04
  const angle = (index / Math.max(count, 1)) * TAU + 0.45 + seed * 0.27
  const radius = coneRadius(t) + 0.3
  return {
    x: Math.cos(angle) * radius,
    y: TREE_BASE_Y + t * TREE_HEIGHT,
    z: Math.sin(angle) * radius,
    angle,
  }
}

function buildTreeParticles(count: number): Particle {
  const rand = mulberry32(20251225)
  const p = emptyParticle()
  const tiers = 10

  for (let i = 0; i < count; i++) {
    const t = rand()
    const tier = Math.min(tiers - 1, Math.floor(t * tiers))
    const local = t * tiers - tier
    const radius = coneRadius(tier / tiers + (1 - local) * 0.105)
    const arm = i % 4
    const inArm = rand() < 0.78
    const angle = inArm
      ? t * 34 + (arm * TAU) / 4 + (rand() - 0.5) * 0.5
      : rand() * TAU
    const radial = inArm ? 0.78 + rand() * 0.22 : Math.sqrt(rand())
    const r = radius * radial * (1 + Math.sin(t * 90) * 0.02)
    const x = Math.cos(angle) * r
    const z = Math.sin(angle) * r
    const y = TREE_BASE_Y + t * TREE_HEIGHT + (rand() - 0.5) * 0.12

    const color = new THREE.Color()
    const kind = rand()
    if (kind < 0.42) {
      color.setHSL(0.1 + rand() * 0.04, 0.95, 0.52 + rand() * 0.2)
    } else if (kind < 0.68) {
      color.setHSL(rand() < 0.5 ? 0.99 : 0.02, 0.92, 0.5 + rand() * 0.18)
    } else if (kind < 0.94) {
      color.setHSL(0.35 + rand() * 0.07, 0.72, 0.28 + rand() * 0.2)
    } else {
      color.setHSL(0.12, 0.25, 0.82)
    }
    addParticle(p, x, y, z, color, 1.6 + rand() * 2.3, rand() * TAU)
  }

  // 每层树冠边缘的金色灯带
  for (let tier = 1; tier <= tiers; tier++) {
    const t = tier / tiers
    const radius = coneRadius((tier - 1) / tiers + 0.09) * 1.04
    const y = TREE_BASE_Y + t * TREE_HEIGHT - 0.1
    for (let j = 0; j < 210; j++) {
      const angle = (j / 210) * TAU + tier * 0.37
      const color = new THREE.Color().setHSL(0.105 + rand() * 0.035, 1, 0.6 + rand() * 0.14)
      addParticle(
        p,
        Math.cos(angle) * radius,
        y + Math.sin(angle * 3 + tier) * 0.055,
        Math.sin(angle) * radius,
        color,
        2.5 + rand() * 2.4,
        rand() * TAU,
      )
    }
  }

  // 贯穿树身的螺旋灯带
  for (let i = 0; i < 900; i++) {
    const t = i / 899
    const angle = t * 30 * Math.PI
    const radius = coneRadius(t) * 1.055
    const color = new THREE.Color().setHSL(
      i % 7 === 0 ? 0.01 : 0.11 + rand() * 0.03,
      1,
      0.62 + rand() * 0.12,
    )
    addParticle(
      p,
      Math.cos(angle) * radius,
      TREE_BASE_Y + t * TREE_HEIGHT + Math.sin(angle * 2) * 0.05,
      Math.sin(angle) * radius,
      color,
      2.4 + rand() * 2.4,
      rand() * TAU,
    )
  }

  // 挂饰
  for (let i = 0; i < 170; i++) {
    const t = 0.08 + rand() * 0.84
    const angle = rand() * TAU
    const radius = coneRadius(t) * (0.92 + rand() * 0.22)
    const color = new THREE.Color().setHSL(
      [0.01, 0.11, 0.36, 0.99][Math.floor(rand() * 4)],
      0.92,
      0.62,
    )
    addParticle(
      p,
      Math.cos(angle) * radius,
      TREE_BASE_Y + t * TREE_HEIGHT,
      Math.sin(angle) * radius,
      color,
      4.5 + rand() * 3.5,
      rand() * TAU,
    )
  }

  // 树干
  for (let i = 0; i < 180; i++) {
    const angle = rand() * TAU
    const radius = 0.14 + rand() * 0.38
    const color = new THREE.Color('#8a5a35').offsetHSL(0, 0, (rand() - 0.5) * 0.16)
    addParticle(
      p,
      Math.cos(angle) * radius,
      -5.85 + rand() * 1.6,
      Math.sin(angle) * radius,
      color,
      2 + rand() * 2,
      rand() * TAU,
    )
  }

  // 树顶星形与放射光芒
  const starY = 5.05
  const outer = 1.3
  const inner = 0.52
  const starPoints: [number, number][] = []
  for (let i = 0; i < 10; i++) {
    const angle = (i * Math.PI) / 5 - Math.PI / 2
    const r = i % 2 === 0 ? outer : inner
    starPoints.push([Math.cos(angle) * r, Math.sin(angle) * r])
  }
  for (let i = 0; i < 10; i++) {
    const a = starPoints[i]
    const b = starPoints[(i + 1) % 10]
    for (let s = 0; s < 44; s++) {
      const u = s / 44
      const color = new THREE.Color().setHSL(0.12 + rand() * 0.02, 1, 0.62 + rand() * 0.14)
      addParticle(
        p,
        a[0] + (b[0] - a[0]) * u + (rand() - 0.5) * 0.07,
        starY + a[1] + (b[1] - a[1]) * u + (rand() - 0.5) * 0.07,
        (rand() - 0.5) * 0.22,
        color,
        3 + rand() * 2.2,
        rand() * TAU,
      )
    }
  }
  for (let i = 0; i < 220; i++) {
    const color = new THREE.Color().setHSL(0.13, 1, 0.72)
    addParticle(
      p,
      (rand() - 0.5) * 0.3,
      starY + (rand() - 0.5) * 0.3,
      (rand() - 0.5) * 0.4,
      color,
      2.4 + rand() * 2,
      rand() * TAU,
    )
  }
  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * TAU
    const length = 1.7 + rand() * 1.1
    for (let s = 0; s < 30; s++) {
      const u = s / 30
      const color = new THREE.Color().setHSL(0.13, 1, 0.66 + rand() * 0.15)
      addParticle(
        p,
        Math.cos(angle) * length * u,
        starY + Math.sin(angle) * length * u * 1.15,
        (rand() - 0.5) * 0.12,
        color,
        2.8 + rand() * 2.4,
        rand() * TAU,
      )
    }
  }

  // 地面多层光环
  const rings = [
    { radius: 4.2, hue: 0.11, count: 300 },
    { radius: 4.75, hue: 0.57, count: 280 },
    { radius: 5.35, hue: 0.02, count: 260 },
    { radius: 5.85, hue: 0.12, count: 240 },
  ]
  for (const ring of rings) {
    for (let i = 0; i < ring.count; i++) {
      const angle = (i / ring.count) * TAU
      const color = new THREE.Color().setHSL(ring.hue, 0.95, 0.56 + rand() * 0.16)
      addParticle(
        p,
        Math.cos(angle) * ring.radius,
        -5.72 + Math.sin(angle * 5) * 0.02,
        Math.sin(angle) * ring.radius * 0.72,
        color,
        1.6 + rand() * 2.2,
        rand() * TAU,
      )
    }
  }

  return p
}

function buildSnowParticles(count: number): Particle {
  const rand = mulberry32(713)
  const p = emptyParticle()
  for (let i = 0; i < count; i++) {
    const color = new THREE.Color().setHSL(0.55, 0.25, 0.7 + rand() * 0.3)
    addParticle(
      p,
      (rand() - 0.5) * 30,
      (rand() - 0.5) * 20,
      (rand() - 0.5) * 14 - 2,
      color,
      1.5 + rand() * 3,
      rand() * TAU,
    )
  }
  return p
}

function buildStarfield(count: number): Particle {
  const rand = mulberry32(99)
  const p = emptyParticle()
  for (let i = 0; i < count; i++) {
    const color = new THREE.Color().setHSL(0.55 + rand() * 0.12, 0.3, 0.5 + rand() * 0.45)
    addParticle(
      p,
      (rand() - 0.5) * 80,
      (rand() - 0.5) * 50,
      -18 - rand() * 28,
      color,
      1 + rand() * 2.5,
      rand() * TAU,
    )
  }
  return p
}

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  attribute float aSize;
  attribute float aPhase;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = color;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vAlpha = 0.72 + 0.28 * sin(uTime * 2.1 + aPhase);
    gl_PointSize = aSize * uPixelRatio * (58.0 / max(1.0, -mvPosition.z));
    gl_Position = projectionMatrix * mvPosition;
  }
`

const fragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    float core = smoothstep(0.5, 0.0, d);
    float glow = pow(core, 2.0);
    gl_FragColor = vec4(vColor * (0.45 + glow * 0.75), glow * vAlpha * 0.34);
  }
`

function createPoints(particle: Particle, pixelRatio: number) {
  const geometry = new THREE.BufferGeometry()
  const positions = new Float32Array(particle.positions)
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(particle.colors, 3))
  geometry.setAttribute('aSize', new THREE.Float32BufferAttribute(particle.sizes, 1))
  geometry.setAttribute('aPhase', new THREE.Float32BufferAttribute(particle.phases, 1))

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
    },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
  })

  return {
    points: new THREE.Points(geometry, material),
    positions,
    phases: particle.phases,
    geometry,
    material,
  }
}

export class ParticleTree {
  private container: HTMLElement
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private composer: EffectComposer
  private treeGroup = new THREE.Group()
  private tree: ReturnType<typeof createPoints>
  private snow: ReturnType<typeof createPoints>
  private stars: ReturnType<typeof createPoints>
  private resizeObserver: ResizeObserver
  private frame = 0
  private clock = new THREE.Clock()
  private basePositions: Float32Array
  private scatter: Float32Array
  private snowSpeeds: Float32Array
  private explode = 0
  private explodeTarget = 0
  private explodeFrom = 0
  private explodeStart = 0
  private bloomBase = 0.34
  private bloomScale = 1
  private exposure = 1.15
  private targetY = 0
  private targetX = 0
  private targetZ = 23
  private input: TreeInput = { x: 0, y: 0, spread: 1, present: false }
  private autoSpin = true
  private showSnow = true
  private gestureActive = false
  private items = new Map<string, TreeItem>()
  private hoveredItemId: string | null = null
  private raycaster = new THREE.Raycaster()
  private pointerNdc = new THREE.Vector2()

  constructor(container: HTMLElement) {
    this.container = container
    const width = Math.max(container.clientWidth, 1)
    const height = Math.max(container.clientHeight, 1)
    const pixelRatio = Math.min(window.devicePixelRatio, 2)

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(pixelRatio)
    this.renderer.setSize(width, height)
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.bloomScale = width < 640 ? 0.32 : 1
    this.exposure = width < 640 ? 0.78 : 1.15
    this.renderer.toneMappingExposure = this.exposure
    this.renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;'
    container.appendChild(this.renderer.domElement)

    this.scene.background = new THREE.Color('#04100e')
    this.scene.fog = new THREE.FogExp2('#04100e', 0.011)

    this.camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 300)
    this.camera.position.set(0, 1.4, this.targetZ)
    this.camera.lookAt(0, 0.2, 0)

    this.scene.add(new THREE.AmbientLight(0x9fb8c8, 0.55))
    const keyLight = new THREE.PointLight(0xffd6a0, 45, 60)
    keyLight.position.set(7, 9, 12)
    this.scene.add(keyLight)
    const fillLight = new THREE.PointLight(0x63c8ff, 28, 60)
    fillLight.position.set(-9, 2, 8)
    this.scene.add(fillLight)

    const treeData = buildTreeParticles(7000)
    this.tree = createPoints(treeData, pixelRatio)
    this.basePositions = new Float32Array(this.tree.positions)
    this.scatter = new Float32Array(this.tree.positions.length)
    const rand = mulberry32(4242)
    for (let i = 0; i < this.scatter.length; i += 3) {
      const arm = (i / 3) % 3
      const reach = Math.pow(rand(), 0.68)
      const radius = 1.8 + reach * 11.2
      const theta = (arm * TAU) / 3 + reach * 3.8 + (rand() - 0.5) * 0.7
      const thickness = (1 - reach * 0.55) * 2.4
      const flatY = (rand() - 0.5) * thickness
      const flatZ = Math.sin(theta) * radius
      const tilt = 0.32
      this.scatter[i] = Math.cos(theta) * radius
      this.scatter[i + 1] = flatY * Math.cos(tilt) - flatZ * Math.sin(tilt) + 0.35
      this.scatter[i + 2] = flatY * Math.sin(tilt) + flatZ * Math.cos(tilt)
    }
    this.treeGroup.add(this.tree.points)

    this.snow = createPoints(buildSnowParticles(700), pixelRatio)
    this.snowSpeeds = new Float32Array(700)
    for (let i = 0; i < this.snowSpeeds.length; i++) {
      this.snowSpeeds[i] = 0.5 + rand() * 1.6
    }
    this.scene.add(this.snow.points)

    this.stars = createPoints(buildStarfield(420), pixelRatio)
    this.scene.add(this.stars.points)
    this.scene.add(this.treeGroup)

    this.composer = new EffectComposer(this.renderer)
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), this.bloomBase * this.bloomScale, 0.42, 0.62)
    this.composer.addPass(bloom)
    this.composer.addPass(new OutputPass())

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)

    this.animate()
  }

  setInput(input: TreeInput) {
    this.input = input
  }

  setAutoSpin(value: boolean) {
    this.autoSpin = value
  }

  setSnowVisible(value: boolean) {
    this.showSnow = value
    this.snow.points.visible = value
  }

  setBloom(value: number) {
    this.bloomBase = value
    const pass = this.composer.passes.find((item) => item instanceof UnrealBloomPass)
    if (pass instanceof UnrealBloomPass) pass.strength = value * this.bloomScale
  }

  rotateBy(dx: number, dy: number) {
    this.targetY += dx * 0.008
    this.targetX = THREE.MathUtils.clamp(this.targetX - dy * 0.004, -0.35, 0.35)
  }

  zoomBy(delta: number) {
    this.targetZ = THREE.MathUtils.clamp(this.targetZ + delta * 0.012, 11, 38)
  }

  private setExplodeTarget(value: number) {
    if (this.explodeTarget === value) return
    this.explodeFrom = this.explode
    this.explodeTarget = value
    this.explodeStart = performance.now()
  }

  toggleExplode() {
    this.setExplodeTarget(this.explodeTarget > 0.5 ? 0 : 1)
  }

  assemble() {
    this.setExplodeTarget(0)
  }

  disperse() {
    this.setExplodeTarget(1)
  }

  sparkle() {
    const pass = this.composer.passes.find((item) => item instanceof UnrealBloomPass)
    if (pass instanceof UnrealBloomPass) {
      pass.strength = Math.min(1.6 * this.bloomScale, (this.bloomBase + 1) * this.bloomScale)
    }
  }

  resetView() {
    this.targetY = 0
    this.targetX = 0
    this.targetZ = 23
    this.setExplodeTarget(0)
  }

  syncItems(dataList: TreeItemData[]) {
    const ids = new Set(dataList.map((item) => item.id))
    for (const id of [...this.items.keys()]) {
      if (!ids.has(id)) this.removeTreeItem(id)
    }

    for (const data of dataList) {
      const kind = data.kind ?? (data.revealed ? 'photo' : 'gift')
      const existing = this.items.get(data.id)
      if (existing && existing.kind === kind && existing.src === data.src) {
        existing.anchor = data.anchor
        existing.treePoint.set(data.anchor.x, data.anchor.y, data.anchor.z)
        existing.photoIndex = data.photoIndex ?? -1
        continue
      }
      if (existing) this.removeTreeItem(data.id)
      if (kind === 'photo') this.createPhotoItem(data)
      else this.createGiftItem(data)
    }
  }

  pickItem(clientX: number, clientY: number): PickResult | null {
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointerNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    )
    this.treeGroup.updateMatrixWorld(true)
    this.camera.updateMatrixWorld()
    this.raycaster.setFromCamera(this.pointerNdc, this.camera)
    const pickables: THREE.Object3D[] = []
    this.items.forEach((item) => pickables.push(...item.pickables))
    const hit = this.raycaster.intersectObjects(pickables, false)[0]
    if (!hit) return null
    return {
      id: hit.object.userData.itemId as string,
      kind: hit.object.userData.pickKind as 'gift' | 'photo',
      photoIndex: (hit.object.userData.photoIndex as number | undefined) ?? -1,
    }
  }

  setHoveredItem(id: string | null) {
    this.hoveredItemId = id
  }

  private makePhotoTexture(data: TreeItemData): Promise<THREE.CanvasTexture | null> {
    return new Promise((resolve) => {
      const image = new Image()
      image.onerror = () => resolve(null)
      image.onload = () => {
        const canvas = document.createElement('canvas')
        canvas.width = 512
        canvas.height = 640
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(null)
          return
        }
        ctx.fillStyle = '#f4ecd8'
        ctx.fillRect(0, 0, 512, 640)
        const scale = Math.max(448 / image.width, 500 / image.height)
        const width = image.width * scale
        const height = image.height * scale
        ctx.drawImage(image, 32 + (448 - width) / 2, 32 + (500 - height) / 2, width, height)
        ctx.textAlign = 'center'
        ctx.fillStyle = '#4a4031'
        ctx.font = '22px "PingFang SC", sans-serif'
        ctx.fillText(data.caption.slice(0, 16), 256, 572)
        if (data.blessing) {
          ctx.fillStyle = '#8a5d3b'
          ctx.font = '18px "Songti SC", serif'
          ctx.fillText(data.blessing.slice(0, 22), 256, 608)
        }
        const texture = new THREE.CanvasTexture(canvas)
        texture.colorSpace = THREE.SRGBColorSpace
        resolve(texture)
      }
      image.src = data.src
    })
  }

  private createPhotoItem(data: TreeItemData) {
    const group = new THREE.Group()
    const material = new THREE.MeshBasicMaterial({
      color: '#f4ecd8',
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 1.33), material)
    mesh.userData.itemId = data.id
    mesh.userData.pickKind = 'photo'
    mesh.userData.photoIndex = -1
    group.add(mesh)
    this.treeGroup.add(group)

    const treePoint = new THREE.Vector3(data.anchor.x, data.anchor.y, data.anchor.z)
    const item: TreeItem = {
      id: data.id,
      kind: 'photo',
      src: data.src,
      group,
      pickables: [mesh],
      anchor: data.anchor,
      treePoint,
      scatterPoint: this.makeScatterPoint(treePoint),
      phase: Math.random() * Math.PI * 2,
      baseRot: 0,
      photoIndex: -1,
    }
    this.items.set(data.id, item)

    void this.makePhotoTexture(data).then((texture) => {
      if (this.items.get(data.id) !== item || !texture) {
        texture?.dispose()
        return
      }
      material.map = texture
      material.color.set('#ffffff')
      material.needsUpdate = true
    })
  }

  private createGiftItem(data: TreeItemData) {
    const group = new THREE.Group()
    const colorIndex =
      [...data.id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 5
    const color = [0xa83345, 0x1b6b4c, 0xc79648, 0x2d5f8b, 0x8e3b6b][colorIndex]
    const ribbonColor = colorIndex % 2 === 0 ? 0xffe0a0 : 0xf6f0dc
    const boxMaterial = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.18,
      roughness: 0.35,
      metalness: 0.12,
    })
    const ribbonMaterial = new THREE.MeshStandardMaterial({
      color: ribbonColor,
      emissive: ribbonColor,
      emissiveIntensity: 0.25,
      roughness: 0.3,
    })
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), boxMaterial)
    const ribbonA = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.075, 0.46), ribbonMaterial)
    const ribbonB = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.46, 0.46), ribbonMaterial)
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.028, 8, 16), ribbonMaterial)
    bow.position.y = 0.25
    bow.rotation.x = Math.PI / 2
    group.add(box, ribbonA, ribbonB, bow)
    this.treeGroup.add(group)

    const pickables = [box, ribbonA, ribbonB, bow]
    const photoIndex = data.photoIndex ?? -1
    pickables.forEach((mesh) => {
      mesh.userData.itemId = data.id
      mesh.userData.pickKind = 'gift'
      mesh.userData.photoIndex = photoIndex
    })
    const treePoint = new THREE.Vector3(data.anchor.x, data.anchor.y, data.anchor.z)
    this.items.set(data.id, {
      id: data.id,
      kind: 'gift',
      src: data.src,
      group,
      pickables,
      anchor: data.anchor,
      treePoint,
      scatterPoint: this.makeScatterPoint(treePoint),
      phase: Math.random() * Math.PI * 2,
      baseRot: Math.random() * Math.PI,
      photoIndex,
    })
  }

  private makeScatterPoint(_point: THREE.Vector3) {
    const arm = Math.floor(Math.random() * 3)
    const reach = Math.pow(Math.random(), 0.68)
    const radius = 1.8 + reach * 11.2
    const theta = (arm * TAU) / 3 + reach * 3.8 + (Math.random() - 0.5) * 0.7
    const thickness = (1 - reach * 0.55) * 2.4
    const flatY = (Math.random() - 0.5) * thickness
    const tilt = 0.32
    return new THREE.Vector3(
      Math.cos(theta) * radius,
      flatY * Math.cos(tilt) - Math.sin(theta) * radius * Math.sin(tilt) + 0.35,
      flatY * Math.sin(tilt) + Math.sin(theta) * radius * Math.cos(tilt),
    )
  }

  private removeTreeItem(id: string) {
    const item = this.items.get(id)
    if (!item) return
    this.treeGroup.remove(item.group)
    item.group.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose()
        const materials = Array.isArray(child.material) ? child.material : [child.material]
        materials.forEach((material) => {
          if (material instanceof THREE.MeshBasicMaterial) material.map?.dispose()
          material.dispose()
        })
      }
    })
    if (this.hoveredItemId === id) this.hoveredItemId = null
    this.items.delete(id)
  }

  /** 将树上的局部坐标投影为屏幕像素，用于让明信片跟随树旋转 */
  projectTreePoint(anchor: TreeAnchor) {
    this.treeGroup.updateMatrixWorld(true)
    const spreadScale = 1 + this.explode * 0.85
    const world = new THREE.Vector3(anchor.x * spreadScale, anchor.y * spreadScale, anchor.z * spreadScale)
    this.treeGroup.localToWorld(world)
    const depth = Math.max(this.camera.position.z - world.z, 1)
    const projected = world.clone().project(this.camera)
    const width = this.container.clientWidth
    const height = this.container.clientHeight
    return {
      x: ((projected.x + 1) / 2) * width,
      y: ((1 - projected.y) / 2) * height,
      scale: THREE.MathUtils.clamp(16 / depth, 0.62, 1.35),
      spread: this.explode,
      yaw: anchor.angle + this.treeGroup.rotation.y,
      visible: projected.z > -1 && projected.z < 1,
    }
  }

  private resize() {
    const width = Math.max(this.container.clientWidth, 1)
    const height = Math.max(this.container.clientHeight, 1)
    const pixelRatio = Math.min(window.devicePixelRatio, 2)
    this.bloomScale = width < 640 ? 0.32 : 1
    this.exposure = width < 640 ? 0.78 : 1.15
    this.renderer.toneMappingExposure = this.exposure
    const bloomPass = this.composer.passes.find((item) => item instanceof UnrealBloomPass)
    if (bloomPass instanceof UnrealBloomPass) {
      bloomPass.strength = this.bloomBase * this.bloomScale
    }
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.renderer.setPixelRatio(pixelRatio)
    this.renderer.setSize(width, height)
    this.composer.setSize(width, height)
    for (const item of [this.tree, this.snow, this.stars]) {
      item.material.uniforms.uPixelRatio.value = pixelRatio
    }
  }

  private animate = () => {
    this.frame = requestAnimationFrame(this.animate)
    const dt = Math.min(this.clock.getDelta(), 0.05)
    const time = this.clock.elapsedTime

    const { x, y, spread, present } = this.input
    if (present !== this.gestureActive) {
      this.gestureActive = present
      if (!present) {
        this.targetY = this.treeGroup.rotation.y
        this.targetX = this.treeGroup.rotation.x
      }
    }

    if (present) {
      const desiredY = x * Math.PI * 1.1
      const desiredX = THREE.MathUtils.clamp(-y * 0.26, -0.26, 0.26)
      this.targetY += (desiredY - this.targetY) * Math.min(1, dt * 6)
      this.targetX += (desiredX - this.targetX) * Math.min(1, dt * 6)
      this.setExplodeTarget(1 - THREE.MathUtils.smoothstep(spread, 0.25, 0.78))
    } else if (this.autoSpin) {
      this.targetY += dt * 0.16
    }

    this.treeGroup.rotation.y += (this.targetY - this.treeGroup.rotation.y) * Math.min(1, dt * 3.2)
    this.treeGroup.rotation.x += (this.targetX - this.treeGroup.rotation.x) * Math.min(1, dt * 3.2)
    this.treeGroup.position.y = Math.sin(time * 0.6) * 0.1
    const dolly = this.container.clientWidth < 640 ? 6.8 : 9.5
    this.camera.position.z += (this.targetZ - dolly * this.explode - this.camera.position.z) * Math.min(1, dt * 3)
    this.camera.lookAt(0, 0.2, 0)

    const progress =
      this.explodeTarget === this.explodeFrom
        ? 1
        : Math.min(1, (performance.now() - this.explodeStart) / 1450)
    const eased =
      progress < 0.5 ? 4 * progress * progress * progress : 1 - Math.pow(-2 * progress + 2, 3) / 2
    this.explode = this.explodeFrom + (this.explodeTarget - this.explodeFrom) * eased

    const swirl = Math.sin(this.explode * Math.PI) * 2.8
    const galaxyAngle = time * 0.22 + swirl
    const cosGalaxy = Math.cos(galaxyAngle)
    const sinGalaxy = Math.sin(galaxyAngle)
    const positions = this.tree.positions
    if (this.explode > 0.0005) {
      for (let i = 0; i < positions.length; i += 3) {
        const sx = this.scatter[i]
        const sy = this.scatter[i + 1]
        const sz = this.scatter[i + 2]
        const rx = sx * cosGalaxy - sz * sinGalaxy
        const rz = sx * sinGalaxy + sz * cosGalaxy
        const wave = Math.sin(time * 0.9 + this.tree.phases[i / 3]) * 0.35 * this.explode
        positions[i] = this.basePositions[i] * (1 - this.explode) + rx * this.explode
        positions[i + 1] = this.basePositions[i + 1] * (1 - this.explode) + (sy + wave) * this.explode
        positions[i + 2] = this.basePositions[i + 2] * (1 - this.explode) + rz * this.explode
      }
      this.tree.geometry.attributes.position.needsUpdate = true
    } else if (this.explode !== 0) {
      positions.set(this.basePositions)
      this.tree.geometry.attributes.position.needsUpdate = true
      this.explode = 0
    }

    if (this.showSnow) {
      const snowPositions = this.snow.positions
      for (let i = 0; i < this.snowSpeeds.length; i++) {
        const index = i * 3 + 1
        snowPositions[index] -= this.snowSpeeds[i] * dt
        snowPositions[i * 3] += Math.sin(time * 0.7 + i) * dt * 0.12
        if (snowPositions[index] < -10) snowPositions[index] = 10
      }
      this.snow.geometry.attributes.position.needsUpdate = true
    }

    this.tree.material.uniforms.uTime.value = time
    this.snow.material.uniforms.uTime.value = time
    this.stars.material.uniforms.uTime.value = time

    const itemPoint = new THREE.Vector3()
    this.items.forEach((item) => {
      const sx = item.scatterPoint.x
      const sz = item.scatterPoint.z
      const rx = sx * cosGalaxy - sz * sinGalaxy
      const rz = sx * sinGalaxy + sz * cosGalaxy
      itemPoint.set(
        item.treePoint.x + (rx - item.treePoint.x) * this.explode,
        item.treePoint.y + (item.scatterPoint.y - item.treePoint.y) * this.explode,
        item.treePoint.z + (rz - item.treePoint.z) * this.explode,
      )
      itemPoint.y += Math.sin(time * (item.kind === 'photo' ? 0.9 : 0.8) + item.phase) * (item.kind === 'photo' ? 0.12 : 0.09)
      item.group.position.copy(itemPoint)
      if (item.kind === 'photo') {
        item.group.lookAt(this.camera.position)
      } else {
        item.group.rotation.y = item.baseRot + time * 0.35
        item.group.rotation.z = Math.sin(time * 0.7 + item.phase) * 0.08
      }
      const targetScale = (this.hoveredItemId === item.id ? 1.25 : 1) * (1 - this.explode * 0.78)
      const scale = item.group.scale.x + (targetScale - item.group.scale.x) * Math.min(1, dt * 10)
      item.group.scale.setScalar(scale)
    })

    const bloomPass = this.composer.passes.find((item) => item instanceof UnrealBloomPass)
    if (bloomPass instanceof UnrealBloomPass) {
      bloomPass.strength += (this.bloomBase * this.bloomScale - bloomPass.strength) * Math.min(1, dt * 2.5)
    }
    this.composer.render()
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.resizeObserver.disconnect()
    for (const id of [...this.items.keys()]) this.removeTreeItem(id)
    for (const item of [this.tree, this.snow, this.stars]) {
      item.geometry.dispose()
      item.material.dispose()
    }
    this.composer.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}

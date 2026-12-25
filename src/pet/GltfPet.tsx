'use client'

import { memo, useEffect, useRef, useState } from 'react'
import {
  AnimationMixer,
  Box3,
  CanvasTexture,
  Clock,
  DirectionalLight,
  Group,
  HemisphereLight,
  LinearFilter,
  LoopOnce,
  OrthographicCamera,
  Scene,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  WebGLRenderer,
} from 'three'
import type {
  AnimationAction,
  AnimationClip,
  Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Skeleton,
  SkinnedMesh,
  Texture,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { STAGE_META } from '../data/personalities'
import type { PetVitality } from '../data/growth'
import { isSpeaking } from '../lib/speech'
import { fetchModelBuffer } from './modelCache'
import type { PetCue, PetCueName } from './types'

interface Props {
  src: string
  stage: number
  cue: PetCue | null
  vitality?: PetVitality
  onTap?: () => void
  idleClips?: string[]
  actionClips?: string[]
  rotationY?: number
  textures?: Record<string, string>
  /** 为 true 时暂停渲染循环（如上层弹窗里另有一个 3D 画布时，省电省显存带宽） */
  paused?: boolean
}

/** 宠物在舞台上的目标高度（世界单位）。可见高度 2.35，地面在 y=0，留出跳跃/升级演出的头顶余量 */
const TARGET_HEIGHT = 1.38
const FRUSTUM = 2.35
const CAMERA_Y = 0.82
const IDLE_SPEED_BY_VITALITY: Record<PetVitality, number> = {
  happy: 0.68,
  normal: 0.55,
  low: 0.34,
}
const SAD_IDLE_SPEED = 0.7
const ACTION_SPEED = 0.8
/** 部分模型的 Happy/Show 剪辑长达 7.4s：超过这个时长就提前柔和回到待机，保证反馈节奏一致 */
const LONG_CLIP_SECONDS = 3
const LONG_CLIP_CUTOFF_MS = 3200
const TAP_SLOP = 6
const DRAG_SPEED = 0.012
const RECENTER_DELAY_MS = 3000
const FIT_SAMPLES = 8

// ---------- 表情图集：_Es（眼）/_Mh（嘴）贴图都是 2 列 × 4 行，网格 UV 默认落在左上格 ----------
type Cell = readonly [col: number, row: number]
const EYE = {
  normal: [0, 0],
  surprised: [0, 1],
  closed: [0, 2],
  sad: [1, 2],
  laugh: [0, 3],
  dizzy: [1, 3],
} as const satisfies Record<string, Cell>
const MOUTH = {
  closed: [0, 0],
  open: [1, 0],
  talk: [1, 1],
  sad: [1, 2],
} as const satisfies Record<string, Cell>

type MoveKind = 'tap' | 'hop' | 'doubleHop' | 'chew' | 'spin' | 'shake' | 'highfive' | 'levelup'
type ClipMood = 'happy' | 'show' | 'any'

interface CueSpec {
  clip: ClipMood
  move: MoveKind
  /** 程序化演出时长（秒） */
  dur: number
  eye: Cell
  mouth: Cell
  exprMs: number
  after?: { eye: Cell; mouth: Cell; ms: number }
  chew?: boolean
  glyph?: string
  count?: number
  zoom?: number
}

const WASH: CueSpec = {
  clip: 'show',
  move: 'shake',
  dur: 1.0,
  eye: EYE.laugh,
  mouth: MOUTH.talk,
  exprMs: 1300,
  glyph: '🫧',
  count: 7,
}

const CUE_SPEC: Record<PetCueName, CueSpec> = {
  TapBody: { clip: 'any', move: 'tap', dur: 0.5, eye: EYE.closed, mouth: MOUTH.open, exprMs: 1300, glyph: '💗', count: 3 },
  Shake: WASH,
  wash: WASH,
  feed: { clip: 'happy', move: 'chew', dur: 0.9, eye: EYE.closed, mouth: MOUTH.open, exprMs: 1500, chew: true, glyph: '💖', count: 5 },
  play: { clip: 'show', move: 'doubleHop', dur: 1.0, eye: EYE.laugh, mouth: MOUTH.open, exprMs: 1500, glyph: '✨', count: 6 },
  spin: {
    clip: 'happy',
    move: 'spin',
    dur: 1.2,
    eye: EYE.laugh,
    mouth: MOUTH.open,
    exprMs: 1200,
    after: { eye: EYE.dizzy, mouth: MOUTH.talk, ms: 1000 },
    glyph: '💫',
    count: 4,
  },
  highfive: { clip: 'show', move: 'highfive', dur: 0.85, eye: EYE.laugh, mouth: MOUTH.open, exprMs: 1300, glyph: '✨', count: 6, zoom: 0.06 },
  checkin: { clip: 'happy', move: 'hop', dur: 0.6, eye: EYE.laugh, mouth: MOUTH.open, exprMs: 1300, glyph: '⭐', count: 5 },
  levelup: {
    clip: 'show',
    move: 'levelup',
    dur: 1.8,
    eye: EYE.surprised,
    mouth: MOUTH.open,
    exprMs: 700,
    after: { eye: EYE.laugh, mouth: MOUTH.open, ms: 1600 },
    glyph: '🌟',
    count: 10,
    zoom: 0.08,
  },
}

const CLIP_MOOD_RE: Record<Exclude<ClipMood, 'any'>, RegExp> = {
  happy: /happy|yes|dance/i,
  show: /show|wave|thumbs|jump/i,
}

interface MoveOut {
  y: number
  rx: number
  ry: number
  rz: number
  sxz: number
  sy: number
}

const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)
const clamp01 = (x: number) => Math.max(0, Math.min(1, x))

/** 程序化演出：在骨骼动画之上叠加整只宠物的跳跃/转身/抖水/前倾/挤压回弹（p ∈ [0,1)） */
function evalMove(kind: MoveKind, p: number, out: MoveOut) {
  out.y = 0
  out.rx = 0
  out.ry = 0
  out.rz = 0
  out.sxz = 1
  out.sy = 1
  const arc = Math.sin(p * Math.PI)
  const decay = 1 - p
  switch (kind) {
    case 'tap': {
      const w = Math.sin(p * Math.PI * 2) * decay
      out.sy = 1 - 0.09 * w
      out.sxz = 1 + 0.06 * w
      break
    }
    case 'hop':
      out.y = 0.16 * arc
      out.sy = 1 + 0.06 * arc
      out.sxz = 1 - 0.03 * arc
      break
    case 'doubleHop': {
      const h = Math.abs(Math.sin(p * Math.PI * 2))
      out.y = 0.13 * h
      out.sy = 1 + 0.05 * h
      break
    }
    case 'chew': {
      const w = Math.sin(p * Math.PI * 6) * decay
      out.sy = 1 - 0.05 * w
      out.sxz = 1 + 0.035 * w
      break
    }
    case 'spin':
      out.ry = easeInOut(p) * Math.PI * 2
      out.y = 0.06 * arc
      break
    case 'shake': {
      const w = Math.sin(p * Math.PI * 2 * 7) * decay
      out.rz = 0.2 * w
      out.sxz = 1 + 0.04 * Math.abs(w)
      break
    }
    case 'highfive':
      out.y = 0.2 * arc
      // 绕 X 轴正向旋转 = 头部朝镜头方向前倾（模型面朝 +Z）
      out.rx = 0.28 * arc
      out.sxz = 1 + 0.08 * arc
      out.sy = 1 + 0.08 * arc
      break
    case 'levelup':
      out.y = 0.28 * arc
      out.ry = easeInOut(clamp01((p - 0.15) / 0.7)) * Math.PI * 2
      out.sxz = 1 + 0.12 * arc
      out.sy = 1 + 0.12 * arc
      break
  }
}

// ---------- 共享 Loader：模型字节由有界 LRU modelCache 管理（上限 6 个防 OOM） ----------
let sharedGltfLoader: GLTFLoader | null = null
let sharedTexLoader: TextureLoader | null = null

function getGltfLoader(): GLTFLoader {
  if (!sharedGltfLoader) {
    sharedGltfLoader = new GLTFLoader()
    sharedGltfLoader.setMeshoptDecoder(MeshoptDecoder)
  }
  return sharedGltfLoader
}

function getTexLoader(): TextureLoader {
  if (!sharedTexLoader) {
    sharedTexLoader = new TextureLoader()
  }
  return sharedTexLoader
}

function loadTextureAsync(url: string): Promise<Texture | null> {
  return new Promise((resolve) => {
    getTexLoader().load(
      url,
      (tex) => {
        tex.colorSpace = SRGBColorSpace
        tex.flipY = false
        // 正交相机下缩放固定，关闭 mipmap 节省 ~33% 显存和上传耗时
        tex.generateMipmaps = false
        tex.minFilter = LinearFilter
        tex.magFilter = LinearFilter
        resolve(tex)
      },
      undefined,
      () => resolve(null),
    )
  })
}

function isMesh(o: Object3D): o is Mesh {
  return (o as Mesh).isMesh === true
}

function materialsOf(mesh: Mesh): Material[] {
  return (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).filter(Boolean)
}

/** 判断五官网格 UV 是否落在 2×4 表情图集的左上首格（排除 maomao/taotao 全幅 UV 立体口腔网格） */
function isAtlas2x4Mesh(mesh: Mesh): boolean {
  const uv = mesh.geometry?.getAttribute('uv')
  if (!uv || uv.count === 0) return false
  let minU = Infinity
  let maxU = -Infinity
  let minV = Infinity
  let maxV = -Infinity
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i)
    const v = uv.getY(i)
    if (u < minU) minU = u
    if (u > maxU) maxU = u
    if (v < minV) minV = v
    if (v > maxV) maxV = v
  }
  return minU >= -0.05 && maxU <= 0.55 && minV >= -0.05 && maxV <= 0.3
}

/** 彻底释放模型：几何体、骨骼 boneTexture、材质及材质上挂的全部贴图 */
function disposeObject(obj: Object3D) {
  const textures = new Set<Texture>()
  const materials = new Set<Material>()
  const skeletons = new Set<Skeleton>()
  obj.traverse((o) => {
    if (!isMesh(o)) return
    o.geometry?.dispose()
    const sk = o as SkinnedMesh
    if (sk.isSkinnedMesh && sk.skeleton) skeletons.add(sk.skeleton)
    for (const mat of materialsOf(o)) {
      materials.add(mat)
      for (const v of Object.values(mat as unknown as Record<string, unknown>)) {
        if (v && (v as Texture).isTexture) textures.add(v as Texture)
      }
    }
  })
  for (const sk of skeletons) sk.dispose()
  for (const tex of textures) tex.dispose()
  for (const mat of materials) mat.dispose()
}

/**
 * 计算“真实可见姿态”的包围盒：对蒙皮网格逐顶点做骨骼变换（getVertexPosition），
 * 跳过被隐藏的网格（如无贴图的特效片）。顶点过多时等距抽样以控制耗时。
 */
function expandByVisibleVertices(root: Object3D, box: Box3) {
  root.updateMatrixWorld(true)
  const v = new Vector3()
  root.traverse((o) => {
    if (!isMesh(o) || !o.visible) return
    const pos = o.geometry?.getAttribute('position')
    if (!pos) return
    const step = Math.max(1, Math.floor(pos.count / 2500))
    for (let i = 0; i < pos.count; i += step) {
      o.getVertexPosition(i, v)
      v.applyMatrix4(o.matrixWorld)
      box.expandByPoint(v)
    }
  })
}

interface ExprState {
  eye: Cell
  mouth: Cell
  until: number
  chew: boolean
}

interface Particle {
  sprite: Sprite
  mat: SpriteMaterial
  vx: number
  vy: number
  age: number
  life: number
  spin: number
  baseScale: number
}

/** 渲染循环与触发逻辑之间共享的可变运行时状态（不触发 React 重渲染） */
interface Runtime {
  move: { kind: MoveKind; start: number; dur: number } | null
  expr: ExprState | null
  after: { eye: Cell; mouth: Cell; from: number; until: number } | null
  zoom: { start: number; dur: number; amt: number } | null
  nextBlinkAt: number
  blinkUntil: number
  spawn: (glyph: string, count: number) => void
  reducedMotion: boolean
}

export const GltfPet = memo(function GltfPet({
  src,
  stage,
  cue,
  vitality = 'normal',
  onTap,
  idleClips,
  actionClips,
  rotationY = 0,
  textures,
  paused = false,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<Group | null>(null)
  const fxRef = useRef<Group | null>(null)
  const currentModelRef = useRef<Object3D | null>(null)
  const mixerRef = useRef<AnimationMixer | null>(null)
  const idleRef = useRef<AnimationAction | null>(null)
  const activeActionRef = useRef<AnimationAction | null>(null)
  const actionCutoffRef = useRef(Number.POSITIVE_INFINITY)
  const clipsRef = useRef<AnimationClip[]>([])
  const triggerRef = useRef<(name: PetCueName) => void>(() => {})
  const returnToIdleRef = useRef<(from: AnimationAction | null) => void>(() => {})
  const applyVitalityRef = useRef<((v: PetVitality) => void) | null>(null)
  const fitModelRef = useRef<(() => void) | null>(null)
  const renderOnceRef = useRef<(() => void) | null>(null)
  const syncLoopRef = useRef<(() => void) | null>(null)
  const runtimeRef = useRef<Runtime | null>(null)
  const eyeTexRef = useRef<Texture[]>([])
  const mouthTexRef = useRef<Texture[]>([])
  const loadingRef = useRef(true)
  const handledNonceRef = useRef<number | null>(null)
  const stageRef = useRef(stage)
  stageRef.current = stage
  const vitalityRef = useRef<PetVitality>(vitality)
  vitalityRef.current = vitality
  const pausedRef = useRef(paused)
  pausedRef.current = paused

  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const statusRef = useRef(status)
  statusRef.current = status

  const onTapRef = useRef(onTap)
  onTapRef.current = onTap
  const idleNamesRef = useRef(idleClips)
  idleNamesRef.current = idleClips
  const actionNamesRef = useRef(actionClips)
  actionNamesRef.current = actionClips
  const texturesRef = useRef(textures)
  texturesRef.current = textures

  const texturesKey = textures ? JSON.stringify(textures) : ''

  // 1. 持久化 WebGLRenderer / Scene / Camera / 灯光 / 粒子层；页面后台、滚出视口或 paused 时自动暂停渲染
  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    let raf = 0
    let running = false
    let inViewport = true
    let contextLost = false

    const scene = new Scene()
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100)
    const rawDpr = window.devicePixelRatio || 1
    const dpr = Math.min(rawDpr, 1.5)
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const cores = navigator.hardwareConcurrency || 4
    // 移动端单宠卡通场景：低核 30fps，主流 45~60fps；避免无谓耗电发热
    const targetFps = reducedMotion ? 24 : cores >= 6 ? 60 : cores >= 4 ? 45 : 30
    const frameInterval = 1000 / targetFps

    let renderer: WebGLRenderer
    try {
      renderer = new WebGLRenderer({
        alpha: true,
        // 渲染 DPR 已通过 Math.min(rawDpr, 1.5) 封顶，用折算后的 dpr 判断开启 MSAA 抗锯齿
        antialias: dpr <= 1.5,
        powerPreference: 'default',
      })
    } catch (err) {
      console.error('[gltf] WebGL unavailable', err)
      loadingRef.current = false
      setStatus('failed')
      return
    }
    renderer.setPixelRatio(dpr)
    renderer.setClearColor(0x000000, 0)
    const canvas = renderer.domElement
    canvas.style.width = '100%'
    canvas.style.height = '100%'
    // 放行纵向滚动（小屏可以按住舞台继续下滑到打卡区），水平方向由我们接管做 360° 拖拽旋转
    canvas.style.touchAction = 'pan-y'
    host.appendChild(canvas)

    scene.add(new HemisphereLight(0xffffff, 0xe3c9a8, 1.4))
    const dir = new DirectionalLight(0xffffff, 1.15)
    dir.position.set(2.5, 4, 3)
    scene.add(dir)
    const fill = new DirectionalLight(0xffd9b0, 0.5)
    fill.position.set(-3, 1.5, 2)
    scene.add(fill)

    const root = new Group()
    root.scale.setScalar(STAGE_META[stageRef.current]?.scale ?? 1)
    scene.add(root)
    rootRef.current = root
    const fx = new Group()
    root.add(fx)
    fxRef.current = fx

    // ---------- 轻量 Emoji 粒子（爱心/泡泡/星星），对象池复用 ----------
    const particleLayer = new Group()
    scene.add(particleLayer)
    const glyphTextures = new Map<string, CanvasTexture>()
    const particles: Particle[] = []
    const MAX_PARTICLES = 24

    const glyphTexture = (glyph: string): CanvasTexture | null => {
      const hit = glyphTextures.get(glyph)
      if (hit) return hit
      const c = document.createElement('canvas')
      c.width = 64
      c.height = 64
      const ctx = c.getContext('2d')
      if (!ctx) return null
      ctx.font = '48px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(glyph, 32, 36)
      const tex = new CanvasTexture(c)
      tex.colorSpace = SRGBColorSpace
      glyphTextures.set(glyph, tex)
      return tex
    }

    const spawn = (glyph: string, count: number) => {
      if (reducedMotion || contextLost) return
      const tex = glyphTexture(glyph)
      if (!tex) return
      const s = root.scale.x
      for (let i = 0; i < count; i++) {
        let p = particles.find((x) => !x.sprite.visible)
        if (!p) {
          if (particles.length >= MAX_PARTICLES) break
          const mat = new SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false })
          const sprite = new Sprite(mat)
          sprite.renderOrder = 10
          particleLayer.add(sprite)
          p = { sprite, mat, vx: 0, vy: 0, age: 0, life: 1, spin: 0, baseScale: 0.24 }
          particles.push(p)
        }
        p.mat.map = tex
        p.mat.opacity = 1
        p.mat.rotation = (Math.random() - 0.5) * 0.6
        p.age = 0
        p.life = 1.0 + Math.random() * 0.5
        p.vx = (Math.random() - 0.5) * 0.7
        p.vy = 0.55 + Math.random() * 0.55
        p.spin = (Math.random() - 0.5) * 1.6
        p.baseScale = (0.2 + Math.random() * 0.12) * Math.max(0.85, s)
        p.sprite.position.set((Math.random() - 0.5) * 0.9 * s, (0.45 + Math.random() * 0.8) * s, 0.8)
        p.sprite.scale.setScalar(p.baseScale * 0.6)
        p.sprite.visible = true
      }
    }

    const updateParticles = (dt: number) => {
      for (const p of particles) {
        if (!p.sprite.visible) continue
        p.age += dt
        if (p.age >= p.life) {
          p.sprite.visible = false
          continue
        }
        const k = p.age / p.life
        p.sprite.position.x += p.vx * dt
        p.sprite.position.y += p.vy * dt
        p.vy *= 1 - 0.6 * dt
        p.mat.rotation += p.spin * dt
        p.mat.opacity = 1 - k * k
        p.sprite.scale.setScalar(p.baseScale * (k < 0.15 ? 0.6 + (k / 0.15) * 0.4 : 1))
      }
    }

    const now0 = performance.now()
    const rt: Runtime = {
      move: null,
      expr: null,
      after: null,
      zoom: null,
      nextBlinkAt: now0 + 2500 + Math.random() * 2000,
      blinkUntil: 0,
      spawn,
      reducedMotion,
    }
    runtimeRef.current = rt

    const renderOnce = () => {
      if (!contextLost) renderer.render(scene, camera)
    }
    renderOnceRef.current = renderOnce

    let lastW = 0
    let lastH = 0
    let resizeRaf = 0

    const applyResize = (force = false) => {
      const w = Math.max(1, Math.round(host.clientWidth))
      const h = Math.max(1, Math.round(host.clientHeight))
      // 忽略手机地址栏滑动导致的 <2px 抖动，避免重建 WebGL 帧缓冲引起闪烁
      if (!force && Math.abs(w - lastW) < 2 && Math.abs(h - lastH) < 2) return
      lastW = w
      lastH = h
      renderer.setSize(w, h, false)
      const aspect = w / h
      camera.left = (-FRUSTUM * aspect) / 2
      camera.right = (FRUSTUM * aspect) / 2
      camera.top = FRUSTUM / 2
      camera.bottom = -FRUSTUM / 2
      camera.position.set(0, CAMERA_Y, 5)
      camera.lookAt(0, CAMERA_Y, 0)
      camera.updateProjectionMatrix()
      fitModelRef.current?.()
      renderOnce()
    }
    applyResize(true)

    const ro = new ResizeObserver(() => {
      if (resizeRaf) return
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0
        applyResize(false)
      })
    })
    ro.observe(host)

    // ---------- 手势：水平拖拽 360° 旋转（惯性阻尼 + 3s 后回正），<6px 轻点才算摸摸 ----------
    const drag = { yaw: 0, vel: 0, holding: false, lastInteract: 0 }
    let hoverLook = 0
    let downId: number | null = null
    let downX = 0
    let downY = 0
    let lastX = 0
    let lastT = 0
    let dragging = false

    const handleTap = () => {
      if (statusRef.current !== 'ready') return
      // 有 onTap 时由外部 setCue 统一驱动动作，避免同一次点击触发两次
      if (onTapRef.current) onTapRef.current()
      else triggerRef.current('TapBody')
    }

    const onDown = (e: PointerEvent) => {
      if (downId !== null) return
      if (e.pointerType === 'mouse' && e.button !== 0) return
      downId = e.pointerId
      downX = lastX = e.clientX
      downY = e.clientY
      lastT = performance.now()
      dragging = false
      drag.vel = 0
      drag.holding = true
      drag.lastInteract = lastT
    }
    const onMove = (e: PointerEvent) => {
      if (downId === null) {
        if (e.pointerType === 'mouse') {
          const rect = canvas.getBoundingClientRect()
          hoverLook = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5
        }
        return
      }
      if (e.pointerId !== downId) return
      const dx = e.clientX - downX
      const dy = e.clientY - downY
      if (!dragging) {
        if (Math.abs(dx) > TAP_SLOP && Math.abs(dx) > Math.abs(dy)) {
          dragging = true
          lastX = e.clientX
          try {
            canvas.setPointerCapture(e.pointerId)
          } catch {
            // ignore
          }
        } else if (Math.abs(dy) > TAP_SLOP) {
          // 纵向手势交给浏览器滚动页面，不再算轻点
          downId = null
          drag.holding = false
        }
        return
      }
      const t = performance.now()
      const step = (e.clientX - lastX) * DRAG_SPEED
      drag.yaw += step
      drag.vel = Math.max(-12, Math.min(12, step / (Math.max(8, t - lastT) / 1000)))
      lastX = e.clientX
      lastT = t
      drag.lastInteract = t
    }
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== downId) return
      const wasDragging = dragging
      downId = null
      dragging = false
      drag.holding = false
      const t = performance.now()
      drag.lastInteract = t
      try {
        canvas.releasePointerCapture(e.pointerId)
      } catch {
        // ignore
      }
      if (wasDragging) {
        // 停住后再松手不给惯性
        if (t - lastT > 90) drag.vel = 0
        return
      }
      drag.vel = 0
      if (Math.hypot(e.clientX - downX, e.clientY - downY) <= TAP_SLOP) handleTap()
    }
    const onCancel = (e: PointerEvent) => {
      if (e.pointerId !== downId) return
      downId = null
      dragging = false
      drag.holding = false
    }
    const onLeave = () => {
      hoverLook = 0
    }
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onCancel)
    canvas.addEventListener('pointerleave', onLeave)

    // ---------- 表情：眨眼 / 说话口型 / 互动表情 / 低活力委屈脸 ----------
    let lastEye: Cell | null = null
    let lastMouth: Cell | null = null
    let lastEyeTexs: Texture[] | null = null
    let lastMouthTexs: Texture[] | null = null
    const setCell = (texs: Texture[], cell: Cell) => {
      for (const t of texs) t.offset.set(cell[0] * 0.5, cell[1] * 0.25)
    }
    const updateExpression = (time: number) => {
      const eyes = eyeTexRef.current
      const mouths = mouthTexRef.current
      if (!eyes.length && !mouths.length) return
      const low = vitalityRef.current === 'low'
      let eye: Cell = low ? EYE.sad : EYE.normal
      let mouth: Cell = low ? MOUTH.sad : MOUTH.closed
      let chewing = false
      const ex = rt.expr
      if (ex && time < ex.until) {
        eye = ex.eye
        mouth = ex.mouth
        chewing = ex.chew
      } else if (rt.after && time >= rt.after.from && time < rt.after.until) {
        eye = rt.after.eye
        mouth = rt.after.mouth
      }
      if (time > rt.nextBlinkAt) {
        rt.blinkUntil = time + 130
        // 偶尔连眨两下更灵动
        rt.nextBlinkAt = time + (Math.random() < 0.2 ? 260 : 3000 + Math.random() * 2500)
      }
      if (time < rt.blinkUntil && (eye === EYE.normal || eye === EYE.sad)) eye = EYE.closed
      if (chewing) {
        mouth = Math.floor(time / 140) % 2 ? MOUTH.open : MOUTH.closed
      } else if (!pausedRef.current && isSpeaking()) {
        // 约 6.7Hz 开合口型，跟随宠物语音
        mouth = Math.floor(time / 75) % 2 ? MOUTH.talk : MOUTH.closed
      }
      if (eye !== lastEye || eyes !== lastEyeTexs) {
        setCell(eyes, eye)
        lastEye = eye
        lastEyeTexs = eyes
      }
      if (mouth !== lastMouth || mouths !== lastMouthTexs) {
        setCell(mouths, mouth)
        lastMouth = mouth
        lastMouthTexs = mouths
      }
    }

    const clock = new Clock()
    let look = 0
    let lastFrame = 0
    const moveOut: MoveOut = { y: 0, rx: 0, ry: 0, rz: 0, sxz: 1, sy: 1 }

    const tick = (time = performance.now()) => {
      if (!running) return
      raf = requestAnimationFrame(tick)
      const elapsed = time - lastFrame
      if (elapsed < frameInterval) return
      // 保留余数，避免 45fps 等档位被 rAF 60Hz 节拍“吃掉”帧导致实际帧率偏低
      lastFrame = time - (elapsed % frameInterval)
      if (!currentModelRef.current) return
      const dt = Math.min(0.1, clock.getDelta())

      const mixer = mixerRef.current
      if (mixer) {
        mixer.update(dt)
        const active = activeActionRef.current
        if (active && time > actionCutoffRef.current) {
          actionCutoffRef.current = Number.POSITIVE_INFINITY
          returnToIdleRef.current(active)
        }
      }

      // 拖拽旋转：惯性 + 闲置回正
      if (!drag.holding) {
        if (Math.abs(drag.vel) > 0.02) {
          drag.yaw += drag.vel * dt
          drag.vel *= Math.exp(-dt * 4)
          drag.lastInteract = time
        } else {
          drag.vel = 0
          if (time - drag.lastInteract > RECENTER_DELAY_MS) {
            drag.yaw = Math.atan2(Math.sin(drag.yaw), Math.cos(drag.yaw))
            drag.yaw += (0 - drag.yaw) * Math.min(1, dt * 2.2)
          }
        }
      }
      look += (hoverLook - look) * Math.min(1, dt * 3)
      root.rotation.y = drag.yaw + look * 0.45

      const v = vitalityRef.current
      const bobAmp = v === 'happy' ? 0.014 : v === 'low' ? 0.004 : 0.008
      const bobPeriod = v === 'happy' ? 1900 : v === 'low' ? 3600 : 2600
      root.position.y = reducedMotion ? 0 : Math.sin(time / bobPeriod) * bobAmp

      // 程序化演出层
      const m = rt.move
      if (m) {
        const p = (time - m.start) / (m.dur * 1000)
        if (p >= 1 || p < 0) {
          rt.move = null
          evalMove('tap', 1, moveOut)
          moveOut.sy = 1
          moveOut.sxz = 1
        } else {
          evalMove(m.kind, p, moveOut)
        }
        fx.position.y = moveOut.y
        fx.rotation.set(moveOut.rx, moveOut.ry, moveOut.rz)
        fx.scale.set(moveOut.sxz, moveOut.sy, moveOut.sxz)
      }

      // 镜头微推进
      const z = rt.zoom
      if (z) {
        const p = (time - z.start) / (z.dur * 1000)
        camera.zoom = p >= 1 ? 1 : 1 + z.amt * Math.sin(clamp01(p) * Math.PI)
        camera.updateProjectionMatrix()
        if (p >= 1) rt.zoom = null
      }

      updateExpression(time)
      updateParticles(dt)
      renderer.render(scene, camera)
    }

    const syncLoop = () => {
      const shouldRun = !document.hidden && inViewport && !pausedRef.current && !contextLost
      if (shouldRun && !running) {
        running = true
        clock.getDelta()
        lastFrame = 0
        raf = requestAnimationFrame(tick)
      } else if (!shouldRun && running) {
        running = false
        cancelAnimationFrame(raf)
      }
    }
    syncLoopRef.current = syncLoop

    const onContextLost = (e: Event) => {
      e.preventDefault()
      contextLost = true
      syncLoop()
      setStatus('failed')
    }
    const onContextRestored = () => {
      contextLost = false
      setStatus(currentModelRef.current ? 'ready' : 'loading')
      applyResize(true)
      syncLoop()
    }
    canvas.addEventListener('webglcontextlost', onContextLost)
    canvas.addEventListener('webglcontextrestored', onContextRestored)

    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              inViewport = entries[0]?.isIntersecting ?? true
              syncLoop()
            },
            { threshold: 0.01 },
          )
        : null
    io?.observe(host)

    document.addEventListener('visibilitychange', syncLoop)
    syncLoop()

    return () => {
      running = false
      cancelAnimationFrame(raf)
      if (resizeRaf) cancelAnimationFrame(resizeRaf)
      io?.disconnect()
      document.removeEventListener('visibilitychange', syncLoop)
      ro.disconnect()
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onCancel)
      canvas.removeEventListener('pointerleave', onLeave)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', onContextRestored)
      mixerRef.current?.stopAllAction()
      mixerRef.current = null
      idleRef.current = null
      activeActionRef.current = null
      triggerRef.current = () => {}
      returnToIdleRef.current = () => {}
      applyVitalityRef.current = null
      fitModelRef.current = null
      renderOnceRef.current = null
      syncLoopRef.current = null
      runtimeRef.current = null
      eyeTexRef.current = []
      mouthTexRef.current = []
      if (currentModelRef.current) {
        fx.remove(currentModelRef.current)
        disposeObject(currentModelRef.current)
        currentModelRef.current = null
      }
      for (const p of particles) p.mat.dispose()
      for (const tex of glyphTextures.values()) tex.dispose()
      rootRef.current = null
      fxRef.current = null
      renderer.dispose()
      renderer.forceContextLoss()
      if (canvas.parentNode === host) host.removeChild(canvas)
    }
  }, [])

  // 2. 切换模型时只替换 model，并等待外部贴图同步完成后再展示（零闪白）
  useEffect(() => {
    const host = hostRef.current
    const root = rootRef.current
    const fx = fxRef.current
    if (!host || !root || !fx) return

    let cancelled = false
    loadingRef.current = true
    setStatus('loading')

    const ryParam =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('ry') : null

    const clearCurrentModel = () => {
      mixerRef.current?.stopAllAction()
      mixerRef.current = null
      idleRef.current = null
      activeActionRef.current = null
      actionCutoffRef.current = Number.POSITIVE_INFINITY
      clipsRef.current = []
      triggerRef.current = () => {}
      returnToIdleRef.current = () => {}
      applyVitalityRef.current = null
      fitModelRef.current = null
      eyeTexRef.current = []
      mouthTexRef.current = []
      const rt = runtimeRef.current
      if (rt) {
        rt.move = null
        rt.expr = null
        rt.after = null
      }
      fx.position.set(0, 0, 0)
      fx.rotation.set(0, 0, 0)
      fx.scale.set(1, 1, 1)
      if (currentModelRef.current) {
        fx.remove(currentModelRef.current)
        disposeObject(currentModelRef.current)
        currentModelRef.current = null
      }
    }

    const handleParsed = async (gltf: { scene: Group; animations?: AnimationClip[] }) => {
      if (cancelled || !rootRef.current) {
        disposeObject(gltf.scene)
        return
      }

      const model = gltf.scene
      const texMap = texturesRef.current ?? {}
      const loadedTextures = new Map<string, Texture>()

      const uniqueUrls = [...new Set(Object.values(texMap))]
      if (uniqueUrls.length) {
        const results = await Promise.all(
          uniqueUrls.map(async (url) => [url, await loadTextureAsync(url)] as const),
        )
        if (cancelled || !rootRef.current) {
          for (const [, tex] of results) tex?.dispose()
          disposeObject(model)
          return
        }
        for (const [url, tex] of results) {
          if (tex) loadedTextures.set(url, tex)
        }
      }

      // 绑定外部贴图 + 修正材质：无贴图特效片隐藏、五官贴片 alpha 镂空、特效贴图透明混合
      const unused = new Set(loadedTextures.values())
      const eyeTex = new Set<Texture>()
      const mouthTex = new Set<Texture>()
      model.traverse((o) => {
        if (!isMesh(o)) return
        let hide = false
        for (const mat of materialsOf(o)) {
          const std = mat as MeshStandardMaterial
          const url = texMap[mat.name]
          const tex = url ? loadedTextures.get(url) : undefined
          if (tex) {
            if (std.map && std.map !== tex) std.map.dispose()
            std.map = tex
            std.color?.set(0xffffff)
            unused.delete(tex)
            mat.needsUpdate = true
          }
          const name = mat.name ?? ''
          if (/_fx\d*$/i.test(name)) {
            if (!std.map) {
              // 模型自带但没有任何贴图的特效片会渲染成灰色实心块，直接隐藏
              hide = true
            } else {
              mat.transparent = true
              mat.depthWrite = false
              mat.needsUpdate = true
            }
          } else if (/_(es|mh)$/i.test(name) && std.map) {
            mat.alphaTest = 0.4
            mat.needsUpdate = true
            if (isAtlas2x4Mesh(o)) {
              if (/_es$/i.test(name)) eyeTex.add(std.map)
              else mouthTex.add(std.map)
            }
          }
        }
        if (hide) o.visible = false
      })
      // 配置里写了但模型没有对应材质的贴图：立即释放，避免孤儿纹理
      for (const tex of unused) tex.dispose()

      clearCurrentModel()

      model.rotation.y = ryParam !== null && Number.isFinite(Number(ryParam)) ? Number(ryParam) : rotationY

      const clips = gltf.animations ?? []
      clipsRef.current = clips
      const idleNames = idleNamesRef.current ?? []
      const relaxClip =
        clips.find((c) => idleNames.some((n) => c.name.toLowerCase() === n.toLowerCase())) ??
        clips.find((c) => /idle|relax|survey|stand|breath/i.test(c.name)) ??
        clips[0] ??
        null
      const sadClip = clips.find((c) => c !== relaxClip && /sad/i.test(c.name)) ?? null

      const mixer = clips.length ? new AnimationMixer(model) : null

      // 包围盒：基于待机动画多帧蒙皮后的真实姿态（而非 T-Pose 绑定姿态），修复削头/偏左
      const box = new Box3()
      if (mixer && relaxClip) {
        const sample = mixer.clipAction(relaxClip)
        sample.play()
        for (let i = 0; i < FIT_SAMPLES; i++) {
          mixer.setTime((relaxClip.duration * i) / FIT_SAMPLES)
          expandByVisibleVertices(model, box)
        }
        sample.stop()
        mixer.setTime(0)
      } else {
        expandByVisibleVertices(model, box)
      }
      if (box.isEmpty()) box.setFromObject(model)
      const size = box.getSize(new Vector3())
      const center = box.getCenter(new Vector3())

      fx.add(model)
      currentModelRef.current = model
      eyeTexRef.current = [...eyeTex]
      mouthTexRef.current = [...mouthTex]

      const fitModel = () => {
        const aspect = Math.max(0.2, host.clientWidth / Math.max(1, host.clientHeight))
        const maxW = FRUSTUM * aspect * 0.62
        const s = Math.min(TARGET_HEIGHT / Math.max(0.0001, size.y), maxW / Math.max(0.0001, size.x))
        model.scale.setScalar(s)
        model.position.set(-center.x * s, -box.min.y * s, -center.z * s)
      }
      fitModelRef.current = fitModel
      fitModel()

      if (mixer && relaxClip) {
        mixerRef.current = mixer

        const idleClipFor = (v: PetVitality) => (v === 'low' && sadClip ? sadClip : relaxClip)
        const idleSpeedFor = (clip: AnimationClip, v: PetVitality) =>
          clip === sadClip ? SAD_IDLE_SPEED : IDLE_SPEED_BY_VITALITY[v]

        const firstIdle = mixer.clipAction(idleClipFor(vitalityRef.current))
        firstIdle.enabled = true
        firstIdle.setEffectiveTimeScale(idleSpeedFor(firstIdle.getClip(), vitalityRef.current))
        firstIdle.setEffectiveWeight(1)
        firstIdle.play()
        idleRef.current = firstIdle

        const returnToIdle = (from: AnimationAction | null) => {
          const idle = idleRef.current
          activeActionRef.current = null
          actionCutoffRef.current = Number.POSITIVE_INFINITY
          if (!idle) return
          // 关键：fadeOut 归零后 three 会自动把 enabled 置为 false，fadeIn/play 都不会恢复它
          idle.enabled = true
          idle.setEffectiveTimeScale(idleSpeedFor(idle.getClip(), vitalityRef.current))
          idle.setEffectiveWeight(1)
          idle.play()
          if (from && from !== idle) idle.crossFadeFrom(from, 0.35, false)
        }
        returnToIdleRef.current = returnToIdle

        mixer.addEventListener('finished', (e) => {
          if (e.action !== activeActionRef.current) return
          returnToIdle(e.action)
        })

        applyVitalityRef.current = (v: PetVitality) => {
          const cur = idleRef.current
          if (!cur) return
          const desired = idleClipFor(v)
          if (cur.getClip() === desired) {
            cur.setEffectiveTimeScale(idleSpeedFor(desired, v))
            return
          }
          const next = mixer.clipAction(desired)
          next.enabled = true
          next.setEffectiveTimeScale(idleSpeedFor(desired, v))
          next.setEffectiveWeight(1)
          idleRef.current = next
          if (!activeActionRef.current) {
            next.play()
            next.crossFadeFrom(cur, 0.6, false)
          } else {
            cur.stop()
          }
        }

        const pickClip = (mood: ClipMood): AnimationClip | null => {
          const wanted = actionNamesRef.current ?? []
          const configured = clips.filter((c) =>
            wanted.some((n) => c.name.toLowerCase() === n.toLowerCase()),
          )
          const pool = configured.length
            ? configured
            : clips.filter((c) => c !== relaxClip && c !== sadClip && !/idle|survey|stand|death|sit/i.test(c.name))
          if (!pool.length) return null
          if (mood !== 'any') {
            const hit = pool.find((c) => CLIP_MOOD_RE[mood].test(c.name))
            if (hit) return hit
          }
          const current = activeActionRef.current?.getClip()
          const fresh = pool.filter((c) => c !== current)
          const list = fresh.length ? fresh : pool
          return list[Math.floor(Math.random() * list.length)]
        }

        const playAction = (clip: AnimationClip) => {
          const next = mixer.clipAction(clip)
          const active = activeActionRef.current
          // 同一剪辑还在播：不重置（避免硬跳帧），只叠加程序化演出与表情
          if (active === next && next.isRunning()) return
          const prev = active ?? idleRef.current
          next.reset()
          next.setLoop(LoopOnce, 1)
          // 播完停在最后一帧，由 finished 回调交叉淡入待机，杜绝回弹到绑定姿态
          next.clampWhenFinished = true
          next.setEffectiveTimeScale(clip.duration > LONG_CLIP_SECONDS ? 1 : ACTION_SPEED)
          next.setEffectiveWeight(1)
          next.play()
          if (prev && prev !== next) next.crossFadeFrom(prev, 0.22, false)
          activeActionRef.current = next
          actionCutoffRef.current =
            clip.duration > LONG_CLIP_SECONDS
              ? performance.now() + LONG_CLIP_CUTOFF_MS
              : Number.POSITIVE_INFINITY
        }

        triggerRef.current = (name: PetCueName) => {
          const spec = CUE_SPEC[name] ?? CUE_SPEC.TapBody
          const clip = pickClip(spec.clip)
          if (clip) playAction(clip)
          stageShow(spec)
        }
      } else {
        // 无骨骼动画的模型也能有程序化演出与粒子反馈
        triggerRef.current = (name: PetCueName) => stageShow(CUE_SPEC[name] ?? CUE_SPEC.TapBody)
      }

      loadingRef.current = false
      renderOnceRef.current?.()
      setStatus('ready')
    }

    const stageShow = (spec: CueSpec) => {
      const rt = runtimeRef.current
      if (!rt) return
      const now = performance.now()
      if (!rt.reducedMotion) rt.move = { kind: spec.move, start: now, dur: spec.dur }
      rt.expr = { eye: spec.eye, mouth: spec.mouth, until: now + spec.exprMs, chew: !!spec.chew }
      rt.after = spec.after
        ? { eye: spec.after.eye, mouth: spec.after.mouth, from: now + spec.exprMs, until: now + spec.exprMs + spec.after.ms }
        : null
      if (spec.zoom && !rt.reducedMotion) rt.zoom = { start: now, dur: Math.max(0.5, spec.dur), amt: spec.zoom }
      if (spec.glyph && spec.count) rt.spawn(spec.glyph, spec.count)
    }

    fetchModelBuffer(src)
      .then((buffer) => {
        if (cancelled || !rootRef.current) return
        getGltfLoader().parse(
          buffer,
          '',
          (gltf) => {
            void handleParsed(gltf).catch((err) => {
              console.error('[gltf] setup failed', err)
              if (!cancelled) {
                loadingRef.current = false
                setStatus('failed')
              }
            })
          },
          (err) => {
            console.error('[gltf] parse failed', err)
            if (!cancelled) {
              loadingRef.current = false
              setStatus('failed')
            }
          },
        )
      })
      .catch((err) => {
        console.error('[gltf] load failed', err)
        if (!cancelled) {
          loadingRef.current = false
          setStatus('failed')
        }
      })

    return () => {
      cancelled = true
    }
  }, [src, rotationY, texturesKey])

  // 3. 演出指令：按 cue.name 播放各自的动作/表情/粒子；模型加载中则等就绪后再演，同一 nonce 只演一次
  useEffect(() => {
    if (!cue) return
    if (handledNonceRef.current === cue.nonce) return
    if (loadingRef.current || status !== 'ready') return
    handledNonceRef.current = cue.nonce
    // nonce 通常是 Date.now()：模型加载太久时丢弃过期指令，避免“迟到”的动作
    if (cue.nonce > 1e12 && Date.now() - cue.nonce > 6000) return
    triggerRef.current(cue.name)
  }, [cue, status])

  useEffect(() => {
    if (rootRef.current) rootRef.current.scale.setScalar(STAGE_META[stage]?.scale ?? 1)
  }, [stage])

  useEffect(() => {
    applyVitalityRef.current?.(vitality)
  }, [vitality, status])

  useEffect(() => {
    syncLoopRef.current?.()
  }, [paused])

  return (
    <div className={`pet-stage gltf-stage ${status}`} ref={hostRef} aria-label="宠物">
      {status !== 'ready' && (
        <div className={`pet-placeholder ${status}`}>
          <span className="egg">🥚</span>
          <span className="hint">{status === 'failed' ? '模型没加载出来' : '正在醒来…'}</span>
        </div>
      )}
    </div>
  )
})

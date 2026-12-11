'use client'

import { memo, useEffect, useRef, useState } from 'react'
import {
  AnimationMixer,
  Box3,
  Clock,
  DirectionalLight,
  Group,
  HemisphereLight,
  LinearFilter,
  LoopOnce,
  OrthographicCamera,
  Scene,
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
  Texture,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { STAGE_META } from '../data/personalities'
import type { PetVitality } from '../data/growth'
import { fetchModelBuffer } from './modelCache'
import type { PetCue } from './types'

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
}

const TARGET_HEIGHT = 1.5
const FRUSTUM = 2.35
const IDLE_SPEED_BY_VITALITY: Record<PetVitality, number> = {
  happy: 0.68,
  normal: 0.55,
  low: 0.34,
}
const ACTION_SPEED = 0.8

// 复用单例 Loader，模型字节由有界 LRU modelCache 管理（上限 6 个防 OOM）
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

function disposeObject(obj: Object3D) {
  const textures = new Set<Texture>()
  const materials = new Set<Material>()
  obj.traverse((o) => {
    const m = o as Mesh
    if (!(m as unknown as { isMesh?: boolean }).isMesh) return
    m.geometry?.dispose()
    const mats = Array.isArray(m.material) ? m.material : [m.material]
    for (const mat of mats) {
      if (!mat) continue
      materials.add(mat)
      const std = mat as MeshStandardMaterial
      for (const tex of [
        std.map,
        std.normalMap,
        std.roughnessMap,
        std.metalnessMap,
        std.emissiveMap,
        std.alphaMap,
        std.aoMap,
      ]) {
        if (tex) textures.add(tex)
      }
    }
  })
  for (const tex of textures) tex.dispose()
  for (const mat of materials) mat.dispose()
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
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<Group | null>(null)
  const currentModelRef = useRef<Object3D | null>(null)
  const mixerRef = useRef<AnimationMixer | null>(null)
  const idleRef = useRef<AnimationAction | null>(null)
  const clipsRef = useRef<AnimationClip[]>([])
  const triggerRef = useRef<() => void>(() => {})
  const fitModelRef = useRef<(() => void) | null>(null)
  const renderOnceRef = useRef<(() => void) | null>(null)
  const pointerRef = useRef(0)
  const stageRef = useRef(stage)
  stageRef.current = stage
  const vitalityRef = useRef<PetVitality>(vitality)
  vitalityRef.current = vitality

  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')

  const onTapRef = useRef(onTap)
  onTapRef.current = onTap
  const idleNamesRef = useRef(idleClips)
  idleNamesRef.current = idleClips
  const actionNamesRef = useRef(actionClips)
  actionNamesRef.current = actionClips
  const texturesRef = useRef(textures)
  texturesRef.current = textures

  const texturesKey = textures ? JSON.stringify(textures) : ''

  // 1. 持久化 WebGLRenderer / Scene / Camera / 灯光，并支持页面后台 + 滚出视口自动暂停渲染
  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    let raf = 0
    let running = false
    let inViewport = true

    const scene = new Scene()
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100)
    const rawDpr = window.devicePixelRatio || 1
    const dpr = Math.min(rawDpr, 1.5)
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const cores = navigator.hardwareConcurrency || 4
    // 移动端单宠卡通场景：低核 30fps，主流 45~60fps；避免无谓耗电发热
    const targetFps = reducedMotion ? 24 : cores >= 6 ? 60 : cores >= 4 ? 45 : 30
    const frameInterval = 1000 / targetFps

    const renderer = new WebGLRenderer({
      alpha: true,
      antialias: rawDpr <= 1.5,
      powerPreference: 'default',
    })
    renderer.setPixelRatio(dpr)
    renderer.setClearColor(0x000000, 0)
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.style.touchAction = 'none'
    host.appendChild(renderer.domElement)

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

    const renderOnce = () => renderer.render(scene, camera)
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
      camera.position.set(0, 0.82, 5)
      camera.lookAt(0, 0.82, 0)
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

    const onMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointerRef.current = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5
    }
    const onDown = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointerRef.current = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5
      triggerRef.current()
      onTapRef.current?.()
    }
    const onLeave = () => {
      pointerRef.current = 0
    }
    renderer.domElement.addEventListener('pointermove', onMove, { passive: true })
    renderer.domElement.addEventListener('pointerdown', onDown, { passive: true })
    renderer.domElement.addEventListener('pointerleave', onLeave, { passive: true })

    const clock = new Clock()
    let look = 0
    let lastFrame = 0

    const tick = (time = performance.now()) => {
      if (!running) return
      raf = requestAnimationFrame(tick)
      if (time - lastFrame < frameInterval) return
      lastFrame = time
      if (!currentModelRef.current) return
      const dt = Math.min(0.1, clock.getDelta())
      mixerRef.current?.update(dt)
      look += (pointerRef.current - look) * Math.min(1, dt * 3)
      root.rotation.y = look * 0.45
      const v = vitalityRef.current
      const bobAmp = v === 'happy' ? 0.014 : v === 'low' ? 0.004 : 0.008
      const bobPeriod = v === 'happy' ? 1900 : v === 'low' ? 3600 : 2600
      root.position.y = reducedMotion ? 0 : Math.sin(time / bobPeriod) * bobAmp
      renderer.render(scene, camera)
    }

    const syncLoop = () => {
      const shouldRun = !document.hidden && inViewport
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
      renderer.domElement.removeEventListener('pointermove', onMove)
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointerleave', onLeave)
      mixerRef.current?.stopAllAction()
      mixerRef.current = null
      idleRef.current = null
      triggerRef.current = () => {}
      fitModelRef.current = null
      renderOnceRef.current = null
      if (currentModelRef.current) {
        root.remove(currentModelRef.current)
        disposeObject(currentModelRef.current)
        currentModelRef.current = null
      }
      rootRef.current = null
      renderer.dispose()
      renderer.forceContextLoss()
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement)
    }
  }, [])

  // 2. 切换模型时只替换 model，并等待外部贴图同步完成后再展示（零闪白）
  useEffect(() => {
    const host = hostRef.current
    const root = rootRef.current
    if (!host || !root) return

    let cancelled = false
    setStatus('loading')

    const ryParam =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('ry') : null

    const clearCurrentModel = () => {
      mixerRef.current?.stopAllAction()
      mixerRef.current = null
      idleRef.current = null
      clipsRef.current = []
      triggerRef.current = () => {}
      fitModelRef.current = null
      if (currentModelRef.current) {
        root.remove(currentModelRef.current)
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
      const texMap = texturesRef.current
      const loadedTextures = new Map<string, Texture>()

      if (texMap) {
        const uniqueUrls = [...new Set(Object.values(texMap))]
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

        model.traverse((o) => {
          const mesh = o as Mesh
          if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return
          const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          for (const mat of list) {
            const url = texMap[mat.name]
            const tex = url ? loadedTextures.get(url) : undefined
            if (!tex) continue
            const std = mat as MeshStandardMaterial
            std.map = tex
            std.color?.set(0xffffff)
            mat.needsUpdate = true
          }
        })
      }

      clearCurrentModel()

      const box = new Box3().setFromObject(model)
      const size = box.getSize(new Vector3())
      const center = box.getCenter(new Vector3())
      model.rotation.y = ryParam !== null ? Number(ryParam) : rotationY
      root.add(model)
      currentModelRef.current = model

      const fitModel = () => {
        const aspect = Math.max(0.2, host.clientWidth / Math.max(1, host.clientHeight))
        const maxW = FRUSTUM * aspect * 0.62
        const s = Math.min(
          TARGET_HEIGHT / Math.max(0.0001, size.y),
          maxW / Math.max(0.0001, size.x),
        )
        model.scale.setScalar(s)
        model.position.set(-center.x * s, -box.min.y * s, -center.z * s)
      }
      fitModelRef.current = fitModel
      fitModel()

      clipsRef.current = gltf.animations ?? []
      if (clipsRef.current.length) {
        const mixer = new AnimationMixer(model)
        mixerRef.current = mixer
        const names = idleNamesRef.current ?? []
        const idle =
          clipsRef.current.find((c) => names.some((n) => c.name.toLowerCase() === n.toLowerCase())) ??
          clipsRef.current.find((c) => /idle|survey|stand|breath/i.test(c.name)) ??
          clipsRef.current[0]
        const a = mixer.clipAction(idle)
        a.timeScale = IDLE_SPEED_BY_VITALITY[vitalityRef.current]
        a.play()
        idleRef.current = a
        mixer.addEventListener('finished', () => {
          const idleAction = idleRef.current
          if (idleAction) idleAction.fadeIn(0.35).play()
        })

        triggerRef.current = () => {
          const wanted = actionNamesRef.current ?? []
          const pool = clipsRef.current.filter((c) =>
            wanted.some((n) => c.name.toLowerCase() === n.toLowerCase()),
          )
          const list = pool.length
            ? pool
            : clipsRef.current.filter((c) => !/idle|survey|stand/i.test(c.name))
          if (!list.length) return
          const clip = list[Math.floor(Math.random() * list.length)]
          const action = mixer.clipAction(clip)
          action.timeScale = ACTION_SPEED
          idleRef.current?.fadeOut(0.2)
          action.reset()
          action.setLoop(LoopOnce, 1)
          action.clampWhenFinished = false
          action.fadeIn(0.2).play()
        }
      }

      renderOnceRef.current?.()
      setStatus('ready')
    }

    fetchModelBuffer(src)
      .then((buffer) => {
        if (cancelled || !rootRef.current) return
        getGltfLoader().parse(
          buffer,
          '',
          (gltf) => {
            void handleParsed(gltf)
          },
          (err) => {
            console.error('[gltf] parse failed', err)
            if (!cancelled) setStatus('failed')
          },
        )
      })
      .catch((err) => {
        console.error('[gltf] load failed', err)
        if (!cancelled) setStatus('failed')
      })

    return () => {
      cancelled = true
    }
  }, [src, rotationY, texturesKey])

  useEffect(() => {
    if (!cue || status !== 'ready') return
    triggerRef.current()
  }, [cue, status])

  useEffect(() => {
    if (rootRef.current) rootRef.current.scale.setScalar(STAGE_META[stage]?.scale ?? 1)
  }, [stage])

  useEffect(() => {
    if (idleRef.current) {
      idleRef.current.timeScale = IDLE_SPEED_BY_VITALITY[vitality]
    }
  }, [vitality])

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

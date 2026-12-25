let ctx: AudioContext | null = null
const MUTE_KEY = 'kidpet:muted'
const listeners = new Set<() => void>()

export function isSoundMuted(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

export function setSoundMuted(muted: boolean) {
  if (typeof window === 'undefined') return
  try {
    if (muted) window.localStorage.setItem(MUTE_KEY, '1')
    else window.localStorage.removeItem(MUTE_KEY)
  } catch {
    // ignore private mode storage errors
  }
  listeners.forEach((fn) => fn())
}

export function subscribeSoundMuted(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function ac(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!ctx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    ctx = new Ctor()
  }
  return ctx
}

export function unlockAudio() {
  const a = ac()
  if (a && a.state === 'suspended') safeResume(a)
}

function safeResume(a: AudioContext) {
  try {
    const p = a.resume() as Promise<void> | undefined
    if (p && typeof p.catch === 'function') p.catch(() => {})
  } catch {
    // 旧版 webkitAudioContext 可能同步抛错，忽略
  }
}

type Wave = OscillatorType

/**
 * 软萌八音盒/马林巴颗粒音色（圆润正弦波 + 轻泛音包络，告别生硬电子蜂鸣）
 */
function chime(
  freq: number,
  dur: number,
  opts: {
    type?: Wave
    gain?: number
    delay?: number
    slideTo?: number
    overtone?: boolean
  } = {},
) {
  if (isSoundMuted()) return
  const a = ac()
  if (!a || a.state === 'closed') return
  // 首次点击时 AudioContext 可能仍是 suspended：resume() 是异步的，
  // 这里不能提前 return，直接按 currentTime 调度振荡器，resume 完成后即会发声（避免第一下点击丢音）
  if (a.state === 'suspended') safeResume(a)

  const t0 = a.currentTime + (opts.delay ?? 0)
  const osc = a.createOscillator()
  const g = a.createGain()
  osc.type = opts.type ?? 'sine'
  osc.frequency.setValueAtTime(freq, t0)
  if (opts.slideTo) {
    osc.frequency.exponentialRampToValueAtTime(opts.slideTo, t0 + dur)
  }

  const peak = opts.gain ?? 0.08
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.linearRampToValueAtTime(peak, t0 + 0.01)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  osc.connect(g).connect(a.destination)
  osc.start(t0)
  osc.stop(t0 + dur + 0.02)

  // 叠加高八度柔光泛音，让声音像玩具木琴/风铃一样清脆可爱
  if (opts.overtone !== false) {
    const sub = a.createOscillator()
    const sg = a.createGain()
    sub.type = 'triangle'
    sub.frequency.setValueAtTime(freq * 2, t0)
    if (opts.slideTo) {
      sub.frequency.exponentialRampToValueAtTime(opts.slideTo * 2, t0 + dur * 0.7)
    }
    sg.gain.setValueAtTime(0.0001, t0)
    sg.gain.linearRampToValueAtTime(peak * 0.25, t0 + 0.008)
    sg.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * 0.65)
    sub.connect(sg).connect(a.destination)
    sub.start(t0)
    sub.stop(t0 + dur * 0.68)
  }
}

export const sfx = {
  // 摸摸：可爱的上扬啾啾声（啵啾～）
  tap: () => {
    chime(587.33, 0.08, { gain: 0.065, slideTo: 783.99 })
    chime(880, 0.11, { gain: 0.055, delay: 0.055, slideTo: 1046.5 })
  },
  // 拿星星：叮咚闪亮大三和弦琶音
  star: () => {
    chime(783.99, 0.11, { gain: 0.065 })
    chime(987.77, 0.12, { gain: 0.065, delay: 0.055 })
    chime(1174.66, 0.14, { gain: 0.07, delay: 0.11 })
    chime(1567.98, 0.24, { gain: 0.06, delay: 0.165 })
  },
  // 喂食：软萌的“啊呜～开心”水滴音
  eat: () => {
    chime(523.25, 0.09, { gain: 0.065, slideTo: 659.25 })
    chime(659.25, 0.09, { gain: 0.065, delay: 0.09, slideTo: 783.99 })
    chime(1046.5, 0.16, { gain: 0.055, delay: 0.18 })
  },
  // 洗澡：咕噜咕噜泡泡上浮声
  clean: () => {
    chime(493.88, 0.08, { gain: 0.05, slideTo: 659.25 })
    chime(659.25, 0.08, { gain: 0.055, delay: 0.07, slideTo: 880 })
    chime(880, 0.1, { gain: 0.055, delay: 0.14, slideTo: 1174.66 })
    chime(1318.5, 0.18, { gain: 0.05, delay: 0.21 })
  },
  // 玩耍：欢快蹦跳三连音
  play: () => {
    chime(659.25, 0.1, { gain: 0.065 })
    chime(783.99, 0.1, { gain: 0.065, delay: 0.085 })
    chime(1046.5, 0.18, { gain: 0.065, delay: 0.17, slideTo: 1174.66 })
  },
  // 购买成功：清脆风铃双音
  buy: () => {
    chime(698.46, 0.11, { gain: 0.06 })
    chime(1046.5, 0.2, { gain: 0.065, delay: 0.075 })
  },
  // 升级进化：小号角欢呼琶音
  levelup: () => {
    chime(523.25, 0.12, { gain: 0.065 })
    chime(659.25, 0.12, { gain: 0.065, delay: 0.08 })
    chime(783.99, 0.12, { gain: 0.07, delay: 0.16 })
    chime(1046.5, 0.28, { gain: 0.075, delay: 0.24 })
  },
  // 转圈圈：呼～的上滑风声 + 收尾小叮
  spin: () => {
    chime(392, 0.42, { gain: 0.05, slideTo: 1174.66, overtone: false })
    chime(1318.5, 0.16, { gain: 0.05, delay: 0.4 })
  },
  // 击掌：清脆“啪”+ 欢呼上扬
  highfive: () => {
    chime(1567.98, 0.05, { gain: 0.07, type: 'triangle', overtone: false })
    chime(783.99, 0.1, { gain: 0.06, delay: 0.06 })
    chime(1174.66, 0.16, { gain: 0.06, delay: 0.14, slideTo: 1396.91 })
  },
  // 不可操作提示：轻柔木鱼“噗噗”两声，不刺耳
  nope: () => {
    chime(330, 0.09, { gain: 0.05, overtone: false })
    chime(262, 0.13, { gain: 0.045, delay: 0.075, overtone: false })
  },
}

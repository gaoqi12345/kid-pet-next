let ctx: AudioContext | null = null

function ac(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!ctx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    ctx = new Ctor()
  }
  return ctx
}

export function unlockAudio() {
  const a = ac()
  if (a && a.state === 'suspended') void a.resume()
}

type Wave = OscillatorType

function blip(freq: number, dur: number, opts: { type?: Wave; gain?: number; delay?: number; slideTo?: number } = {}) {
  const a = ac()
  if (!a || a.state !== 'running') return
  const t0 = a.currentTime + (opts.delay ?? 0)
  const osc = a.createOscillator()
  const g = a.createGain()
  osc.type = opts.type ?? 'sine'
  osc.frequency.setValueAtTime(freq, t0)
  if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(opts.slideTo, t0 + dur)
  const peak = opts.gain ?? 0.09
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(peak, t0 + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  osc.connect(g).connect(a.destination)
  osc.start(t0)
  osc.stop(t0 + dur + 0.02)
}

export const sfx = {
  tap: () => blip(620, 0.09, { type: 'triangle', gain: 0.05 }),
  star: () => {
    blip(880, 0.12, { type: 'triangle', gain: 0.07 })
    blip(1320, 0.18, { type: 'triangle', gain: 0.05, delay: 0.07 })
  },
  eat: () => {
    blip(240, 0.09, { type: 'square', gain: 0.04 })
    blip(180, 0.12, { type: 'square', gain: 0.04, delay: 0.09 })
  },
  clean: () => blip(900, 0.3, { type: 'sine', gain: 0.05, slideTo: 260 }),
  play: () => {
    blip(520, 0.1, { type: 'triangle', gain: 0.06 })
    blip(780, 0.1, { type: 'triangle', gain: 0.06, delay: 0.1 })
    blip(1040, 0.14, { type: 'triangle', gain: 0.05, delay: 0.2 })
  },
  buy: () => {
    blip(700, 0.1, { type: 'sine', gain: 0.06 })
    blip(1050, 0.16, { type: 'sine', gain: 0.05, delay: 0.08 })
  },
  nope: () => blip(200, 0.16, { type: 'sawtooth', gain: 0.035, slideTo: 140 }),
}

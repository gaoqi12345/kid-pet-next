import { VOICE_AUDIO_BY_TEXT } from '@/data/lines'
import { isSoundMuted, setSoundMuted } from '@/lib/sfx'

let cachedVoice: SpeechSynthesisVoice | null = null
let ready = false
let activeAudio: HTMLAudioElement | null = null
const audioPool = new Map<string, HTMLAudioElement>()

/**
 * 说话状态（供 3D 宠物驱动嘴巴口型）：
 * - speaking：音频/合成语音真正在出声
 * - speakingUntil：按文本长度估算的兜底截止时间（部分 WebView 不触发 onend / ended）
 */
let speaking = false
let speakingUntil = 0
const MAX_SPEAK_MS = 6000

function nowMs() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

function markSpeaking(text: string) {
  speaking = true
  speakingUntil = nowMs() + Math.min(MAX_SPEAK_MS, 600 + text.length * 240)
}

function markSilent() {
  speaking = false
  speakingUntil = 0
}

/** 当前是否正在播报宠物语音（GltfPet 每帧轮询，用于口型开合） */
export function isSpeaking(): boolean {
  if (!speaking) return false
  if (nowMs() > speakingUntil) {
    speaking = false
    return false
  }
  return true
}

function pickVoice() {
  if (typeof window === 'undefined' || !window.speechSynthesis) return
  const list = window.speechSynthesis.getVoices()
  if (!list.length) return
  cachedVoice =
    list.find(
      (v) =>
        /zh[-_]CN/i.test(v.lang) &&
        /xiaoshuang|xiaoxiao|xiaoyi|yaoyao|tingting|meijia|female/i.test(v.name),
    ) ??
    list.find((v) => /zh[-_]CN/i.test(v.lang)) ??
    list.find((v) => /^zh/i.test(v.lang)) ??
    null
  ready = true
}

export function initSpeech() {
  if (typeof window === 'undefined') return
  if (window.speechSynthesis) {
    pickVoice()
    window.speechSynthesis.onvoiceschanged = pickVoice
  }
}

export function stopSpeech() {
  if (activeAudio) {
    activeAudio.pause()
    try {
      activeAudio.currentTime = 0
    } catch {
      // 部分 WebView 未加载元数据时设置 currentTime 会抛错，忽略即可
    }
    activeAudio = null
  }
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    window.speechSynthesis.cancel()
  }
  markSilent()
}

export function toggleLocalMute(): boolean {
  const next = !isSoundMuted()
  setSoundMuted(next)
  if (next) stopSpeech()
  return next
}

function fallbackWebSpeech(text: string) {
  if (typeof window === 'undefined' || !window.speechSynthesis) {
    markSilent()
    return
  }
  const synth = window.speechSynthesis
  if (!ready) pickVoice()
  synth.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'zh-CN'
  u.rate = 1.02
  u.pitch = 1.32
  u.volume = 0.95
  if (cachedVoice) u.voice = cachedVoice
  u.onstart = () => markSpeaking(text)
  u.onend = () => markSilent()
  u.onerror = () => markSilent()
  markSpeaking(text)
  synth.speak(u)
}

function getPooledAudio(clipUrl: string): HTMLAudioElement {
  let audio = audioPool.get(clipUrl)
  if (!audio) {
    const el = new Audio(clipUrl)
    el.preload = 'auto'
    // 只给池子里的元素绑一次事件；只有当前活跃的那条音频才会改变说话状态
    el.addEventListener('playing', () => {
      if (activeAudio !== el) return
      const remain =
        Number.isFinite(el.duration) && el.duration > 0
          ? (el.duration - el.currentTime) * 1000 + 200
          : 4000
      speaking = true
      speakingUntil = nowMs() + Math.min(MAX_SPEAK_MS, Math.max(300, remain))
    })
    const onStop = () => {
      if (activeAudio === el) markSilent()
    }
    el.addEventListener('ended', onStop)
    el.addEventListener('pause', onStop)
    el.addEventListener('error', onStop)
    audioPool.set(clipUrl, el)
    audio = el
  }
  return audio
}

/**
 * 宠物萌娃语音播报：
 * 1. 优先播放预置的萌童神经网络配音（/voices/*.mp3，跨苹果/安卓/微信 100% 一致软萌童声）
 * 2. 自定义文本或音频未命中时自动降级到浏览器 Web Speech
 * 3. 同时受教师后台全班语音开关（enabled）与当前设备本机静音开关控制
 * 4. 播报期间 isSpeaking() 为 true，3D 宠物据此开合嘴巴
 */
export function speak(text: string, enabled = true) {
  if (!enabled || typeof window === 'undefined' || isSoundMuted()) return

  stopSpeech()

  const clipUrl = VOICE_AUDIO_BY_TEXT[text]
  if (clipUrl && typeof Audio !== 'undefined') {
    const audio = getPooledAudio(clipUrl)
    try {
      audio.currentTime = 0
    } catch {
      // ignore
    }
    audio.volume = 0.95
    activeAudio = audio
    markSpeaking(text)
    const playPromise = audio.play()
    if (playPromise !== undefined) {
      playPromise.catch(() => {
        if (activeAudio === audio) activeAudio = null
        fallbackWebSpeech(text)
      })
    }
    return
  }

  fallbackWebSpeech(text)
}

export const speechAvailable = () =>
  typeof window !== 'undefined' &&
  (typeof Audio !== 'undefined' ||
    (!!window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined'))

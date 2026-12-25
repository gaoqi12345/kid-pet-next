import { VOICE_AUDIO_BY_TEXT } from '@/data/lines'
import { isSoundMuted, setSoundMuted } from '@/lib/sfx'

let cachedVoice: SpeechSynthesisVoice | null = null
let ready = false
let activeAudio: HTMLAudioElement | null = null
const audioPool = new Map<string, HTMLAudioElement>()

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
    activeAudio.currentTime = 0
    activeAudio = null
  }
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    window.speechSynthesis.cancel()
  }
}

export function toggleLocalMute(): boolean {
  const next = !isSoundMuted()
  setSoundMuted(next)
  if (next) stopSpeech()
  return next
}

function fallbackWebSpeech(text: string) {
  if (typeof window === 'undefined' || !window.speechSynthesis) return
  const synth = window.speechSynthesis
  if (!ready) pickVoice()
  synth.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'zh-CN'
  u.rate = 1.02
  u.pitch = 1.32
  u.volume = 0.95
  if (cachedVoice) u.voice = cachedVoice
  synth.speak(u)
}

/**
 * 宠物萌娃语音播报：
 * 1. 优先播放预置的萌童神经网络配音（/voices/*.mp3，跨苹果/安卓/微信 100% 一致软萌童声）
 * 2. 自定义文本或音频未命中时自动降级到浏览器 Web Speech
 * 3. 同时受教师后台全班语音开关（enabled）与当前设备本机静音开关控制
 */
export function speak(text: string, enabled = true) {
  if (!enabled || typeof window === 'undefined' || isSoundMuted()) return

  stopSpeech()

  const clipUrl = VOICE_AUDIO_BY_TEXT[text]
  if (clipUrl && typeof Audio !== 'undefined') {
    let audio = audioPool.get(clipUrl)
    if (!audio) {
      audio = new Audio(clipUrl)
      audio.preload = 'auto'
      audioPool.set(clipUrl, audio)
    }
    audio.currentTime = 0
    audio.volume = 0.95
    activeAudio = audio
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

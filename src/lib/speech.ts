let cached: SpeechSynthesisVoice | null = null
let ready = false

function pickVoice() {
  if (typeof window === 'undefined' || !window.speechSynthesis) return
  const list = window.speechSynthesis.getVoices()
  if (!list.length) return
  cached =
    list.find((v) => /zh[-_]CN/i.test(v.lang) && /xiaoxiao|xiaoyi|yaoyao|huihui|tingting|female/i.test(v.name)) ??
    list.find((v) => /zh[-_]CN/i.test(v.lang)) ??
    list.find((v) => /^zh/i.test(v.lang)) ??
    null
  ready = true
}

export function initSpeech() {
  if (typeof window === 'undefined' || !window.speechSynthesis) return
  pickVoice()
  window.speechSynthesis.onvoiceschanged = pickVoice
}

/** 宠物说话；enabled=false 时静默（教师后台的语音开关） */
export function speak(text: string, enabled = true) {
  if (!enabled || typeof window === 'undefined') return
  const synth = window.speechSynthesis
  if (!synth) return
  if (!ready) pickVoice()
  synth.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'zh-CN'
  u.rate = 0.95
  u.pitch = 1.45
  u.volume = 0.95
  if (cached) u.voice = cached
  synth.speak(u)
}

export const speechAvailable = () =>
  typeof window !== 'undefined' && !!window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined'

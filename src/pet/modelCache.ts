'use client'

/**
 * 3D 模型有界 LRU 缓存（上限 6 个模型，约 1~3 MB 内存）。
 * 既能让切宠/切形态预览秒开，又避免无界缓存导致低内存手机或微信 WebView OOM。
 */
const MAX_CACHED_MODELS = 6
const bufferCache = new Map<string, ArrayBuffer>()
const inflight = new Map<string, Promise<ArrayBuffer>>()
const prefetchedImages = new Set<string>()

function touchLru(url: string, buf: ArrayBuffer) {
  bufferCache.delete(url)
  bufferCache.set(url, buf)
  while (bufferCache.size > MAX_CACHED_MODELS) {
    const oldest = bufferCache.keys().next().value
    if (oldest) bufferCache.delete(oldest)
    else break
  }
}

export async function fetchModelBuffer(url: string): Promise<ArrayBuffer> {
  const hit = bufferCache.get(url)
  if (hit) {
    touchLru(url, hit)
    return hit.slice(0)
  }

  let pending = inflight.get(url)
  if (!pending) {
    pending = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.arrayBuffer()
      })
      .then((buf) => {
        touchLru(url, buf)
        return buf
      })
      .finally(() => {
        inflight.delete(url)
      })
    inflight.set(url, pending)
  }

  const buf = await pending
  return buf.slice(0)
}

/** 选宠卡片悬停/触摸时提前预热模型和贴图，点开几乎零等待 */
export function prefetchModel(url: string, textures?: Record<string, string>) {
  if (typeof window === 'undefined') return
  if (!bufferCache.has(url) && !inflight.has(url)) {
    void fetchModelBuffer(url).catch(() => {})
  }
  if (textures) {
    for (const texUrl of new Set(Object.values(textures))) {
      if (prefetchedImages.has(texUrl)) continue
      prefetchedImages.add(texUrl)
      if (prefetchedImages.size > 32) prefetchedImages.clear()
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.decoding = 'async'
      img.src = texUrl
    }
  }
}

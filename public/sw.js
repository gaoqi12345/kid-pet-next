const MODEL_CACHE = 'kidpet-models-v1'
const MAX_MODEL_ENTRIES = 60

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('kidpet-models-') && k !== MODEL_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

async function trimCache(cache) {
  const keys = await cache.keys()
  if (keys.length <= MAX_MODEL_ENTRIES) return
  const excess = keys.length - MAX_MODEL_ENTRIES
  await Promise.all(keys.slice(0, excess).map((req) => cache.delete(req)))
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  // 只对同源的 3D 模型与贴图做 Cache-First 缓存，不碰 API 与 HTML 页面
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/models/')) return

  event.respondWith(
    caches.open(MODEL_CACHE).then(async (cache) => {
      const hit = await cache.match(req)
      if (hit) return hit
      const res = await fetch(req)
      if (res.ok && res.status === 200) {
        await cache.put(req, res.clone())
        void trimCache(cache)
      }
      return res
    }),
  )
})

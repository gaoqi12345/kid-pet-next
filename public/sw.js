const ASSET_CACHE = 'kidpet-assets-v2'
const MAX_ASSET_ENTRIES = 100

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
            .filter(
              (k) =>
                (k.startsWith('kidpet-models-') || k.startsWith('kidpet-assets-')) &&
                k !== ASSET_CACHE,
            )
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

async function trimCache(cache) {
  const keys = await cache.keys()
  if (keys.length <= MAX_ASSET_ENTRIES) return
  const excess = keys.length - MAX_ASSET_ENTRIES
  await Promise.all(keys.slice(0, excess).map((req) => cache.delete(req)))
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  // 只对同源的 3D 模型、贴图与萌童语音包做 Cache-First 缓存，不碰 API 与 HTML 页面
  const cacheable =
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/models/') || url.pathname.startsWith('/voices/'))
  if (!cacheable) return

  event.respondWith(
    caches.open(ASSET_CACHE).then(async (cache) => {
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

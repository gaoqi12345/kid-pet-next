const ASSET_CACHE = 'kidpet-assets-v3'
// 全站 3D 模型(.glb) + 贴图(.webp) 约 127 个文件，留足余量避免浏览图鉴时反复淘汰主页宠物
const MAX_ASSET_ENTRIES = 220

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

// 串行化 LRU 顺序刷新与超限裁剪，避免并发贴图请求同时操作同一 Cache 产生竞态
let cacheMaintChain = Promise.resolve()

function scheduleCacheMaintenance(task) {
  cacheMaintChain = cacheMaintChain.then(task, task).catch(() => {})
  return cacheMaintChain
}

async function trimCache(cache) {
  const keys = await cache.keys()
  if (keys.length <= MAX_ASSET_ENTRIES) return
  const excess = keys.length - MAX_ASSET_ENTRIES
  await Promise.all(keys.slice(0, excess).map((req) => cache.delete(req)))
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  // 放行所有 Range 分段请求（iOS Safari / WebKit <audio> 强制期望 206 Partial Content，走浏览器原生 HTTP 缓存）
  if (req.headers.has('range')) return

  const url = new URL(req.url)
  // 只对同源的 3D 模型、贴图与非分段语音请求做 Cache-First + LRU 缓存，不碰 API 与 HTML 页面
  const cacheable =
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/models/') || url.pathname.startsWith('/voices/'))
  if (!cacheable) return

  event.respondWith(
    caches.open(ASSET_CACHE).then(async (cache) => {
      const hit = await cache.match(req)
      if (hit) {
        const refreshed = hit.clone()
        event.waitUntil(
          scheduleCacheMaintenance(async () => {
            await cache.delete(req)
            await cache.put(req, refreshed)
          }),
        )
        return hit
      }

      const res = await fetch(req)
      if (res.ok && res.status === 200) {
        const copy = res.clone()
        event.waitUntil(
          scheduleCacheMaintenance(async () => {
            await cache.put(req, copy)
            await trimCache(cache)
          }),
        )
      }
      return res
    }),
  )
})

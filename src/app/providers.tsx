'use client'

import { useEffect, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { initSpeech } from '@/lib/speech'
import { unlockAudio } from '@/lib/sfx'

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // 页面导航时服务端已重新查询并经 useActiveChild 写回缓存；写操作响应也会原地更新缓存。
            // 60s 内不再因挂载重复请求（首页另有 90s 轮询与回到前台刷新兜底）。
            staleTime: 60_000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  )

  useEffect(() => {
    const unlock = () => {
      unlockAudio()
      initSpeech()
    }
    window.addEventListener('pointerdown', unlock, { once: true })

    // Service Worker 等首屏资源加载完再注册，避免与首屏模型/Three.js chunk 抢带宽
    const registerSw = () => {
      void navigator.serviceWorker.register('/sw.js').catch(() => {})
    }
    const canRegisterSw =
      process.env.NODE_ENV === 'production' &&
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator
    if (canRegisterSw) {
      if (document.readyState === 'complete') registerSw()
      else window.addEventListener('load', registerSw, { once: true })
    }
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('load', registerSw)
    }
  }, [])

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

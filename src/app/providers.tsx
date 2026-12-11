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
            staleTime: 5_000,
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
    if (
      process.env.NODE_ENV === 'production' &&
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator
    ) {
      void navigator.serviceWorker.register('/sw.js').catch(() => {})
    }
    return () => window.removeEventListener('pointerdown', unlock)
  }, [])

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

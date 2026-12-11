import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import './globals.css'
import './evolution.css'
import { Providers } from './providers'

export const metadata: Metadata = {
  title: '小星星宠物',
  description: '幼儿园小朋友的好习惯养成小应用',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/favicon.svg' },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: '#fff3e2',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <Providers>
          <div className="shell">
            <main className="screen">{children}</main>
          </div>
        </Providers>
      </body>
    </html>
  )
}

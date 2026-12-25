import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import './globals.css'
import './evolution.css'
import { Providers } from './providers'

const THEME_COLOR = '#FFF6EA'

export const metadata: Metadata = {
  title: '小星星宠物',
  description: '幼儿园小朋友的好习惯养成小应用',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    // iOS Safari 不支持 SVG 主屏图标，必须提供 180×180 PNG
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: {
    capable: true,
    title: '小星星宠物',
    statusBarStyle: 'default',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // 让 env(safe-area-inset-*) 在刘海屏/底部横条上生效；不再禁止缩放，方便祖辈家长放大阅读
  viewportFit: 'cover',
  themeColor: THEME_COLOR,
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

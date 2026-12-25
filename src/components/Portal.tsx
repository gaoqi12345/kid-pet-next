'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export function Portal({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!mounted) return null
  return createPortal(children, document.body)
}

// 多个弹窗叠加时按引用计数锁定底层（.shell 设为 inert + 禁止 .screen 滚动），全部关闭后再恢复
let lockCount = 0
let savedOverflow = ''

function lockBackground() {
  lockCount += 1
  if (lockCount > 1) return
  const shell = document.querySelector<HTMLElement>('.shell')
  const screen = document.querySelector<HTMLElement>('.screen')
  shell?.setAttribute('inert', '')
  shell?.setAttribute('aria-hidden', 'true')
  if (screen) {
    savedOverflow = screen.style.overflowY
    screen.style.overflowY = 'hidden'
  }
}

function unlockBackground() {
  lockCount = Math.max(0, lockCount - 1)
  if (lockCount > 0) return
  const shell = document.querySelector<HTMLElement>('.shell')
  const screen = document.querySelector<HTMLElement>('.screen')
  shell?.removeAttribute('inert')
  shell?.removeAttribute('aria-hidden')
  if (screen) screen.style.overflowY = savedOverflow
}

/**
 * 通用弹窗：Portal + 遮罩 + role="dialog" + Esc 关闭 + 背景滚动锁定/inert + 焦点进入与归还。
 * variant="sheet" 为底部抽屉，"center" 为居中卡片（无 backdrop-filter，保证 WebGL 流畅）。
 */
export function Modal({
  onClose,
  label,
  variant = 'center',
  dismissible = true,
  children,
}: {
  onClose: () => void
  label: string
  variant?: 'sheet' | 'center'
  /** false 时点遮罩和按 Esc 都不会关闭（如升级庆祝，防误关） */
  dismissible?: boolean
  children: React.ReactNode
}) {
  const scrimRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const dismissibleRef = useRef(dismissible)
  dismissibleRef.current = dismissible

  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null
    lockBackground()
    // 聚焦弹窗容器本身而不是第一个输入框，避免手机一打开就弹出软键盘
    const box = scrimRef.current?.querySelector<HTMLElement>('[data-modal-box]')
    box?.focus({ preventScroll: true })

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dismissibleRef.current) {
        e.stopPropagation()
        onCloseRef.current()
        return
      }
      if (e.key !== 'Tab' || !scrimRef.current) return
      const focusables = Array.from(
        scrimRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      )
      if (!focusables.length) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (e.shiftKey && (document.activeElement === first || document.activeElement === box)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      unlockBackground()
      if (prevFocus && document.contains(prevFocus)) prevFocus.focus({ preventScroll: true })
    }
  }, [])

  return (
    <Portal>
      <div
        ref={scrimRef}
        className={`scrim ${variant === 'center' ? 'celebrate' : ''}`}
        onClick={() => {
          if (dismissibleRef.current) onCloseRef.current()
        }}
      >
        <div
          data-modal-box
          role="dialog"
          aria-modal="true"
          aria-label={label}
          tabIndex={-1}
          className="modal-box"
          onClick={(e) => {
            e.stopPropagation()
            // 点到卡片两侧的空白（仍属于遮罩视觉区域）也视为点遮罩
            if (e.target === e.currentTarget && dismissibleRef.current) onCloseRef.current()
          }}
        >
          {children}
        </div>
      </div>
    </Portal>
  )
}

'use client'

import { useState } from 'react'

export function PasswordForm({
  onSuccess,
  submitLabel = '确认修改密码',
}: {
  onSuccess?: (msg: string) => void
  submitLabel?: string
}) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!currentPassword) {
      setMsg({ kind: 'err', text: '请输入当前密码' })
      return
    }
    if (newPassword.length < 4) {
      setMsg({ kind: 'err', text: '新密码至少需要 4 位' })
      return
    }
    if (newPassword !== confirmPassword) {
      setMsg({ kind: 'err', text: '两次输入的新密码不一致' })
      return
    }
    if (newPassword === currentPassword) {
      setMsg({ kind: 'err', text: '新密码不能和当前密码相同' })
      return
    }

    setBusy(true)
    setMsg(null)
    try {
      const res = await fetch('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.ok) {
        if (res.status === 429 || data?.error === 'rate-limited') {
          setMsg({ kind: 'err', text: '尝试次数太多，请稍后再试' })
        } else if (data?.error === 'wrong-password') {
          setMsg({ kind: 'err', text: '当前密码不正确，请重新输入' })
        } else if (data?.error === 'same-password') {
          setMsg({ kind: 'err', text: '新密码不能和当前密码相同' })
        } else {
          setMsg({ kind: 'err', text: '修改失败，请检查后重试' })
        }
        return
      }
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      const okText = '密码修改成功！本机保持登录，其他旧设备已自动下线'
      setMsg({ kind: 'ok', text: okText })
      onSuccess?.(okText)
    } catch {
      setMsg({ kind: 'err', text: '网络错误，请重试' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="row">
        <span className="row-label">当前密码</span>
        <input
          className="inline-input"
          style={{ width: 176, textAlign: 'left' }}
          type="password"
          autoComplete="current-password"
          placeholder="输入原密码"
          maxLength={64}
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
        />
      </div>
      <div className="row">
        <span className="row-label">新密码</span>
        <input
          className="inline-input"
          style={{ width: 176, textAlign: 'left' }}
          type="password"
          autoComplete="new-password"
          placeholder="至少 4 位字母或数字"
          maxLength={64}
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
        />
      </div>
      <div className="row" style={{ borderBottom: 0 }}>
        <span className="row-label">确认新密码</span>
        <input
          className="inline-input"
          style={{ width: 176, textAlign: 'left' }}
          type="password"
          autoComplete="new-password"
          placeholder="再次输入新密码"
          maxLength={64}
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
        />
      </div>

      {msg && (
        <div
          role={msg.kind === 'err' ? 'alert' : 'status'}
          className={`toast ${msg.kind === 'err' ? 'warn' : ''}`}
          style={{ marginTop: 8, fontSize: 12.5 }}
        >
          {msg.text}
        </div>
      )}

      <button
        type="submit"
        className="primary-btn"
        style={{ width: '100%', marginTop: 10 }}
        disabled={busy || !currentPassword || newPassword.length < 4 || !confirmPassword}
      >
        {busy ? '修改中…' : submitLabel}
      </button>
    </form>
  )
}

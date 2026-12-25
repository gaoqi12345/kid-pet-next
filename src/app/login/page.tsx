'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

const SHOW_DEMO =
  process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_DEMO_MODE === 'true'

const DEMO_ACCOUNTS = [
  { label: '🐱 朵朵(小宝宝)', account: 'duoduo', password: '123456' },
  { label: '🐈‍⬛ 安安(小朋友)', account: 'anan', password: '123456' },
  { label: '🐣 豆豆(满级+备份)', account: 'doudou', password: '123456' },
  { label: '🐰 果果(多星星)', account: 'guoguo', password: '123456' },
  { label: '🦊 小米(饿了脏了)', account: 'xiaomi', password: '123456' },
  { label: '🐼 甜甜(双备份宠)', account: 'tiantian', password: '123456' },
  { label: '🥚 乐乐(待领养)', account: 'newkid', password: '123456' },
  { label: '🦁 星星(月亮班)', account: 'xingxing', password: '123456' },
  { label: '🐻 糯糯(月亮班满级)', account: 'nuonuo', password: '123456' },
  { label: '🐸 可可(月亮班阿布)', account: 'keke', password: '123456' },
  { label: '🥚 月月(月亮班待领养)', account: 'yueyue', password: '123456' },
  { label: '🧑‍🏫 张老师(阳光班)', account: 'teacher@example.com', password: 'teacher123' },
  { label: '🧑‍🏫 王老师(月亮班)', account: 'moon@example.com', password: 'teacher123' },
]

export default function LoginPage() {
  const router = useRouter()
  const [account, setAccount] = useState(SHOW_DEMO ? 'duoduo' : '')
  const [password, setPassword] = useState(SHOW_DEMO ? '123456' : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!account.trim() || !password) {
      setError('请输入账号和密码')
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account: account.trim(), password }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        if (res.status === 429 || data?.error === 'rate-limited') {
          setError('尝试次数太多，请过几分钟再试')
        } else if (data?.error === 'bad-credentials') {
          setError('账号或密码不对')
        } else {
          setError('登录失败，请检查填写后重试')
        }
        return
      }
      router.replace(data?.session?.role === 'teacher' ? '/teacher' : '/')
      router.refresh()
    } catch {
      setError('网络错误，请重试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <header className="topbar">
        <div className="page-title">✨ 小星星宠物</div>
        <span className="muted small">好习惯养成</span>
      </header>

      <div style={{ textAlign: 'center', margin: '20px 0 6px' }}>
        <div style={{ fontSize: 56, lineHeight: 1.1 }}>🐣</div>
        <div className="bubble" style={{ display: 'inline-block', marginTop: 10 }}>
          输入账号密码登录，自动进入你的班级
        </div>
      </div>

      <div className="panel" style={{ marginTop: 12 }}>
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="row" style={{ gap: 12 }}>
            <span style={{ fontWeight: 800, width: 48 }}>账号</span>
            <input
              className="inline-input"
              style={{ flex: 1, width: 'auto', textAlign: 'left' }}
              value={account}
              placeholder="老师分配的成员账号 / 老师邮箱"
              autoComplete="username"
              onChange={(e) => setAccount(e.target.value)}
            />
          </label>
          <label className="row" style={{ gap: 12, borderBottom: 0 }}>
            <span style={{ fontWeight: 800, width: 48 }}>密码</span>
            <input
              className="inline-input"
              style={{ flex: 1, width: 'auto', textAlign: 'left' }}
              type="password"
              placeholder="请输入登录密码"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          {error && (
            <div role="alert" className="toast warn">
              {error}
            </div>
          )}

          <button className="primary-btn" disabled={busy} type="submit">
            {busy ? '登录中…' : '登录'}
          </button>
        </form>

        {SHOW_DEMO && (
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px dashed var(--line-strong)' }}>
            <div className="muted small" style={{ marginBottom: 8, fontWeight: 700 }}>
              测试账号快捷切换（点一下填入）：
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {DEMO_ACCOUNTS.map((d) => (
                <button
                  key={d.account}
                  type="button"
                  className={`ghost-btn tiny ${account === d.account ? 'on' : ''}`}
                  onClick={() => {
                    setAccount(d.account)
                    setPassword(d.password)
                    setError('')
                  }}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

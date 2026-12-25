'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { SHOP } from '@/data/items'
import { pickLine } from '@/data/lines'
import type { ShopItem } from '@/types'
import type { ActionResult, BootstrapData, ChildState } from '@/types/api'
import { fetchJson } from '@/lib/client'
import { useActiveChild } from '@/lib/useActiveChild'
import { sfx } from '@/lib/sfx'
import { speak } from '@/lib/speech'

const GROUPS: { kind: ShopItem['kind']; title: string }[] = [
  { kind: 'food', title: '食物' },
  { kind: 'toy', title: '玩具' },
  { kind: 'decor', title: '房间装饰' },
]

export function ShopClient({
  initialBootstrap,
  initialChild,
}: {
  initialBootstrap?: BootstrapData
  initialChild?: ChildState | null
}) {
  const qc = useQueryClient()
  const { activeId } = useActiveChild(initialBootstrap)
  const [toast, setToast] = useState<string | null>(null)

  const childQ = useQuery<{ ok: boolean; child: ChildState }>({
    queryKey: ['child', activeId],
    queryFn: () => fetchJson(`/api/children/${activeId}`),
    enabled: !!activeId,
    initialData:
      initialChild && activeId === initialChild.id ? { ok: true, child: initialChild } : undefined,
  })

  const buy = useMutation({
    mutationFn: (itemId: string) =>
      fetchJson<ActionResult>(`/api/children/${activeId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'buy', itemId }),
      }),
    onSuccess: (res) => {
      if (res.child) qc.setQueryData(['child', activeId], { ok: true, child: res.child })
      qc.invalidateQueries({ queryKey: ['bootstrap'] })
      if (res.ok) {
        sfx.buy()
        const line = pickLine('buy')
        setToast(line)
        speak(line, res.child?.voice ?? child?.voice !== false)
      } else {
        sfx.nope()
        if (res.reason === 'poor') setToast('星星不够')
        else if (res.reason === 'owned') setToast('已经拥有啦')
        else if (res.reason === 'locked') setToast('还没解锁')
        else setToast('买不了')
      }
    },
    onError: () => {
      sfx.nope()
      setToast('网络错误')
    },
  })

  const toggle = useMutation({
    mutationFn: (itemId: string) =>
      fetchJson<ActionResult>(`/api/children/${activeId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'toggleDecor', itemId }),
      }),
    onMutate: async (itemId) => {
      if (!activeId) return {}
      const key = ['child', activeId] as const
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<{ ok: boolean; child: ChildState }>(key)
      if (prev?.child) {
        const cur = prev.child.placed ?? []
        const nextPlaced = cur.includes(itemId)
          ? cur.filter((id) => id !== itemId)
          : [...cur, itemId]
        qc.setQueryData(key, {
          ok: true,
          child: { ...prev.child, placed: nextPlaced },
        })
      }
      sfx.tap()
      return { prev, key }
    },
    onSuccess: (res, _itemId, ctx) => {
      if (res.child) qc.setQueryData(['child', activeId], { ok: true, child: res.child })
      else if (!res.ok && ctx?.prev && ctx?.key) qc.setQueryData(ctx.key, ctx.prev)
      setToast(res.ok ? '房间更新啦' : '摆放失败，请重试')
    },
    onError: (_err, _itemId, ctx) => {
      if (ctx?.prev && ctx?.key) qc.setQueryData(ctx.key, ctx.prev)
      sfx.nope()
      setToast('摆放失败，请重试')
    },
  })

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2400)
    return () => window.clearTimeout(timer)
  }, [toast])

  const child = childQ.data?.child ?? null
  const owned = useMemo(() => new Set(child?.owned ?? []), [child])
  const placed = useMemo(() => new Set(child?.placed ?? []), [child])
  const childStage = child?.unlockedStage ?? child?.stage ?? 0

  return (
    <div className="page shop">
      <header className="topbar">
        <Link href="/" className="ghost-btn small" style={{ textDecoration: 'none' }}>
          返回
        </Link>
        <div className="page-title">商店</div>
        <div className="star-chip">
          <span className="ico">⭐</span>
          <span key={child?.stars ?? 'x'} className="num pop">{child?.stars ?? '—'}</span>
        </div>
      </header>

      {toast && <div key={toast} className="bubble">{toast}</div>}

      {!child && <div className="pet-placeholder loading"><span className="hint">正在加载商店…</span></div>}

      {child &&
        GROUPS.map((group) => (
          <div className="panel" key={group.kind}>
            <h2>{group.title}</h2>
            <div className="food-grid">
              {SHOP.filter((item) => item.kind === group.kind).map((item) => {
                const isOwned = item.kind === 'decor' && owned.has(item.id)
                const qty = child.inventory[item.id] ?? 0
                const locked = item.minStage != null && childStage < item.minStage
                const poor = child.stars < item.price
                const disabled = locked || poor || isOwned || buy.isPending
                if (item.kind === 'decor') {
                  const isPlaced = placed.has(item.id)
                  return (
                    <div
                      key={item.id}
                      className="food-card"
                      style={locked || poor ? { opacity: 0.55 } : undefined}
                    >
                      <span className="ico">{item.icon}</span>
                      <span className="lbl">{item.name}</span>
                      <span className="count">{isOwned ? '已拥有' : `⭐ ${item.price}`}</span>
                      <span className="h-meta" style={{ fontSize: 10 }}>
                        {locked
                          ? `${['小宝宝', '小朋友', '大朋友'][item.minStage!]}解锁`
                          : item.desc}
                      </span>
                      {isOwned ? (
                        <button
                          className="ghost-btn tiny"
                          style={{ marginTop: 6 }}
                          disabled={toggle.isPending}
                          onClick={() => toggle.mutate(item.id)}
                        >
                          {isPlaced ? '收起' : '摆放'}
                        </button>
                      ) : (
                        <button
                          className="ghost-btn tiny"
                          style={{ marginTop: 6 }}
                          disabled={locked || poor || buy.isPending}
                          onClick={() => buy.mutate(item.id)}
                        >
                          购买
                        </button>
                      )}
                    </div>
                  )
                }
                return (
                  <button
                    key={item.id}
                    className="food-card"
                    disabled={disabled}
                    onClick={() => !disabled && buy.mutate(item.id)}
                    style={disabled ? { opacity: 0.55 } : undefined}
                  >
                    <span className="ico">{item.icon}</span>
                    <span className="lbl">{item.name}</span>
                    <span className="count">⭐ {item.price}</span>
                    <span className="h-meta" style={{ fontSize: 10 }}>
                      {locked
                        ? `${['小宝宝', '小朋友', '大朋友'][item.minStage!]}解锁`
                        : `有 ${qty}`}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        ))}

      <p className="note">星星不够？去打卡页做一件小事。</p>
    </div>
  )
}

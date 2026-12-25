'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { growthFromFood, growthFromToy } from '@/data/growth'
import { SHOP } from '@/data/items'
import { pickLine } from '@/data/lines'
import type { ShopItem } from '@/types'
import type { ActionResult, BootstrapData, ChildState } from '@/types/api'
import { fetchJson } from '@/lib/client'
import { useActiveChild } from '@/lib/useActiveChild'
import { sfx } from '@/lib/sfx'
import { speak, stopSpeech } from '@/lib/speech'

const GROUPS: { kind: ShopItem['kind']; title: string }[] = [
  { kind: 'food', title: '🍪 食物' },
  { kind: 'toy', title: '🧸 玩具（玩一次消耗 1 个）' },
  { kind: 'decor', title: '🏠 房间装饰（永久拥有）' },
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
  const [flashKind, setFlashKind] = useState<ShopItem['kind'] | null>(null)

  const childQ = useQuery<{ ok: boolean; child: ChildState }>({
    queryKey: ['child', activeId],
    queryFn: () => fetchJson(`/api/children/${activeId}`),
    enabled: !!activeId,
    initialData:
      initialChild && activeId === initialChild.id ? { ok: true, child: initialChild } : undefined,
  })

  const child = childQ.data?.child ?? null

  const patchBootstrapStars = useCallback(
    (c: ChildState) => {
      qc.setQueryData<BootstrapData>(['bootstrap'], (old) =>
        old
          ? {
              ...old,
              children: old.children.map((s) => (s.id === c.id ? { ...s, stars: c.stars } : s)),
            }
          : old,
      )
    },
    [qc],
  )

  const buy = useMutation({
    mutationFn: (itemId: string) =>
      fetchJson<ActionResult>(`/api/children/${activeId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'buy', itemId }),
      }),
    onSuccess: (res) => {
      if (res.child) {
        qc.setQueryData(['child', activeId], { ok: true, child: res.child })
        patchBootstrapStars(res.child)
      }
      if (res.ok) {
        sfx.buy()
        const line = pickLine('buy')
        setToast(line)
        speak(line, res.child?.voice ?? child?.voice !== false)
      } else {
        sfx.nope()
        if (res.reason === 'poor') setToast('星星不够啦，去打卡拿几颗星星吧')
        else if (res.reason === 'owned') setToast('已经拥有啦')
        else if (res.reason === 'locked') setToast('宠物再长大一点就能解锁啦')
        else setToast('买不了，请重试')
      }
    },
    onError: () => {
      sfx.nope()
      setToast('网络错误，请重试')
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

  // 从首页引导跳到 /shop#food、/shop#toy、/shop#decor 时，在 .screen 容器内平滑定位并高亮对应分类
  useEffect(() => {
    if (!child) return
    const scrollToHash = () => {
      const raw = window.location.hash.replace(/^#/, '')
      if (raw !== 'food' && raw !== 'toy' && raw !== 'decor') return
      const el = document.getElementById(raw)
      if (!el) return
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      setFlashKind(raw)
    }
    scrollToHash()
    window.addEventListener('hashchange', scrollToHash)
    return () => window.removeEventListener('hashchange', scrollToHash)
  }, [child?.id])

  useEffect(() => {
    if (!flashKind) return
    const timer = window.setTimeout(() => setFlashKind(null), 1700)
    return () => window.clearTimeout(timer)
  }, [flashKind])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2400)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => () => stopSpeech(), [])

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
        <div className="star-chip" aria-label={`当前星星 ${child?.stars ?? 0}`}>
          <span className="ico">⭐</span>
          <span key={child?.stars ?? 'x'} className="num pop">
            {child?.stars ?? '—'}
          </span>
        </div>
      </header>

      {toast && (
        <div key={toast} className="bubble" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      {!child && (
        <div className="pet-placeholder loading">
          <span className="hint">正在加载商店…</span>
        </div>
      )}

      {child &&
        GROUPS.map((group) => (
          <div
            id={group.kind}
            className={`panel ${flashKind === group.kind ? 'flash' : ''}`}
            key={group.kind}
          >
            <h2>{group.title}</h2>
            <div className="food-grid">
              {SHOP.filter((item) => item.kind === group.kind).map((item) => {
                const isOwned = item.kind === 'decor' && owned.has(item.id)
                const qty = child.inventory[item.id] ?? 0
                const locked = item.minStage != null && childStage < item.minStage
                const poor = child.stars < item.price
                const isBuyingThis = buy.isPending && buy.variables === item.id
                const isTogglingThis = toggle.isPending && toggle.variables === item.id

                if (item.kind === 'decor') {
                  const isPlaced = placed.has(item.id)
                  return (
                    <div
                      key={item.id}
                      className="food-card"
                      style={locked || (!isOwned && poor) ? { opacity: 0.58 } : undefined}
                    >
                      <span className="ico">{item.icon}</span>
                      <span className="lbl">{item.name}</span>
                      <span className="count">{isOwned ? '已拥有' : `⭐ ${item.price}`}</span>
                      <span className="item-desc">
                        {locked
                          ? `${['小宝宝', '小朋友', '大朋友'][item.minStage!]}解锁`
                          : item.desc}
                      </span>
                      {isOwned ? (
                        <button
                          type="button"
                          className="ghost-btn tiny"
                          style={{ marginTop: 6 }}
                          disabled={isTogglingThis}
                          onClick={() => !toggle.isPending && toggle.mutate(item.id)}
                        >
                          {isPlaced ? '收起' : '摆放'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="ghost-btn tiny"
                          style={{ marginTop: 6 }}
                          disabled={locked || poor || isBuyingThis}
                          onClick={() => !buy.isPending && buy.mutate(item.id)}
                        >
                          {isBuyingThis ? '购买中…' : '购买'}
                        </button>
                      )}
                    </div>
                  )
                }

                const unavailable = locked || poor
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="food-card"
                    disabled={unavailable || isBuyingThis}
                    onClick={() => {
                      if (!unavailable && !buy.isPending) buy.mutate(item.id)
                    }}
                    style={unavailable || isBuyingThis ? { opacity: 0.58 } : undefined}
                  >
                    <span className="ico">{item.icon}</span>
                    <span className="lbl">{item.name}</span>
                    <span className="item-effects">
                      {item.kind === 'food' ? (
                        <>
                          <span className="fx-tag">饱食+{item.effect?.hunger ?? 0}</span>
                          <span className="fx-tag grow">
                            成长+{growthFromFood(item.effect?.hunger ?? 0)}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="fx-tag mood">心情+{item.effect?.mood ?? 0}</span>
                          <span className="fx-tag grow">成长+{growthFromToy(item)}</span>
                        </>
                      )}
                    </span>
                    {item.desc && <span className="item-desc">{item.desc}</span>}
                    <span className="count">{isBuyingThis ? '购买中…' : `⭐ ${item.price}`}</span>
                    <span className="h-meta" style={{ fontSize: 11 }}>
                      {locked
                        ? `${['小宝宝', '小朋友', '大朋友'][item.minStage!]}解锁`
                        : `背包有 ${qty}`}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        ))}

      <p className="note">星星不够？回小窝做一件打卡小事就能拿星星啦。</p>
    </div>
  )
}

'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { BootstrapData } from '@/types/api'
import {
  fetchJson,
  rememberChild,
  resolveActiveChildId,
  savedChildId,
  syncChildCookie,
  type BootstrapWithSsr,
} from './client'

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

function stripSsrFields(boot?: BootstrapWithSsr): BootstrapData | undefined {
  if (!boot) return undefined
  const rest: BootstrapData & Partial<BootstrapWithSsr> = { ...boot }
  delete rest.activeChildId
  delete rest.ssrSeed
  return rest
}

export function useActiveChild(initialBootstrap?: BootstrapData) {
  const qc = useQueryClient()
  const ssr = initialBootstrap as BootstrapWithSsr | undefined
  const initialData = useMemo(() => stripSsrFields(ssr), [ssr])

  // 跨页 <Link> 导航时 QueryClient 里已有旧缓存，React Query 会忽略 initialData 并在过期后重复请求。
  // 在任何查询订阅（passive effect）之前把本次 SSR 刚查好的数据写回缓存，既拿到最新数据又省掉一次往返。
  const seededRef = useRef<BootstrapWithSsr | undefined>(undefined)
  useIsoLayoutEffect(() => {
    if (!ssr || seededRef.current === ssr) return
    seededRef.current = ssr
    const now = Date.now()
    if (initialData) qc.setQueryData(['bootstrap'], initialData, { updatedAt: now })
    for (const seed of ssr.ssrSeed ?? []) {
      if (seed.data != null) qc.setQueryData(seed.key, seed.data, { updatedAt: now })
    }
  }, [qc, ssr, initialData])

  const boot = useQuery<BootstrapData>({
    queryKey: ['bootstrap'],
    queryFn: () => fetchJson('/api/bootstrap'),
    initialData,
  })

  const children = boot.data?.children ?? []
  const [activeId, setActiveId] = useState<string | null>(() =>
    initialData ? resolveActiveChildId(initialData.children, ssr?.activeChildId) : null,
  )

  useEffect(() => {
    if (!children.length) return
    const saved = savedChildId(children)
    if (saved) syncChildCookie(saved)
    if (saved && saved !== activeId) {
      setActiveId(saved)
      return
    }
    if (!activeId || !children.some((c) => c.id === activeId)) {
      setActiveId(children[0].id)
    }
  }, [children, activeId])

  const selectChild = (id: string) => {
    setActiveId(id)
    rememberChild(id)
  }

  return { boot, children, activeId, selectChild }
}

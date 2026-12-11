'use client'

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { BootstrapData } from '@/types/api'
import { fetchJson, rememberChild, savedChildId } from './client'

export function useActiveChild(initialBootstrap?: BootstrapData) {
  const boot = useQuery<BootstrapData>({
    queryKey: ['bootstrap'],
    queryFn: () => fetchJson('/api/bootstrap'),
    initialData: initialBootstrap,
  })

  const children = boot.data?.children ?? []
  const [activeId, setActiveId] = useState<string | null>(
    () => initialBootstrap?.children[0]?.id ?? null,
  )

  useEffect(() => {
    if (!children.length) return
    const saved = savedChildId(children)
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

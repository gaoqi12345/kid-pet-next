'use client'

import Link from 'next/link'
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { BootstrapData } from '@/types/api'
import type { ChildReport } from '@/server/report'
import { fetchJson } from '@/lib/client'
import { useActiveChild } from '@/lib/useActiveChild'

export function ReportClient({
  initialBootstrap,
  initialReport,
}: {
  initialBootstrap?: BootstrapData
  initialReport?: ChildReport | null
}) {
  const { boot, children, activeId, selectChild } = useActiveChild(initialBootstrap)
  const classroomName = boot.data?.classroom.name ?? '我的班级'

  const report = useQuery<ChildReport>({
    queryKey: ['report', activeId],
    queryFn: () => fetchJson(`/api/children/${activeId}/report`),
    enabled: !!activeId,
    initialData:
      initialReport && activeId === initialReport.child.id ? initialReport : undefined,
  })

  const data = report.data
  const maxStars = useMemo(
    () => Math.max(1, ...(data?.days.map((d) => d.stars) ?? [0])),
    [data],
  )

  const topHabits = useMemo(
    () => [...(data?.habits ?? [])].filter((h) => h.count > 0).sort((a, b) => b.count - a.count),
    [data],
  )

  return (
    <div className="page home">
      <header className="topbar">
        <Link href="/" className="ghost-btn small" style={{ textDecoration: 'none' }}>
          返回
        </Link>
        <div className="page-title">周报</div>
        <span className="muted small">
          {classroomName}{data ? ` · ${data.child.name}` : ''}
        </span>
      </header>

      {children.length > 1 && (
        <div className="panel">
          <div className="row">
            <span className="row-label">看哪位小朋友</span>
            <select
              className="inline-input"
              value={activeId ?? ''}
              onChange={(e) => selectChild(e.target.value)}
            >
              {children.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.avatar} {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {!data && <div className="pet-placeholder loading"><span className="hint">正在算这一周…</span></div>}

      {data && (
        <>
          <div className="panel">
            <h2>近 7 天</h2>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 170, paddingTop: 10 }}>
              {data.days.map((d) => (
                <div key={`${activeId}-${d.day}`} style={{ flex: 1, textAlign: 'center' }}>
                  <div style={{ fontSize: 10, color: 'var(--ink-soft)', marginBottom: 4 }}>{d.stars}</div>
                  <div
                    className="report-bar"
                    style={{
                      height: Math.max(4, (d.stars / maxStars) * 120),
                      borderRadius: 10,
                      background: d.stars > 0 ? 'linear-gradient(180deg, #ffc53d, #ff9f43)' : 'rgba(70,51,31,.08)',
                    }}
                  />
                  <div style={{ fontSize: 10, color: 'var(--ink-soft)', marginTop: 6 }}>{d.label}</div>
                </div>
              ))}
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <span>近 7 天星星</span>
              <b>
                {data.totalStars} ⭐
                {(data.awardStars ?? 0) > 0 && (
                  <span className="muted small" style={{ fontWeight: 400, marginLeft: 6 }}>
                    （含老师奖励 {data.awardStars}）
                  </span>
                )}
              </b>
            </div>
            <div className="row">
              <span>打卡次数</span>
              <b>{data.totalCheckins} 次</b>
            </div>
            <div className="row">
              <span>累计活跃</span>
              <b>{data.activeDays} 天</b>
            </div>
          </div>

          <div className="panel">
            <h2>行为分布</h2>
            {topHabits.length === 0 && <div className="empty">这周还没有打卡</div>}
            {topHabits.map((h) => (
              <div className="row" key={h.id}>
                <span className="row-label">
                  {h.icon} {h.label}
                </span>
                <span className="muted small">{h.count} 次</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

'use client'

import Link from 'next/link'
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { BootstrapData } from '@/types/api'
import type { ChildReport } from '@/server/report'
import { fetchJson } from '@/lib/client'
import { useActiveChild } from '@/lib/useActiveChild'

function ledgerIcon(kind: string, delta: number) {
  switch (kind) {
    case 'checkin':
      return '✅'
    case 'buy':
      return '🛒'
    case 'gift':
      return '🎁'
    case 'award':
      return delta >= 0 ? '🏆' : '↩️'
    default:
      return '⭐'
  }
}

function formatShortTime(ms: number) {
  const d = new Date(ms)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${mm}-${dd} ${hh}:${mi}`
}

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

  // 已打卡的习惯按次数排前面，0 次的留在底部作“本周待加油”温和提示，不直接隐藏
  const sortedHabits = useMemo(
    () =>
      [...(data?.habits ?? [])].sort((a, b) => {
        if (a.count > 0 && b.count === 0) return -1
        if (a.count === 0 && b.count > 0) return 1
        return b.count - a.count
      }),
    [data],
  )

  const streakDays = data?.streakDays ?? 0
  const recentLedger = data?.recentLedger ?? []
  const awardStars = data?.awardStars ?? 0

  return (
    <div className="page home">
      <header className="topbar">
        <Link href="/" className="ghost-btn small" style={{ textDecoration: 'none' }}>
          返回
        </Link>
        <div className="page-title">成长周报</div>
        <span className="muted small">
          {classroomName}
          {data ? ` · ${data.child.name}` : ''}
        </span>
      </header>

      {children.length > 1 && (
        <div className="panel">
          <div className="row">
            <span className="row-label">看哪位小朋友</span>
            <select
              aria-label="选择小朋友"
              className="inline-input"
              style={{ width: 156 }}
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

      {!data && (
        <div className="pet-placeholder loading">
          <span className="hint">正在算这一周…</span>
        </div>
      )}

      {data && (
        <>
          <div className="panel">
            <div className="panel-head">
              <h2>近 7 天得星</h2>
              {streakDays > 0 && (
                <span className="streak-badge">🔥 连续打卡 {streakDays} 天</span>
              )}
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-end',
                gap: 8,
                height: 174,
                paddingTop: 10,
              }}
            >
              {data.days.map((d, idx) => {
                const isToday = idx === data.days.length - 1
                return (
                  <div key={`${activeId}-${d.day}`} style={{ flex: 1, textAlign: 'center' }}>
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: isToday ? 800 : 600,
                        color: isToday ? 'var(--coral-deep)' : 'var(--ink-soft)',
                        marginBottom: 4,
                      }}
                    >
                      {d.stars}
                    </div>
                    <div
                      className="report-bar"
                      style={{
                        height: Math.max(4, (d.stars / maxStars) * 118),
                        borderRadius: 10,
                        background:
                          d.stars > 0
                            ? isToday
                              ? 'linear-gradient(180deg, #ffb463, #ff7b54)'
                              : 'linear-gradient(180deg, #ffc53d, #ff9f43)'
                            : 'rgba(70,51,31,.08)',
                      }}
                    />
                    <div className={`report-day ${isToday ? 'today' : ''}`}>
                      {isToday ? '今天' : d.label}
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <span>近 7 天净得星星</span>
              <b>
                {data.totalStars} ⭐
                {awardStars !== 0 && (
                  <span className="muted small" style={{ fontWeight: 400, marginLeft: 6 }}>
                    {awardStars > 0
                      ? `（含老师奖励 +${awardStars}）`
                      : `（含老师扣回 ${awardStars}）`}
                  </span>
                )}
              </b>
            </div>
            <div className="row">
              <span>近 7 天打卡</span>
              <b>{data.totalCheckins} 次</b>
            </div>
            <div className="row">
              <span>连续打卡 / 累计活跃</span>
              <b>
                {streakDays} 天 <span className="muted small">/ 累计 {data.activeDays} 天</span>
              </b>
            </div>
          </div>

          <div className="panel">
            <h2>好习惯分布</h2>
            {data.totalCheckins === 0 && (
              <p className="note" style={{ marginTop: 0, marginBottom: 8 }}>
                这周还没有打卡记录，回小窝挑一件小事开始吧～
              </p>
            )}
            {sortedHabits.map((h) => (
              <div className="row" key={h.id}>
                <span className="row-label" style={h.count === 0 ? { opacity: 0.72 } : undefined}>
                  {h.icon} {h.label}
                </span>
                {h.count > 0 ? (
                  <b style={{ fontSize: 13 }}>{h.count} 次</b>
                ) : (
                  <span className="muted small">待加油 · 0 次</span>
                )}
              </div>
            ))}
          </div>

          <div className="panel">
            <h2>最近星星收支明细</h2>
            {recentLedger.length === 0 ? (
              <div className="empty">还没有星星收支记录</div>
            ) : (
              recentLedger.map((entry) => (
                <div className="row" key={entry.id}>
                  <span className="row-label">
                    {ledgerIcon(entry.kind, entry.delta)} {entry.reason}
                    <span className="award-time">{formatShortTime(entry.at)}</span>
                  </span>
                  <span
                    className={`ledger-delta ${entry.delta >= 0 ? 'plus' : 'minus'}`}
                  >
                    {entry.delta > 0 ? `+${entry.delta}` : entry.delta} ⭐
                  </span>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  )
}

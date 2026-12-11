'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { modelById } from '@/data/pets'
import { formForStage } from '@/data/evolutions'
import { STAGE_META } from '@/data/personalities'
import type { BootstrapData } from '@/types/api'
import { useActiveChild } from '@/lib/useActiveChild'

export function StudentsClient({ initialBootstrap }: { initialBootstrap?: BootstrapData }) {
  const router = useRouter()
  const { boot, children, activeId, selectChild } = useActiveChild(initialBootstrap)

  const choose = (id: string) => {
    selectChild(id)
    router.push('/')
  }

  const classroomName = boot.data?.classroom.name ?? '我的班级'

  return (
    <div className="page home">
      <header className="topbar">
        <Link href="/" className="ghost-btn small" style={{ textDecoration: 'none' }}>
          返回
        </Link>
        <div className="page-title">{classroomName}</div>
        <span className="muted small">{children.length} 位成员</span>
      </header>

      <div className="bubble">点一只宠物，切换到它的小主人</div>

      {boot.isLoading && (
        <div className="pet-placeholder loading">
          <span className="hint">正在打开宠物列表…</span>
        </div>
      )}

      {!boot.isLoading && children.length === 0 && (
        <div className="panel" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 56 }}>🥚</div>
          <p className="note">还没有小朋友</p>
          <Link className="primary-btn" href="/adopt" style={{ display: 'block', textDecoration: 'none' }}>
            领养一只
          </Link>
        </div>
      )}

      {children.length > 0 && (
        <div className="kid-grid" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
          {children.map((c) => {
            const pet = modelById(formForStage(c.modelId, c.stage))
            return (
              <button
                key={c.id}
                className={`kid-card big ${c.id === activeId ? 'on' : ''}`}
                onClick={() => choose(c.id)}
              >
                <span className="kid-avatar">{c.avatar}</span>
                <span className="kid-name">{c.name}</span>
                <span className="pet-ico" style={{ fontSize: 26 }}>{pet.icon}</span>
                <span className="kid-sub">{pet.name} · {STAGE_META[c.stage].label}</span>
                <span className="kid-stars">⭐ {c.stars}</span>
              </button>
            )
          })}
        </div>
      )}

      <div className="kid-switch-row">
        <Link href="/pets" className="switch-kid" style={{ textDecoration: 'none' }}>
          🐾 宠物之家 / 备份宠物
        </Link>
      </div>
    </div>
  )
}

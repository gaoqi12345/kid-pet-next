'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { modelById } from '@/data/pets'
import { evolutionOf, formForStage } from '@/data/evolutions'
import { PERSONALITY_META, STAGE_META } from '@/data/personalities'
import { pickLine } from '@/data/lines'
import type { BootstrapData, ClassmatePetCard, ClassroomWallData } from '@/types/api'
import type { PetCue } from '@/pet/types'
import { fetchJson, rememberChild } from '@/lib/client'
import { useActiveChild } from '@/lib/useActiveChild'
import { sfx } from '@/lib/sfx'
import { speak, stopSpeech } from '@/lib/speech'
import { prefetchModel } from '@/pet/modelCache'
import { Modal } from './Portal'
import { Room } from './Room'

const GltfPet = dynamic(() => import('@/pet/GltfPet').then((m) => m.GltfPet), {
  ssr: false,
  loading: () => (
    <div className="pet-stage">
      <div className="pet-placeholder loading">
        <span className="egg">🥚</span>
        <span className="hint">正在去小伙伴家…</span>
      </div>
    </div>
  ),
})

/** 前三名给小奖牌鼓励，第 4 名及以后不标冷冰冰的尾号，减少幼儿园小朋友攀比焦虑 */
function rankBadge(rank: number) {
  if (rank === 1) return '🥇'
  if (rank === 2) return '🥈'
  if (rank === 3) return '🥉'
  return ''
}

export function StudentsClient({
  initialBootstrap,
  initialWall,
}: {
  initialBootstrap?: BootstrapData
  initialWall?: ClassroomWallData
}) {
  const router = useRouter()
  const { activeId, selectChild } = useActiveChild(initialBootstrap)
  const [visitPeer, setVisitPeer] = useState<ClassmatePetCard | null>(null)
  const [visitCue, setVisitCue] = useState<PetCue | null>(null)
  const [visitLine, setVisitLine] = useState('')
  const speechTimerRef = useRef<number | null>(null)

  const clearSpeechTimer = useCallback(() => {
    if (speechTimerRef.current != null) {
      window.clearTimeout(speechTimerRef.current)
      speechTimerRef.current = null
    }
  }, [])

  useEffect(
    () => () => {
      clearSpeechTimer()
      stopSpeech()
    },
    [clearSpeechTimer],
  )

  const wallQ = useQuery<ClassroomWallData>({
    queryKey: ['classmates'],
    queryFn: () => fetchJson('/api/classmates'),
    initialData: initialWall,
  })

  const wall = wallQ.data
  const peers = wall?.peers ?? []
  const classroomName = wall?.classroom.name ?? initialBootstrap?.classroom.name ?? '我的班级'
  const isTeacher = wall?.role === 'teacher'
  const voiceOn = wall?.voice !== false

  const closeVisit = () => {
    clearSpeechTimer()
    stopSpeech()
    setVisitPeer(null)
  }

  const openVisit = (peer: ClassmatePetCard) => {
    const line = pickLine('visit')
    setVisitPeer(peer)
    setVisitLine(line)
    setVisitCue({ name: 'TapBody', nonce: Date.now() })
    sfx.tap()
    clearSpeechTimer()
    speechTimerRef.current = window.setTimeout(() => speak(line, voiceOn), 220)
  }

  const greetPeer = () => {
    const line = pickLine('visit')
    setVisitLine(line)
    setVisitCue({ name: 'TapBody', nonce: Date.now() })
    sfx.tap()
    speak(line, voiceOn)
  }

  const spinPeer = () => {
    const line = pickLine('spin')
    setVisitLine(line)
    setVisitCue({ name: 'spin', nonce: Date.now() })
    sfx.spin()
    speak(line, voiceOn)
  }

  const switchAsTeacher = (id: string) => {
    selectChild(id)
    closeVisit()
    router.push('/')
  }

  const openTeacherReport = (id: string) => {
    rememberChild(id)
    closeVisit()
    router.push('/report')
  }

  const visitModel = visitPeer ? modelById(formForStage(visitPeer.modelId, visitPeer.stage)) : null
  const visitEvo = visitPeer ? evolutionOf(visitPeer.modelId) : null
  const visitPersona = visitPeer ? PERSONALITY_META[visitPeer.personality] : null

  return (
    <div className="page home">
      <header className="topbar">
        <Link href="/" className="ghost-btn small" style={{ textDecoration: 'none' }}>
          返回
        </Link>
        <div className="page-title">{classroomName} · 宠物墙</div>
        <span className="muted small">{peers.length} 位伙伴</span>
      </header>

      <div className="bubble">
        {isTeacher
          ? '按成长陪伴值排列 · 点卡片可 3D 参观小窝或切换视角'
          : '点小伙伴的卡片，去他的小窝摸摸宠物打招呼吧～'}
      </div>

      {wallQ.isLoading && !wall && (
        <div className="pet-placeholder loading">
          <span className="hint">正在打开班级宠物参观墙…</span>
        </div>
      )}

      {!wallQ.isLoading && peers.length === 0 && (
        <div className="panel" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 56 }}>🥚</div>
          <p className="note">班级里还没有领养宠物的小伙伴</p>
          {isTeacher ? (
            <Link className="primary-btn" href="/teacher" style={{ display: 'block', textDecoration: 'none' }}>
              去教师管理添加成员
            </Link>
          ) : (
            <Link className="primary-btn" href="/adopt" style={{ display: 'block', textDecoration: 'none' }}>
              去领养我的第一只宠物
            </Link>
          )}
        </div>
      )}

      {peers.length > 0 && (
        <div className="kid-grid">
          {peers.map((c) => {
            const pet = modelById(formForStage(c.modelId, c.stage))
            const highlighted = isTeacher ? c.id === activeId : c.isMe
            const badge = rankBadge(c.rank)
            const totalGrowth = c.totalGrowth ?? c.growth
            return (
              <button
                key={c.id}
                type="button"
                className={`kid-card big ${highlighted ? 'on' : ''}`}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse' && pet.kind === 'gltf') {
                    prefetchModel(pet.path, pet.textures)
                  }
                }}
                onClick={() => openVisit(c)}
              >
                {badge && <span className="kid-rank">{badge}</span>}
                {c.isMe && <span className="kid-me-badge">我的</span>}
                <span className="kid-avatar">{c.avatar}</span>
                <span className="kid-name">{c.name}</span>
                <span className="pet-ico" style={{ fontSize: 27 }}>
                  {pet.icon}
                </span>
                <span className="kid-sub">
                  {pet.name} · {STAGE_META[c.stage]?.label}
                </span>
                <span className="kid-stars">
                  🌱 陪伴 {totalGrowth} · ⭐ {c.stars}
                </span>
                <span className="kid-tags">
                  {c.todayCheckins > 0 && (
                    <span className="kid-tag-pill">今日打卡 {c.todayCheckins}</span>
                  )}
                  {c.graduatedCount > 0 && (
                    <span className="kid-tag-pill">🎓 {c.graduatedCount}</span>
                  )}
                </span>
              </button>
            )
          })}
        </div>
      )}

      <div className="kid-switch-row">
        <Link href="/pets" className="switch-kid" style={{ textDecoration: 'none' }}>
          🐾 去我的宠物之家 / 回忆馆
        </Link>
      </div>

      {visitPeer && visitModel && (
        <Modal label={`${visitPeer.name}的小窝`} onClose={closeVisit}>
          <div className="level-card media" style={{ width: 'min(370px, 92%)' }}>
            <div
              className="stage-wrap"
              style={{
                margin: 0,
                height: '32vh',
                minHeight: 206,
                borderRadius: 0,
                border: 0,
                boxShadow: 'none',
              }}
            >
              <Room placed={visitPeer.placed} />
              <div className="stage-mood good">
                {visitPeer.avatar} {visitPeer.name}的小窝
                {visitPeer.isMe ? '（我的）' : ' · 只读参观'}
              </div>
              {visitPersona && (
                <div className="stage-persona">
                  {visitPersona.emoji} {visitPersona.label}
                </div>
              )}
              {visitModel.kind === 'gltf' ? (
                <GltfPet
                  src={visitModel.path}
                  stage={visitPeer.stage}
                  cue={visitCue}
                  vitality={visitPeer.vitality}
                  idleClips={visitModel.idleClips}
                  actionClips={visitModel.actionClips}
                  rotationY={visitModel.rotationY}
                  textures={visitModel.textures}
                  onTap={greetPeer}
                />
              ) : (
                <div className="pet-stage">
                  <div className="pet-placeholder">
                    <span className="egg">{visitModel.icon}</span>
                  </div>
                </div>
              )}
            </div>

            <div style={{ padding: '14px 16px 18px', textAlign: 'center' }}>
              {visitLine && (
                <div className="bubble" style={{ margin: '0 auto 8px', display: 'inline-block' }}>
                  {visitLine}
                </div>
              )}

              <div style={{ fontWeight: 900, fontSize: 16 }}>
                {visitModel.icon} {visitModel.name}
                <span className="class-badge" style={{ marginLeft: 6 }}>
                  {STAGE_META[visitPeer.stage]?.label}
                </span>
              </div>

              {visitEvo && (
                <div className="muted small" style={{ marginTop: 4 }}>
                  进化路线：{visitEvo.chain.forms.map((id) => modelById(id).name).join(' → ')}
                </div>
              )}

              <div className="level-desc" style={{ fontSize: 12, marginTop: 6 }}>
                🌱 陪伴成长 {visitPeer.totalGrowth ?? visitPeer.growth} · ⭐ {visitPeer.stars} 颗星 · 今日打卡{' '}
                {visitPeer.todayCheckins} 次
                {visitPeer.graduatedCount > 0 ? ` · 已毕业 ${visitPeer.graduatedCount} 只` : ''}
              </div>

              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button
                  type="button"
                  className="ghost-btn"
                  style={{ flex: 1 }}
                  onClick={greetPeer}
                >
                  👋 摸摸打招呼
                </button>
                <button
                  type="button"
                  className="ghost-btn"
                  style={{ flex: 1 }}
                  onClick={spinPeer}
                >
                  🌀 看它转圈
                </button>
              </div>

              {visitPeer.isMe && (
                <Link
                  href="/pets"
                  className="primary-btn slim"
                  style={{
                    display: 'flex',
                    width: '100%',
                    marginTop: 8,
                    textDecoration: 'none',
                  }}
                >
                  🐾 去我的宠物之家
                </Link>
              )}

              {isTeacher && (
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button
                    type="button"
                    className="primary-btn slim"
                    style={{ flex: 1 }}
                    onClick={() => switchAsTeacher(visitPeer.id)}
                  >
                    👧 切换主页到TA
                  </button>
                  <button
                    type="button"
                    className="ghost-btn"
                    style={{ flex: 1 }}
                    onClick={() => openTeacherReport(visitPeer.id)}
                  >
                    📊 看周报
                  </button>
                </div>
              )}

              <button
                type="button"
                className="ghost-btn"
                style={{ marginTop: 8, width: '100%' }}
                onClick={closeVisit}
              >
                告别小窝
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

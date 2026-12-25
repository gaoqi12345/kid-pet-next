'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { PET_MODELS, modelById } from '@/data/pets'
import { evolutionOf } from '@/data/evolutions'
import { rememberChild } from '@/lib/client'
import { stopSpeech } from '@/lib/speech'
import { prefetchModel } from '@/pet/modelCache'
import { Modal } from './Portal'

const GltfPet = dynamic(() => import('@/pet/GltfPet').then((m) => m.GltfPet), {
  ssr: false,
  loading: () => (
    <div className="pet-placeholder loading">
      <span className="egg">🥚</span>
      <span className="hint">正在看它…</span>
    </div>
  ),
})

export function AdoptClient({
  defaultName = '',
  classroomName = '我的班级',
}: {
  defaultName?: string
  classroomName?: string
}) {
  const router = useRouter()
  const [name, setName] = useState(defaultName)
  const [avatar, setAvatar] = useState('🐣')
  const [modelId, setModelId] = useState('xueling')
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)

  useEffect(() => () => stopSpeech(), [])

  const models = PET_MODELS.filter((m) => {
    if (m.kind !== 'gltf') return false
    const info = evolutionOf(m.id)
    return !info || info.index === 0
  })

  const preview = previewId ? modelById(previewId) : null

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (submitting.current) return
    if (!name.trim()) {
      setError('先起个名字吧')
      return
    }
    submitting.current = true
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/children', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), avatar, modelId }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.ok) {
        if (res.status === 401) {
          setError('登录过期了，正在回登录页…')
          router.replace('/login')
        } else if (data?.error === 'teacher') {
          setError('老师账号不能领养')
        } else if (data?.error === 'has-child') {
          setError('这个账号已经有小朋友了')
        } else if (data?.error === 'bad-model') {
          setError('这只宠物暂时不能领养，换一只试试')
        } else if (data?.error === 'bad-request') {
          setError('名字或宠物不对，请检查一下')
        } else if (data?.error === 'server') {
          setError('服务开小差了，请再试一次')
        } else {
          setError('领养失败，请重试')
        }
        return
      }
      rememberChild(data.id)
      router.replace('/')
      router.refresh()
    } catch {
      setError('网络错误，请重试')
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return (
    <div className="page home">
      <header className="topbar">
        <Link href="/" className="ghost-btn small" style={{ textDecoration: 'none' }}>
          返回
        </Link>
        <div className="page-title">领养宠物</div>
        <span className="class-badge">{classroomName}</span>
      </header>

      <div className="bubble">欢迎来到{classroomName}，确认名字并挑一只幼年体吧</div>

      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="panel">
          <h2>小朋友名字与头像</h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <select
              aria-label="选择头像"
              className="inline-input"
              style={{ width: 64 }}
              value={avatar}
              onChange={(e) => setAvatar(e.target.value)}
            >
              {['🐣', '🐱', '🐶', '🐰', '🐻', '🐼', '🦊', '🐸', '🦁', '🦄'].map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
            <input
              aria-label="小朋友名字"
              className="inline-input"
              value={name}
              maxLength={12}
              placeholder="比如：朵朵"
              onChange={(e) => setName(e.target.value)}
              style={{ flex: 1, width: 'auto', textAlign: 'left' }}
            />
          </div>
        </div>

        <div className="panel">
          <h2>选一只幼年体（点一下预览 3D 样子）</h2>
          <div className="pet-grid" style={{ paddingBottom: 0 }}>
            {models.map((m) => (
              <button
                type="button"
                key={m.id}
                className={`pet-card ${m.id === modelId ? 'on' : ''}`}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse') prefetchModel(m.path, m.textures)
                }}
                onClick={() => setPreviewId(m.id)}
              >
                <span className="pet-ico">{m.icon}</span>
                <span className="pet-name">{m.name}</span>
                <span className="pet-tag">{m.tag}</span>
                {m.id === modelId && <span className="pet-badge">已选</span>}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="bubble" role="alert" style={{ color: '#c4553d' }}>
            {error}
          </div>
        )}

        <button className="primary-btn" type="submit" disabled={busy}>
          {busy ? '领养中…' : `开始养「${modelById(modelId).name}」`}
        </button>
      </form>

      {preview && (
        <Modal label={`预览 ${preview.name}`} onClose={() => setPreviewId(null)}>
          <div className="level-card media" style={{ width: 'min(360px, 88%)' }}>
            <div className="pet-preview" style={{ height: '36vh', minHeight: 224, borderRadius: 0 }}>
              <GltfPet
                key={preview.id}
                src={preview.path}
                stage={0}
                cue={null}
                idleClips={preview.idleClips}
                actionClips={preview.actionClips}
                rotationY={preview.rotationY}
                textures={preview.textures}
              />
              <div className="preview-name">
                {preview.icon} {preview.name}
                <span>{preview.tag}</span>
              </div>
            </div>
            <div style={{ padding: '14px 16px 18px', textAlign: 'center' }}>
              <div className="level-desc">
                {(() => {
                  const info = evolutionOf(preview.id)
                  if (!info) return '特别伙伴 · 长大后会变得更威风'
                  return info.chain.forms.length >= 3
                    ? `幼年体 · 长大后依次进化：${info.chain.forms.map((id) => modelById(id).name).join(' → ')}`
                    : `幼年体 · 长大后进化：${info.chain.forms.map((id) => modelById(id).name).join(' → ')}`
                })()}
              </div>
              <button
                type="button"
                className="primary-btn"
                style={{ marginTop: 12, width: '100%' }}
                onClick={() => {
                  setModelId(preview.id)
                  setPreviewId(null)
                }}
              >
                就选它
              </button>
              <button
                type="button"
                className="ghost-btn"
                style={{ marginTop: 8, width: '100%' }}
                onClick={() => setPreviewId(null)}
              >
                再看看
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

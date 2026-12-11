'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PET_MODELS, modelById } from '@/data/pets'
import { evolutionOf, formForStage } from '@/data/evolutions'
import { PERSONALITY_META, STAGE_META } from '@/data/personalities'
import { GROWTH_STAGE_2, SWITCH_MIN_STAGE } from '@/data/growth'
import { pickLine } from '@/data/lines'
import type { ActionResult, BootstrapData, ChildState } from '@/types/api'
import type { PetCue } from '@/pet/types'
import { fetchJson, rememberChild } from '@/lib/client'
import { useActiveChild } from '@/lib/useActiveChild'
import { sfx } from '@/lib/sfx'
import { speak } from '@/lib/speech'
import { prefetchModel } from '@/pet/modelCache'
import { Portal } from './Portal'

const GltfPet = dynamic(() => import('@/pet/GltfPet').then((m) => m.GltfPet), {
  ssr: false,
  loading: () => (
    <div className="pet-placeholder loading">
      <span className="egg">🥚</span>
    </div>
  ),
})

type ArchivedPet = ChildState['archivedPets'][number]

export function PetsClient({
  initialBootstrap,
  initialChild,
}: {
  initialBootstrap?: BootstrapData
  initialChild?: ChildState | null
}) {
  const router = useRouter()
  const qc = useQueryClient()
  const { activeId } = useActiveChild(initialBootstrap)
  const [picked, setPicked] = useState<string | null>(null)
  const [previewStage, setPreviewStage] = useState(0)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [revisitPet, setRevisitPet] = useState<ArchivedPet | null>(null)
  const [revisitCue, setRevisitCue] = useState<PetCue | null>(null)
  const [revisitLine, setRevisitLine] = useState<string>('')
  const [toast, setToast] = useState<string | null>(null)

  const childQ = useQuery<{ ok: boolean; child: ChildState }>({
    queryKey: ['child', activeId],
    queryFn: () => fetchJson(`/api/children/${activeId}`),
    enabled: !!activeId,
    initialData:
      initialChild && activeId === initialChild.id ? { ok: true, child: initialChild } : undefined,
  })
  const child = childQ.data?.child ?? null

  // 切换小朋友时重置当前选中预览状态
  useEffect(() => {
    setPicked(null)
    setConfirmOpen(false)
    setRevisitPet(null)
  }, [activeId])

  useEffect(() => {
    if (!child) return
    if (picked) return
    const info = evolutionOf(child.modelId)
    setPicked(info?.chain.forms[0] ?? child.modelId)
    setPreviewStage(Math.max(child.stage, info?.index ?? 0))
  }, [child, picked])

  const save = useMutation({
    mutationFn: (modelId: string) =>
      fetchJson<ActionResult>(`/api/children/${activeId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'setModel', modelId }),
      }),
    onSuccess: (res) => {
      setConfirmOpen(false)
      if (res.ok) {
        if (res.child) qc.setQueryData(['child', activeId], { ok: true, child: res.child })
        qc.invalidateQueries({ queryKey: ['bootstrap'] })
        if (activeId) rememberChild(activeId)
        router.push('/')
        router.refresh()
        return
      }
      setToast(
        res.reason === 'too-young'
          ? '宠物还没长大，长成大朋友后才能换一只'
          : res.reason === 'same-pet'
            ? '这是同一只宠物的形态，不需要换'
            : '换宠物失败，请重试',
      )
    },
    onError: () => {
      setConfirmOpen(false)
      setToast('换宠物失败，请重试')
    },
  })

  const restore = useMutation({
    mutationFn: (archiveId: string) =>
      fetchJson<ActionResult>(`/api/children/${activeId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'restoreArchive', archiveId }),
      }),
    onSuccess: (res) => {
      setRevisitPet(null)
      if (res.ok) {
        if (res.child) qc.setQueryData(['child', activeId], { ok: true, child: res.child })
        qc.invalidateQueries({ queryKey: ['bootstrap'] })
        if (activeId) rememberChild(activeId)
        router.push('/')
        router.refresh()
        return
      }
      setToast(
        res.reason === 'too-young'
          ? '现在这只还没长成大朋友，等它长大后再请老朋友回来吧'
          : '切换老朋友失败，请重试',
      )
    },
    onError: () => setToast('切换老朋友失败，请重试'),
  })

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

  if (!child || !picked) {
    return (
      <div className="page pets">
        <div className="pet-placeholder loading"><span className="hint">正在打开宠物之家…</span></div>
      </div>
    )
  }

  const current = child.modelId
  const currentInfo = evolutionOf(current)
  const currentChain = currentInfo?.chain.id
  const currentIndex = currentInfo?.index ?? 0
  const evo = evolutionOf(picked)
  const shownId = formForStage(picked, previewStage)
  const model = modelById(shownId)
  const pickedModel = modelById(picked)
  const sameChain = !!currentChain && evo?.chain.id === currentChain
  const changed = picked !== current && !sameChain
  const canSwitch = child.stage >= SWITCH_MIN_STAGE
  const pickable = PET_MODELS.filter((m) => {
    if (m.kind !== 'gltf') return false
    const info = evolutionOf(m.id)
    return !info || info.index === 0
  })

  const pick = (id: string) => {
    const info = evolutionOf(id)
    const same = !!currentChain && info?.chain.id === currentChain
    setPicked(id)
    setPreviewStage(same ? Math.max(child.stage, currentIndex) : 0)
  }

  const openRevisit = (p: ArchivedPet) => {
    const line = pickLine('revisit')
    setRevisitPet(p)
    setRevisitLine(line)
    setRevisitCue({ name: 'TapBody', nonce: Date.now() })
    sfx.tap()
    speak(line, child.voice)
  }

  const tapRevisit = () => {
    const line = pickLine('revisit')
    setRevisitLine(line)
    setRevisitCue({ name: 'TapBody', nonce: Date.now() })
    sfx.tap()
    speak(line, child.voice)
  }

  const revisitModel = revisitPet ? modelById(formForStage(revisitPet.modelId, revisitPet.stage)) : null
  const revisitEvo = revisitPet ? evolutionOf(revisitPet.modelId) : null
  const revisitPersona = revisitPet ? PERSONALITY_META[revisitPet.personality] : null

  return (
    <div className="page pets">
      <header className="topbar">
        <Link href="/" className="ghost-btn small" style={{ textDecoration: 'none' }}>
          返回
        </Link>
        <div className="page-title">宠物之家</div>
        <span className="muted small">{child.classroomName} · {child.name}</span>
      </header>

      {toast && <div key={toast} className="bubble">{toast}</div>}

      <div className="pet-preview">
        {model.kind === 'gltf' ? (
          <GltfPet
            src={model.path}
            stage={previewStage}
            cue={null}
            idleClips={model.idleClips}
            actionClips={model.actionClips}
            rotationY={model.rotationY}
            textures={model.textures}
          />
        ) : (
          <div className="pet-stage">
            <div className="pet-placeholder">
              <span className="egg">{model.icon}</span>
              <span className="hint">{model.name} · Live2D 稍后接入</span>
            </div>
          </div>
        )}

        {evo && (
          <div className="evo-hint">
            {evo.chain.forms.map((id) => (
              <span key={id} className={id === shownId ? 'on' : ''}>
                {modelById(id).name}
              </span>
            ))}
          </div>
        )}

        {evo && (
          <div className="evo-stages">
            {STAGE_META.map((m, i) => (
              <button key={m.label} className={i === previewStage ? 'on' : ''} onClick={() => setPreviewStage(i)}>
                {m.label}
              </button>
            ))}
          </div>
        )}

        <div className="preview-name">
          {model.icon} {model.name}
          <span>{model.tag}</span>
        </div>
      </div>

      <div className="pet-grid">
        {pickable.map((m) => {
          const info = evolutionOf(m.id)
          const isCurrent = m.id === current || (!!info && info.index === 0 && info.chain.id === currentChain)
          return (
            <button
              key={m.id}
              className={`pet-card ${m.id === picked ? 'on' : ''}`}
              onPointerEnter={() => prefetchModel(m.path, m.textures)}
              onTouchStart={() => prefetchModel(m.path, m.textures)}
              onClick={() => pick(m.id)}
            >
              <span className="pet-ico">{m.icon}</span>
              <span className="pet-name">{m.name}</span>
              <span className="pet-tag">{m.tag}</span>
              {info?.index === 0 && <span className="pet-evo">可进化</span>}
              {isCurrent && <span className="pet-badge">现在</span>}
            </button>
          )
        })}
      </div>

      {!canSwitch && (
        <div className="panel">
          <h2>换宠物</h2>
          <p className="note">
            现在这只还在长大。长成「大朋友」后（成长值 {GROWTH_STAGE_2}）才能换一只，
            换下来的宠物会放进备份回忆馆，随时可以点开看它。
          </p>
          <div className="row">
            <span>当前成长值</span>
            <b>{child.pet.growth} / {GROWTH_STAGE_2}</b>
          </div>
        </div>
      )}

      {child.archivedPets.length > 0 && (
        <div className="panel">
          <h2>备份宠物 · 成长纪念（{child.archivedPets.length}）</h2>
          <p className="note">点一下老朋友，可以随时打开 3D 画面摸摸它、和它打招呼。</p>
          <div className="archive-list">
            {child.archivedPets.map((p) => {
              const evolvedModel = modelById(formForStage(p.modelId, p.stage))
              const persona = PERSONALITY_META[p.personality]
              return (
                <button
                  type="button"
                  className="archive-card"
                  key={p.id}
                  onClick={() => openRevisit(p)}
                >
                  <span className="archive-ico">{evolvedModel.icon}</span>
                  <span className="archive-body">
                    <span className="archive-title">
                      {evolvedModel.name}
                      <span className="archive-stage">{STAGE_META[p.stage]?.label}</span>
                    </span>
                    <span className="archive-meta">
                      {persona.emoji} {persona.label} · 成长 {p.growth} ·{' '}
                      {new Date(p.archivedAt).toLocaleDateString('zh-CN')}
                    </span>
                  </span>
                  <span className="archive-cta">去看看 ›</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="pick-bar">
        <button
          className="primary-btn"
          disabled={!changed || save.isPending || !canSwitch}
          onClick={() => setConfirmOpen(true)}
        >
          {!canSwitch
            ? `长成大朋友后才能换一只`
            : changed
              ? `从「${pickedModel.name}」开始养`
              : `这就是 ${model.name}`}
        </button>
      </div>

      {confirmOpen && (
        <Portal>
          <div className="scrim celebrate" style={{ position: 'fixed' }} onClick={() => setConfirmOpen(false)}>
            <div className="level-card" onClick={(e) => e.stopPropagation()}>
              <div className="level-emoji">{pickedModel.icon}</div>
              <div className="level-title">确定换一只宠物吗？</div>
              <div className="level-desc">
                当前宠物会放进「备份宠物」，随时能再来看它；新的「{pickedModel.name}」会从幼年体重新长大。
              </div>
              <button
                className="primary-btn"
                style={{ marginTop: 18, width: '100%' }}
                disabled={save.isPending}
                onClick={() => save.mutate(picked)}
              >
                {save.isPending ? '切换中…' : `开始养「${pickedModel.name}」`}
              </button>
              <button
                className="ghost-btn"
                style={{ marginTop: 8, width: '100%' }}
                disabled={save.isPending}
                onClick={() => setConfirmOpen(false)}
              >
                再想想
              </button>
            </div>
          </div>
        </Portal>
      )}

      {revisitPet && revisitModel && (
        <Portal>
          <div className="scrim celebrate" style={{ position: 'fixed' }} onClick={() => setRevisitPet(null)}>
            <div
              className="level-card"
              style={{ padding: 0, overflow: 'hidden', width: 'min(360px, 90%)' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="pet-preview" style={{ height: '36vh', minHeight: 230, borderRadius: 0 }}>
                {revisitModel.kind === 'gltf' ? (
                  <GltfPet
                    src={revisitModel.path}
                    stage={revisitPet.stage}
                    cue={revisitCue}
                    vitality="happy"
                    idleClips={revisitModel.idleClips}
                    actionClips={revisitModel.actionClips}
                    rotationY={revisitModel.rotationY}
                    textures={revisitModel.textures}
                    onTap={tapRevisit}
                  />
                ) : (
                  <div className="pet-stage">
                    <div className="pet-placeholder">
                      <span className="egg">{revisitModel.icon}</span>
                    </div>
                  </div>
                )}
                {revisitEvo && (
                  <div className="evo-hint">
                    {revisitEvo.chain.forms.map((id) => (
                      <span key={id} className={id === revisitModel.id ? 'on' : ''}>
                        {modelById(id).name}
                      </span>
                    ))}
                  </div>
                )}
                <div className="preview-name">
                  {revisitModel.icon} {revisitModel.name}
                  <span>{STAGE_META[revisitPet.stage]?.label}</span>
                </div>
              </div>

              <div style={{ padding: '14px 16px 18px', textAlign: 'center' }}>
                {revisitLine && (
                  <div className="bubble" style={{ margin: '0 auto 10px', display: 'inline-block' }}>
                    {revisitLine}
                  </div>
                )}
                <div className="level-desc" style={{ fontSize: 12 }}>
                  {revisitPersona?.emoji} {revisitPersona?.label} · 成长值 {revisitPet.growth} ·{' '}
                  {new Date(revisitPet.archivedAt).toLocaleDateString('zh-CN')} 毕业纪念
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  <button
                    type="button"
                    className="ghost-btn"
                    style={{ flex: 1 }}
                    onClick={tapRevisit}
                  >
                    👋 摸摸打招呼
                  </button>
                  {canSwitch && (
                    <button
                      type="button"
                      className="primary-btn slim"
                      style={{ flex: 1 }}
                      disabled={restore.isPending}
                      onClick={() => restore.mutate(revisitPet.id)}
                    >
                      {restore.isPending ? '切换中…' : '请它回来陪伴'}
                    </button>
                  )}
                </div>
                {!canSwitch && (
                  <p className="note" style={{ marginTop: 8 }}>
                    等现在这只长成「大朋友」后，也可以请它回来做主角哦
                  </p>
                )}
                <button
                  type="button"
                  className="ghost-btn"
                  style={{ marginTop: 8, width: '100%' }}
                  onClick={() => setRevisitPet(null)}
                >
                  下次再来看它
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}
    </div>
  )
}

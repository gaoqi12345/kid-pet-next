'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { BootstrapData } from '@/types/api'
import type { Habit } from '@/types'
import type { TeacherFamily, TeacherOverview } from '@/server/teacher'
import { STAGE_META } from '@/data/personalities'
import { fetchJson, rememberChild } from '@/lib/client'
import { PasswordForm } from './PasswordForm'
import { Portal } from './Portal'

type Tab = 'overview' | 'members' | 'settings'

const AVATAR_CHOICES = ['🐣', '🐱', '🐶', '🐰', '🐻', '🐼', '🦊', '🐸', '🦁', '🦄']

function HabitRow({
  habit,
  canDelete,
  onSave,
  onDelete,
  saving,
  deleting,
}: {
  habit: Habit
  canDelete: boolean
  onSave: (input: { id: string; label: string; icon: string; stars: number; maxPerDay: number }) => void
  onDelete: (id: string) => void
  saving: boolean
  deleting: boolean
}) {
  const [icon, setIcon] = useState(habit.icon)
  const [label, setLabel] = useState(habit.label)
  const [stars, setStars] = useState(habit.stars)
  const [maxPerDay, setMaxPerDay] = useState(habit.maxPerDay)

  useEffect(() => {
    setIcon(habit.icon)
    setLabel(habit.label)
    setStars(habit.stars)
    setMaxPerDay(habit.maxPerDay)
  }, [habit.id, habit.icon, habit.label, habit.stars, habit.maxPerDay])

  return (
    <div className="row" style={{ flexWrap: 'wrap', justifyContent: 'flex-start', gap: 5 }}>
      <input
        className="inline-input"
        style={{ width: 42, padding: '6px 4px' }}
        value={icon}
        maxLength={4}
        onChange={(e) => setIcon(e.target.value)}
      />
      <input
        className="inline-input"
        style={{ width: 82, padding: '6px 6px' }}
        value={label}
        maxLength={12}
        onChange={(e) => setLabel(e.target.value)}
      />
      <input
        className="inline-input"
        style={{ width: 42, padding: '6px 4px' }}
        type="number"
        min={1}
        max={10}
        value={stars}
        onChange={(e) => setStars(Number(e.target.value))}
      />
      <span className="muted small">星</span>
      <input
        className="inline-input"
        style={{ width: 42, padding: '6px 4px' }}
        type="number"
        min={1}
        max={10}
        value={maxPerDay}
        onChange={(e) => setMaxPerDay(Number(e.target.value))}
      />
      <span className="muted small">次/天</span>
      <div style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
        <button
          type="button"
          className="ghost-btn tiny"
          disabled={saving || deleting}
          onClick={() => onSave({ id: habit.id, label, icon, stars, maxPerDay })}
        >
          {saving ? '…' : '保存'}
        </button>
        {canDelete && (
          <button
            type="button"
            className="ghost-btn tiny"
            style={{ color: '#c84b30' }}
            disabled={saving || deleting}
            onClick={() => onDelete(habit.id)}
          >
            删
          </button>
        )}
      </div>
    </div>
  )
}

export function TeacherClient({
  initialBootstrap,
  initialOverview,
}: {
  initialBootstrap?: BootstrapData
  initialOverview?: TeacherOverview
}) {
  const router = useRouter()
  const qc = useQueryClient()
  const [tab, setTab] = useState<Tab>('overview')
  const [toast, setToast] = useState<string | null>(null)

  const [classroomNameInput, setClassroomNameInput] = useState(
    initialOverview?.classroom.name ?? initialBootstrap?.classroom.name ?? '',
  )
  const [voice, setVoice] = useState(initialBootstrap?.voice ?? true)
  const [feedLimit, setFeedLimit] = useState(initialBootstrap?.limits.feed ?? 5)
  const [washLimit, setWashLimit] = useState(initialBootstrap?.limits.wash ?? 1)
  const [playLimit, setPlayLimit] = useState(initialBootstrap?.limits.play ?? 3)
  const [ready, setReady] = useState(!!initialBootstrap)

  // 批量发星 / 扣回
  const [awardIds, setAwardIds] = useState<string[] | null>(null)
  const [awardStars, setAwardStars] = useState(3)
  const [awardMode, setAwardMode] = useState<'add' | 'sub'>('add')
  const [awardNote, setAwardNote] = useState('')

  // 新增班级成员
  const [newName, setNewName] = useState('')
  const [newAvatar, setNewAvatar] = useState('🐱')
  const [newAccount, setNewAccount] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [newInitPet, setNewInitPet] = useState(false)

  // 编辑班级成员弹窗
  const [editTarget, setEditTarget] = useState<TeacherFamily | null>(null)
  const [editName, setEditName] = useState('')
  const [editAvatar, setEditAvatar] = useState('🐱')
  const [editAccount, setEditAccount] = useState('')
  const [editPassword, setEditPassword] = useState('')

  // 移除确认弹窗
  const [deleteTarget, setDeleteTarget] = useState<TeacherFamily | null>(null)

  // 新增行为项
  const [newHabitIcon, setNewHabitIcon] = useState('📖')
  const [newHabitLabel, setNewHabitLabel] = useState('')
  const [newHabitStars, setNewHabitStars] = useState(2)
  const [newHabitMax, setNewHabitMax] = useState(1)

  const boot = useQuery<BootstrapData>({
    queryKey: ['bootstrap'],
    queryFn: () => fetchJson('/api/bootstrap'),
    initialData: initialBootstrap,
  })
  const overview = useQuery<TeacherOverview>({
    queryKey: ['teacher-overview'],
    queryFn: () => fetchJson('/api/teacher/overview'),
    initialData: initialOverview,
  })

  useEffect(() => {
    if (!boot.data || ready) return
    setClassroomNameInput(boot.data.classroom.name)
    setVoice(boot.data.voice)
    setFeedLimit(boot.data.limits.feed)
    setWashLimit(boot.data.limits.wash)
    setPlayLimit(boot.data.limits.play)
    setReady(true)
  }, [boot.data, ready])

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ['teacher-overview'] })
    qc.invalidateQueries({ queryKey: ['bootstrap'] })
    qc.invalidateQueries({ queryKey: ['classmates'] })
    qc.invalidateQueries({ queryKey: ['child'] })
    qc.invalidateQueries({ queryKey: ['report'] })
  }

  const saveSettings = useMutation({
    mutationFn: () =>
      fetchJson<{ ok: boolean }>('/api/teacher/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          classroomName: classroomNameInput.trim() || undefined,
          voice,
          feedLimit,
          washLimit,
          playLimit,
        }),
      }),
    onSuccess: () => {
      refreshAll()
      router.refresh()
      setToast('班级信息与设置保存好啦')
    },
    onError: () => setToast('保存失败，请检查班级名称（1~20 字）与次数范围'),
  })

  const award = useMutation({
    mutationFn: (input: { childIds: string[]; stars: number; note: string }) =>
      fetchJson<{ ok: boolean; count?: number }>('/api/teacher/stars', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      }),
    onSuccess: (res, vars) => {
      setToast(
        vars.stars > 0
          ? `已给 ${res.count ?? vars.childIds.length} 位成员发好星星啦`
          : `已为 ${res.count ?? vars.childIds.length} 位成员扣回星星`,
      )
      setAwardNote('')
      refreshAll()
    },
    onError: () => setToast('操作失败，请重试'),
  })

  const createMember = useMutation({
    mutationFn: (input: {
      name: string
      avatar: string
      account: string
      password: string
      initPet: boolean
    }) =>
      fetchJson<{ ok: boolean; family?: { code: string; name: string } }>('/api/teacher/families', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      }),
    onSuccess: (res) => {
      setNewName('')
      setNewAccount('')
      setNewPassword('')
      setToast(`成员已添加：${res.family?.name ?? ''}（账号 ${res.family?.code ?? ''}）`)
      refreshAll()
    },
    onError: () => setToast('添加失败：请检查账号是否已被占用（3~32 位字母/数字）且密码至少 4 位'),
  })

  const updateMember = useMutation({
    mutationFn: (input: {
      id: string
      name: string
      avatar: string
      account: string
      password: string
    }) =>
      fetchJson<{ ok: boolean }>(`/api/teacher/families/${input.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: input.name,
          avatar: input.avatar,
          account: input.account,
          password: input.password || undefined,
        }),
      }),
    onSuccess: (_res, vars) => {
      setEditTarget(null)
      setEditPassword('')
      setToast(vars.password ? '成员信息与新密码已保存（旧设备已自动下线）' : '成员信息已保存')
      refreshAll()
    },
    onError: () => setToast('保存失败：请检查账号格式/是否重复，密码至少 4 位'),
  })

  const deleteMember = useMutation({
    mutationFn: (familyId: string) =>
      fetchJson<{ ok: boolean }>(`/api/teacher/families/${familyId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      setDeleteTarget(null)
      setToast('班级成员已移除')
      refreshAll()
    },
    onError: () => {
      setDeleteTarget(null)
      setToast('移除失败，请重试')
    },
  })

  const saveHabit = useMutation({
    mutationFn: (input: { id: string; label: string; icon: string; stars: number; maxPerDay: number }) =>
      fetchJson<{ ok: boolean }>(`/api/teacher/habits/${input.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: input.label,
          icon: input.icon,
          stars: input.stars,
          maxPerDay: input.maxPerDay,
        }),
      }),
    onSuccess: () => {
      setToast('行为项保存好啦')
      refreshAll()
    },
    onError: () => setToast('行为项保存失败，请检查填写'),
  })

  const addHabit = useMutation({
    mutationFn: (input: { label: string; icon: string; stars: number; maxPerDay: number }) =>
      fetchJson<{ ok: boolean }>('/api/teacher/habits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      setNewHabitLabel('')
      setToast('新行为项已添加，全班立即生效')
      refreshAll()
    },
    onError: () => setToast('添加失败，请检查名称与数值'),
  })

  const removeHabit = useMutation({
    mutationFn: (id: string) =>
      fetchJson<{ ok: boolean }>(`/api/teacher/habits/${id}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      setToast('行为项已删除')
      refreshAll()
    },
    onError: () => setToast('删除失败（至少保留 1 个行为项）'),
  })

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2800)
    return () => window.clearTimeout(timer)
  }, [toast])

  const classroomName =
    overview.data?.classroom.name ?? boot.data?.classroom.name ?? '我的班级'
  const teacherName = boot.data?.session.name ?? '老师'
  const children = overview.data?.children ?? []
  const families = overview.data?.families ?? []
  const habitsList = overview.data?.habits ?? []
  const recentAwards = overview.data?.recentAwards ?? []
  const unchecked = children.filter((c) => overview.data?.uncheckedIds.includes(c.id))
  const effectiveAwardIds =
    awardIds === null
      ? children[0]
        ? [children[0].id]
        : []
      : awardIds.filter((id) => children.some((c) => c.id === id))
  const allAwardSelected = children.length > 0 && effectiveAwardIds.length === children.length

  const toggleAwardChild = (id: string) => {
    setAwardIds((prev) => {
      const base = prev ?? effectiveAwardIds
      if (base.includes(id)) return base.filter((x) => x !== id)
      return [...base, id]
    })
  }

  const openEditMember = (f: TeacherFamily) => {
    setEditTarget(f)
    setEditName(f.childName ?? f.name)
    setEditAvatar(f.childAvatar ?? '🐱')
    setEditAccount(f.code)
    setEditPassword('')
  }

  const openReport = (childId: string) => {
    rememberChild(childId)
    router.push('/report')
  }

  return (
    <div className="page">
      <header className="topbar">
        <Link href="/" className="ghost-btn small" style={{ textDecoration: 'none' }}>
          返回
        </Link>
        <div className="page-title">{classroomName}</div>
        <span className="class-badge">{teacherName}</span>
      </header>

      {toast && <div key={toast} className="bubble">{toast}</div>}

      <div className="teacher-tabs">
        <button
          type="button"
          className={`teacher-tab ${tab === 'overview' ? 'on' : ''}`}
          onClick={() => setTab('overview')}
        >
          📊 班级与发星
        </button>
        <button
          type="button"
          className={`teacher-tab ${tab === 'members' ? 'on' : ''}`}
          onClick={() => setTab('members')}
        >
          👧 班级成员
        </button>
        <button
          type="button"
          className={`teacher-tab ${tab === 'settings' ? 'on' : ''}`}
          onClick={() => setTab('settings')}
        >
          ⚙️ 习惯与设置
        </button>
      </div>

      {tab === 'overview' && (
        <>
          <div className="panel">
            <h2>{classroomName} · 近 7 天星星（{overview.data?.classWeekStars ?? 0} ⭐）</h2>
            {overview.isLoading && <div className="empty">正在统计班级数据…</div>}
            {overview.isError && <div className="empty">班级数据加载失败，刷新试试</div>}
            {!overview.isLoading && children.length === 0 && (
              <div className="empty">还没有领养宠物的成员，可去「班级成员」添加</div>
            )}
            {children.map((c, index) => (
              <div className="row" key={c.id}>
                <span className="row-label">
                  {index + 1}. {c.avatar} {c.name}
                  <span className="muted small" style={{ marginLeft: 6 }}>
                    {STAGE_META[c.stage]?.label}
                  </span>
                </span>
                <span className="muted small">
                  近 7 天 {c.weekStars} ⭐ · 今天 {c.checkedHabits.length}/{habitsList.length} 项
                </span>
                <button className="ghost-btn tiny" onClick={() => openReport(c.id)}>
                  周报
                </button>
              </div>
            ))}
          </div>

          <div className="panel">
            <h2>今天还没打卡（{unchecked.length}）</h2>
            {unchecked.length === 0 ? (
              <div className="empty">都打卡啦，真棒！</div>
            ) : (
              unchecked.map((c) => (
                <div className="row" key={c.id}>
                  <span className="row-label">
                    {c.avatar} {c.name}
                  </span>
                  <button className="ghost-btn tiny" onClick={() => openReport(c.id)}>
                    看周报
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="panel">
            <h2>批量发星 / 扣回</h2>
            <p className="note">奖励线下好行为，或误发后扣回（余额最低扣到 0）。</p>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6, justifyContent: 'flex-start' }}>
              <button
                type="button"
                className={`ghost-btn tiny ${allAwardSelected ? 'on' : ''}`}
                onClick={() => setAwardIds(allAwardSelected ? [] : children.map((c) => c.id))}
              >
                {allAwardSelected ? '清空选择' : '全班全选'}
              </button>
              {children.map((c) => {
                const on = effectiveAwardIds.includes(c.id)
                return (
                  <button
                    type="button"
                    key={c.id}
                    className={`ghost-btn tiny ${on ? 'on' : ''}`}
                    onClick={() => toggleAwardChild(c.id)}
                  >
                    {on ? '✔ ' : ''}
                    {c.avatar} {c.name}
                  </button>
                )
              })}
            </div>
            <div className="row" style={{ gap: 6 }}>
              <button
                type="button"
                className={`ghost-btn tiny ${awardMode === 'add' ? 'on' : ''}`}
                onClick={() => setAwardMode('add')}
              >
                ＋ 奖励
              </button>
              <button
                type="button"
                className={`ghost-btn tiny ${awardMode === 'sub' ? 'on' : ''}`}
                onClick={() => setAwardMode('sub')}
              >
                － 扣回
              </button>
              <span className="muted small" style={{ marginLeft: 'auto' }}>
                已选 {effectiveAwardIds.length} 人 · 每人
              </span>
              <input
                className="inline-input"
                style={{ width: 60 }}
                type="number"
                min={1}
                max={100}
                value={awardStars}
                onChange={(e) => setAwardStars(Number(e.target.value))}
              />
              <span className="muted small">星</span>
            </div>
            <div className="row">
              <input
                className="inline-input"
                style={{ flex: 1, textAlign: 'left' }}
                placeholder={awardMode === 'add' ? '原因（如：主动帮忙）' : '扣回原因（如：发错撤销）'}
                maxLength={20}
                value={awardNote}
                onChange={(e) => setAwardNote(e.target.value)}
              />
              <button
                className="primary-btn slim"
                disabled={
                  award.isPending ||
                  effectiveAwardIds.length === 0 ||
                  !Number.isFinite(awardStars) ||
                  awardStars < 1 ||
                  awardStars > 100
                }
                onClick={() =>
                  award.mutate({
                    childIds: effectiveAwardIds,
                    stars: awardMode === 'add' ? awardStars : -awardStars,
                    note: awardNote.trim(),
                  })
                }
              >
                {award.isPending ? '处理中…' : awardMode === 'add' ? '发星星' : '扣回'}
              </button>
            </div>
          </div>

          <div className="panel">
            <h2>最近发星记录</h2>
            {recentAwards.length === 0 ? (
              <div className="empty">还没有老师发星记录</div>
            ) : (
              recentAwards.map((log) => (
                <div className="row" key={log.id}>
                  <span className="row-label">
                    {log.childAvatar} {log.childName}
                    <span className="muted small" style={{ marginLeft: 6 }}>
                      {log.reason}
                    </span>
                  </span>
                  <span
                    className="muted small"
                    style={{ fontWeight: 800, color: log.delta > 0 ? '#b47318' : '#c84b30' }}
                  >
                    {log.delta > 0 ? `+${log.delta}` : log.delta} ⭐
                  </span>
                  {log.delta > 0 && (
                    <button
                      type="button"
                      className="ghost-btn tiny"
                      disabled={award.isPending}
                      onClick={() =>
                        award.mutate({
                          childIds: [log.childId],
                          stars: -log.delta,
                          note: '撤销误发',
                        })
                      }
                    >
                      撤回
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </>
      )}

      {tab === 'members' && (
        <>
          <div className="panel">
            <h2>新增班级成员（{classroomName}）</h2>
            <p className="note">创建后家长/小朋友直接用「账号 + 密码」登录，自动进入{classroomName}。</p>
            <div className="row">
              <span className="row-label">成员姓名与头像</span>
              <select
                className="inline-input"
                style={{ width: 56, padding: '6px 4px' }}
                value={newAvatar}
                onChange={(e) => setNewAvatar(e.target.value)}
              >
                {AVATAR_CHOICES.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
              <input
                className="inline-input"
                style={{ width: 120, textAlign: 'left' }}
                placeholder="如：乐乐"
                maxLength={12}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>
            <div className="row">
              <span className="row-label">登录账号（可选）</span>
              <input
                className="inline-input"
                style={{ width: 184, textAlign: 'left' }}
                placeholder="如 lele 或手机号（留空自动生成）"
                maxLength={32}
                value={newAccount}
                onChange={(e) =>
                  setNewAccount(e.target.value.toLowerCase().replace(/[^a-z0-9_@.-]/g, ''))
                }
              />
            </div>
            <div className="row">
              <span className="row-label">初始密码</span>
              <input
                className="inline-input"
                style={{ width: 184, textAlign: 'left' }}
                placeholder="至少 4 位字母或数字"
                maxLength={64}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <div className="row">
              <span className="row-label">初始宠物</span>
              <button
                type="button"
                className="ghost-btn tiny"
                onClick={() => setNewInitPet((v) => !v)}
              >
                {newInitPet ? '直接分配雪灵兽' : '首次登录自选宠物'}
              </button>
            </div>
            <button
              type="button"
              className="primary-btn"
              style={{ width: '100%', marginTop: 10 }}
              disabled={createMember.isPending || !newName.trim() || newPassword.length < 4}
              onClick={() =>
                createMember.mutate({
                  name: newName.trim(),
                  avatar: newAvatar,
                  account: newAccount.trim(),
                  password: newPassword,
                  initPet: newInitPet,
                })
              }
            >
              {createMember.isPending ? '添加中…' : '添加成员'}
            </button>
          </div>

          <div className="panel">
            <h2>{classroomName}成员列表（{families.length}）</h2>
            {families.length === 0 ? (
              <div className="empty">还没有班级成员，先在上方添加一位吧</div>
            ) : (
              families.map((f) => {
                const kid = children.find((c) => c.familyId === f.id)
                return (
                  <div className="row" key={f.id}>
                    <span className="row-label">
                      {f.childAvatar ?? '🥚'} <b>{f.childName ?? f.name}</b>
                      <span className="muted small" style={{ marginLeft: 6 }}>
                        账号：{f.code}
                      </span>
                      <span className="muted small" style={{ marginLeft: 6 }}>
                        {kid ? `· ⭐ ${kid.stars}` : '· 待领养'}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="ghost-btn tiny"
                      onClick={() => openEditMember(f)}
                    >
                      编辑/改密
                    </button>
                    <button
                      type="button"
                      className="ghost-btn tiny"
                      style={{ color: '#c84b30' }}
                      onClick={() => setDeleteTarget(f)}
                    >
                      移除
                    </button>
                  </div>
                )
              })
            )}
          </div>
        </>
      )}

      {tab === 'settings' && (
        <>
          <div className="panel">
            <h2>行为项配置（{habitsList.length}）</h2>
            <p className="note">修改、新增或删除后立即对全班生效；每天次数由行为项自己限制。</p>
            {habitsList.map((h) => (
              <HabitRow
                key={h.id}
                habit={h}
                canDelete={habitsList.length > 1}
                saving={saveHabit.isPending && saveHabit.variables?.id === h.id}
                deleting={removeHabit.isPending && removeHabit.variables === h.id}
                onSave={(input) => saveHabit.mutate(input)}
                onDelete={(id) => removeHabit.mutate(id)}
              />
            ))}

            <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px dashed var(--line-strong)' }}>
              <div className="muted small" style={{ marginBottom: 6, fontWeight: 700 }}>
                新增班级行为项
              </div>
              <div className="row" style={{ flexWrap: 'wrap', justifyContent: 'flex-start', gap: 5, borderBottom: 0 }}>
                <input
                  className="inline-input"
                  style={{ width: 42, padding: '6px 4px' }}
                  value={newHabitIcon}
                  maxLength={4}
                  onChange={(e) => setNewHabitIcon(e.target.value)}
                />
                <input
                  className="inline-input"
                  style={{ width: 96, padding: '6px 6px', textAlign: 'left' }}
                  placeholder="如：绘本阅读"
                  maxLength={12}
                  value={newHabitLabel}
                  onChange={(e) => setNewHabitLabel(e.target.value)}
                />
                <input
                  className="inline-input"
                  style={{ width: 42, padding: '6px 4px' }}
                  type="number"
                  min={1}
                  max={10}
                  value={newHabitStars}
                  onChange={(e) => setNewHabitStars(Number(e.target.value))}
                />
                <span className="muted small">星</span>
                <input
                  className="inline-input"
                  style={{ width: 42, padding: '6px 4px' }}
                  type="number"
                  min={1}
                  max={10}
                  value={newHabitMax}
                  onChange={(e) => setNewHabitMax(Number(e.target.value))}
                />
                <span className="muted small">次/天</span>
                <button
                  type="button"
                  className="primary-btn slim"
                  style={{ marginLeft: 'auto' }}
                  disabled={addHabit.isPending || !newHabitLabel.trim() || !newHabitIcon.trim()}
                  onClick={() =>
                    addHabit.mutate({
                      icon: newHabitIcon.trim(),
                      label: newHabitLabel.trim(),
                      stars: newHabitStars,
                      maxPerDay: newHabitMax,
                    })
                  }
                >
                  {addHabit.isPending ? '添加中…' : '添加'}
                </button>
              </div>
            </div>
          </div>

          <div className="panel">
            <h2>班级名称、照顾次数与语音</h2>
            <div className="row">
              <span className="row-label">🏫 班级名称</span>
              <input
                className="inline-input"
                style={{ width: 156, textAlign: 'left' }}
                placeholder="如：大一阳光班"
                maxLength={20}
                value={classroomNameInput}
                onChange={(e) => setClassroomNameInput(e.target.value)}
              />
            </div>
            <div className="row">
              <span className="row-label">🍖 喂食</span>
              <input
                className="inline-input"
                type="number"
                min={0}
                max={20}
                value={feedLimit}
                onChange={(e) => setFeedLimit(Number(e.target.value))}
              />
              <span className="muted small">次/天</span>
            </div>
            <div className="row">
              <span className="row-label">🛁 洗澡</span>
              <input
                className="inline-input"
                type="number"
                min={0}
                max={10}
                value={washLimit}
                onChange={(e) => setWashLimit(Number(e.target.value))}
              />
              <span className="muted small">次/天</span>
            </div>
            <div className="row">
              <span className="row-label">⚽ 玩耍</span>
              <input
                className="inline-input"
                type="number"
                min={0}
                max={20}
                value={playLimit}
                onChange={(e) => setPlayLimit(Number(e.target.value))}
              />
              <span className="muted small">次/天</span>
            </div>
            <p className="note">设为 0 表示当天不能做这个动作。</p>
            <div className="row">
              <span className="row-label">宠物语音</span>
              <button className="ghost-btn small" onClick={() => setVoice((v) => !v)}>
                {voice ? '开' : '关'}
              </button>
            </div>
            <button
              className="primary-btn"
              style={{ width: '100%', marginTop: 10 }}
              disabled={saveSettings.isPending || !classroomNameInput.trim()}
              onClick={() => saveSettings.mutate()}
            >
              {saveSettings.isPending ? '保存中…' : '保存班级与设置'}
            </button>
          </div>

          <div className="panel">
            <h2>老师账号安全 · 修改密码</h2>
            <p className="note">修改当前老师账号（{teacherName}）的登录密码，至少 4 位。</p>
            <PasswordForm submitLabel="修改老师密码" onSuccess={(m) => setToast(m)} />
          </div>
        </>
      )}

      {editTarget && (
        <Portal>
          <div className="scrim celebrate" onClick={() => setEditTarget(null)}>
            <div className="level-card" style={{ textAlign: 'left' }} onClick={(e) => e.stopPropagation()}>
              <div className="level-title" style={{ textAlign: 'center', marginTop: 0 }}>
                编辑班级成员
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                <span className="row-label">头像与姓名</span>
                <select
                  className="inline-input"
                  style={{ width: 54, padding: '6px 4px' }}
                  value={editAvatar}
                  onChange={(e) => setEditAvatar(e.target.value)}
                >
                  {!AVATAR_CHOICES.includes(editAvatar) && (
                    <option value={editAvatar}>{editAvatar}</option>
                  )}
                  {AVATAR_CHOICES.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
                <input
                  className="inline-input"
                  style={{ width: 116, textAlign: 'left' }}
                  maxLength={12}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </div>
              <div className="row">
                <span className="row-label">登录账号</span>
                <input
                  className="inline-input"
                  style={{ width: 176, textAlign: 'left' }}
                  maxLength={32}
                  value={editAccount}
                  onChange={(e) =>
                    setEditAccount(e.target.value.toLowerCase().replace(/[^a-z0-9_@.-]/g, ''))
                  }
                />
              </div>
              <div className="row" style={{ borderBottom: 0 }}>
                <span className="row-label">重置密码</span>
                <input
                  className="inline-input"
                  style={{ width: 176, textAlign: 'left' }}
                  placeholder="留空则不修改密码"
                  maxLength={64}
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                />
              </div>
              <p className="note" style={{ marginTop: 4 }}>
                若填写新密码（至少 4 位），保存后旧设备登录会自动失效。
              </p>
              <button
                type="button"
                className="primary-btn"
                style={{ width: '100%', marginTop: 14 }}
                disabled={
                  updateMember.isPending ||
                  !editName.trim() ||
                  editAccount.trim().length < 3 ||
                  (editPassword.length > 0 && editPassword.length < 4)
                }
                onClick={() =>
                  updateMember.mutate({
                    id: editTarget.id,
                    name: editName.trim(),
                    avatar: editAvatar,
                    account: editAccount.trim(),
                    password: editPassword,
                  })
                }
              >
                {updateMember.isPending ? '保存中…' : '保存修改'}
              </button>
              <button
                type="button"
                className="ghost-btn"
                style={{ width: '100%', marginTop: 8 }}
                disabled={updateMember.isPending}
                onClick={() => setEditTarget(null)}
              >
                取消
              </button>
            </div>
          </div>
        </Portal>
      )}

      {deleteTarget && (
        <Portal>
          <div className="scrim celebrate" onClick={() => setDeleteTarget(null)}>
            <div className="level-card" onClick={(e) => e.stopPropagation()}>
              <div className="level-emoji">⚠️</div>
              <div className="level-title">移除班级成员？</div>
              <div className="level-desc">
                将从{classroomName}删除成员 <b>{deleteTarget.childName ?? deleteTarget.name}</b>（账号{' '}
                <b>{deleteTarget.code}</b>）的全部数据，此操作不可恢复。
              </div>
              <button
                type="button"
                className="primary-btn"
                style={{ width: '100%', marginTop: 16, background: '#d9534f', boxShadow: 'none' }}
                disabled={deleteMember.isPending}
                onClick={() => deleteMember.mutate(deleteTarget.id)}
              >
                {deleteMember.isPending ? '移除中…' : '确认移除'}
              </button>
              <button
                type="button"
                className="ghost-btn"
                style={{ width: '100%', marginTop: 8 }}
                disabled={deleteMember.isPending}
                onClick={() => setDeleteTarget(null)}
              >
                取消
              </button>
            </div>
          </div>
        </Portal>
      )}
    </div>
  )
}

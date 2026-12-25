'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { BootstrapData } from '@/types/api'
import type { Habit } from '@/types'
import type { TeacherFamily, TeacherOverview } from '@/server/teacher'
import { STAGE_META } from '@/data/personalities'
import { fetchJson, rememberChild } from '@/lib/client'
import { PasswordForm } from './PasswordForm'
import { Modal } from './Portal'

type Tab = 'overview' | 'members' | 'settings'

const AVATAR_CHOICES = ['🐣', '🐱', '🐶', '🐰', '🐻', '🐼', '🦊', '🐸', '🦁', '🦄']
const HABIT_ICON_PRESETS = ['📖', '🎨', '🧘‍♀️', '🏃‍♀️', '🙋‍♀️', '🍎', '🧹', '🎵']
const QUICK_STAR_AMOUNTS = [1, 2, 3, 5]
const QUICK_AWARD_NOTES = ['主动帮忙', '安静午睡', '认真听讲', '礼貌问好']

interface StarsApiResponse {
  ok: boolean
  error?: string
  count?: number
  changed?: number
  undone?: { ledgerId: string; delta: number; partial: boolean }
}

class StarsApiError extends Error {
  code: string
  constructor(code: string) {
    super(code)
    this.code = code
  }
}

async function postTeacherStars(payload: Record<string, unknown>): Promise<StarsApiResponse> {
  const res = await fetch('/api/teacher/stars', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = (await res.json().catch(() => null)) as StarsApiResponse | null
  if (!res.ok || !data?.ok) {
    throw new StarsApiError(data?.error ?? `http-${res.status}`)
  }
  return data
}

function formatShortTime(ms: number) {
  const d = new Date(ms)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${mm}-${dd} ${hh}:${mi}`
}

function HabitRow({
  habit,
  canDelete,
  onSave,
  onRequestDelete,
  saving,
  deleting,
}: {
  habit: Habit
  canDelete: boolean
  onSave: (input: { id: string; label: string; icon: string; stars: number; maxPerDay: number }) => void
  onRequestDelete: (habit: Habit) => void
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

  const dirty =
    icon.trim() !== habit.icon ||
    label.trim() !== habit.label ||
    stars !== habit.stars ||
    maxPerDay !== habit.maxPerDay

  return (
    <div className={`habit-edit ${dirty ? 'dirty' : ''}`}>
      <div className="he-line">
        <input
          aria-label="行为图标"
          className="inline-input icon-input"
          value={icon}
          maxLength={16}
          onChange={(e) => setIcon(e.target.value)}
        />
        <input
          aria-label="行为名称"
          className="inline-input label-input"
          value={label}
          maxLength={12}
          placeholder="习惯名称（1~12字）"
          onChange={(e) => setLabel(e.target.value)}
        />
      </div>
      <div className="he-line">
        <input
          aria-label="每次星星数"
          className="inline-input num-input"
          type="number"
          min={1}
          max={10}
          value={stars}
          onChange={(e) => setStars(Number(e.target.value))}
        />
        <span className="muted small">星</span>
        <input
          aria-label="每天最多次数"
          className="inline-input num-input"
          type="number"
          min={1}
          max={10}
          value={maxPerDay}
          onChange={(e) => setMaxPerDay(Number(e.target.value))}
        />
        <span className="muted small">次/天</span>
        {dirty && <span className="he-dirty-tip">未保存</span>}
        <div className="he-actions">
          <button
            type="button"
            className={dirty ? 'primary-btn slim' : 'ghost-btn tiny'}
            style={dirty ? { padding: '6px 12px', fontSize: 12.5 } : undefined}
            disabled={saving || deleting || !label.trim() || !icon.trim()}
            onClick={() =>
              onSave({
                id: habit.id,
                label: label.trim(),
                icon: icon.trim(),
                stars,
                maxPerDay,
              })
            }
          >
            {saving ? '…' : '保存'}
          </button>
          {canDelete && (
            <button
              type="button"
              className="ghost-btn tiny"
              style={{ color: '#c84b30' }}
              disabled={saving || deleting}
              onClick={() => onRequestDelete(habit)}
            >
              删
            </button>
          )}
        </div>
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

  // 批量发星 / 扣回：初始为空选择，避免悄悄把排名第 1 的小朋友连带选上
  const [awardIds, setAwardIds] = useState<string[]>([])
  const [awardStars, setAwardStars] = useState(3)
  const [awardMode, setAwardMode] = useState<'add' | 'sub'>('add')
  const [awardNote, setAwardNote] = useState('')
  const [studentQuery, setStudentQuery] = useState('')

  // 新增班级成员 & 筛选
  const [newName, setNewName] = useState('')
  const [newAvatar, setNewAvatar] = useState('🐱')
  const [newAccount, setNewAccount] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [newInitPet, setNewInitPet] = useState(false)
  const [lastCreated, setLastCreated] = useState<{
    name: string
    code: string
    password: string
  } | null>(null)
  const [memberQuery, setMemberQuery] = useState('')
  const [memberFilter, setMemberFilter] = useState<'all' | 'unadopted'>('all')

  // 编辑班级成员弹窗
  const [editTarget, setEditTarget] = useState<TeacherFamily | null>(null)
  const [editName, setEditName] = useState('')
  const [editAvatar, setEditAvatar] = useState('🐱')
  const [editAccount, setEditAccount] = useState('')
  const [editPassword, setEditPassword] = useState('')

  // 二次确认弹窗：移除成员 / 删除行为项
  const [deleteTarget, setDeleteTarget] = useState<TeacherFamily | null>(null)
  const [deleteHabitTarget, setDeleteHabitTarget] = useState<Habit | null>(null)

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

  const copyText = async (text: string, okMsg: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setToast(okMsg)
    } catch {
      setToast('浏览器不支持自动复制，请直接长按账号文字复制')
    }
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
      postTeacherStars(input),
    onSuccess: (res, vars) => {
      const affected = res.changed ?? res.count ?? vars.childIds.length
      setToast(
        vars.stars > 0
          ? `已给 ${affected} 位成员发好星星啦`
          : `已为 ${affected} 位成员扣回星星`,
      )
      setAwardNote('')
      setAwardIds([])
      refreshAll()
    },
    onError: (err) => {
      if (err instanceof StarsApiError && err.code === 'zero-balance') {
        setToast('所选成员当前星星余额都是 0，没有可扣回的星星')
        return
      }
      setToast('操作失败，请重试')
    },
  })

  const undoAward = useMutation({
    mutationFn: (undoLedgerId: string) => postTeacherStars({ undoLedgerId }),
    onSuccess: (res) => {
      if (res.undone?.partial) {
        setToast(`已撤回（小朋友花掉了一部分，实际扣回 ${Math.abs(res.undone.delta)} 星）`)
      } else {
        setToast('这笔发星已撤回')
      }
      refreshAll()
    },
    onError: (err) => {
      if (err instanceof StarsApiError) {
        if (err.code === 'already-undone') {
          setToast('这一笔已经撤回过啦，不会重复扣星')
          refreshAll()
          return
        }
        if (err.code === 'zero-balance') {
          setToast('小朋友当前星星余额为 0，无法再扣回')
          return
        }
      }
      setToast('撤回失败，请重试')
    },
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
    onSuccess: (res, vars) => {
      const createdCode = res.family?.code ?? vars.account
      const createdName = res.family?.name ?? vars.name
      setLastCreated({ name: createdName, code: createdCode, password: vars.password })
      setNewName('')
      setNewAccount('')
      setNewPassword('')
      setToast(`成员已添加：${createdName}（账号 ${createdCode}）`)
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
    onError: () => setToast('添加失败，请检查图标、名称与数值'),
  })

  const removeHabit = useMutation({
    mutationFn: (id: string) =>
      fetchJson<{ ok: boolean }>(`/api/teacher/habits/${id}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      setDeleteHabitTarget(null)
      setToast('行为项已删除')
      refreshAll()
    },
    onError: () => {
      setDeleteHabitTarget(null)
      setToast('删除失败（至少保留 1 个行为项）')
    },
  })

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 3000)
    return () => window.clearTimeout(timer)
  }, [toast])

  const classroomName =
    overview.data?.classroom.name ?? boot.data?.classroom.name ?? '我的班级'
  const teacherName = boot.data?.session.name ?? '老师'
  const children = overview.data?.children ?? []
  const families = overview.data?.families ?? []
  const habitsList = overview.data?.habits ?? []
  const recentAwards = overview.data?.recentAwards ?? []
  const uncheckedSet = useMemo(
    () => new Set(overview.data?.uncheckedIds ?? []),
    [overview.data?.uncheckedIds],
  )
  const unchecked = useMemo(
    () => children.filter((c) => uncheckedSet.has(c.id)),
    [children, uncheckedSet],
  )
  const checkedIds = useMemo(
    () => children.filter((c) => !uncheckedSet.has(c.id)).map((c) => c.id),
    [children, uncheckedSet],
  )

  // 发星候选按姓名固定排序，避免每次发完星名次变化导致按钮跳位
  const stableChildren = useMemo(
    () => [...children].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')),
    [children],
  )
  const normalizedStudentQ = studentQuery.trim().toLowerCase()
  const filteredAwardChildren = useMemo(
    () =>
      normalizedStudentQ
        ? stableChildren.filter(
            (c) =>
              c.name.toLowerCase().includes(normalizedStudentQ) ||
              c.familyCode.toLowerCase().includes(normalizedStudentQ),
          )
        : stableChildren,
    [stableChildren, normalizedStudentQ],
  )
  const filteredRankChildren = useMemo(
    () =>
      normalizedStudentQ
        ? children.filter(
            (c) =>
              c.name.toLowerCase().includes(normalizedStudentQ) ||
              c.familyCode.toLowerCase().includes(normalizedStudentQ),
          )
        : children,
    [children, normalizedStudentQ],
  )

  const effectiveAwardIds = useMemo(
    () => awardIds.filter((id) => children.some((c) => c.id === id)),
    [awardIds, children],
  )
  const allAwardSelected = children.length > 0 && effectiveAwardIds.length === children.length

  const toggleAwardChild = (id: string) => {
    setAwardIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const normalizedMemberQ = memberQuery.trim().toLowerCase()
  const unadoptedCount = useMemo(
    () => families.filter((f) => !f.childId).length,
    [families],
  )
  const filteredFamilies = useMemo(
    () =>
      families.filter((f) => {
        if (memberFilter === 'unadopted' && f.childId) return false
        if (!normalizedMemberQ) return true
        const displayName = (f.childName ?? f.name).toLowerCase()
        return (
          displayName.includes(normalizedMemberQ) ||
          f.code.toLowerCase().includes(normalizedMemberQ)
        )
      }),
    [families, memberFilter, normalizedMemberQ],
  )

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

      {toast && (
        <div key={toast} className="bubble" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      <div className="teacher-tabs" role="tablist" aria-label="教师管理分栏">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'overview'}
          className={`teacher-tab ${tab === 'overview' ? 'on' : ''}`}
          onClick={() => setTab('overview')}
        >
          📊 发星与班级
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'members'}
          className={`teacher-tab ${tab === 'members' ? 'on' : ''}`}
          onClick={() => setTab('members')}
        >
          👧 班级成员
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'settings'}
          className={`teacher-tab ${tab === 'settings' ? 'on' : ''}`}
          onClick={() => setTab('settings')}
        >
          ⚙️ 习惯与设置
        </button>
      </div>

      {tab === 'overview' && (
        <>
          <div className="panel">
            <h2>批量发星 / 扣回</h2>
            <p className="note" style={{ marginTop: 0, marginBottom: 8 }}>
              先点选小朋友（可多选），再发星或扣回；名单按姓名固定排列不跳位。
            </p>

            {children.length > 6 && (
              <input
                type="search"
                aria-label="按姓名或账号筛选学生"
                className="search-input"
                placeholder="🔍 搜索小朋友姓名或账号…"
                value={studentQuery}
                onChange={(e) => setStudentQuery(e.target.value)}
              />
            )}

            <div className="chip-row">
              <button
                type="button"
                className={`ghost-btn tiny ${allAwardSelected ? 'on' : ''}`}
                onClick={() => setAwardIds(allAwardSelected ? [] : children.map((c) => c.id))}
              >
                {allAwardSelected ? '清空选择' : `全班全选 (${children.length})`}
              </button>
              {checkedIds.length > 0 && (
                <button
                  type="button"
                  className="ghost-btn tiny"
                  onClick={() => setAwardIds(checkedIds)}
                >
                  今日已打卡 ({checkedIds.length})
                </button>
              )}
              {unchecked.length > 0 && (
                <button
                  type="button"
                  className="ghost-btn tiny"
                  onClick={() => setAwardIds(unchecked.map((c) => c.id))}
                >
                  今日未打卡 ({unchecked.length})
                </button>
              )}
              {effectiveAwardIds.length > 0 && !allAwardSelected && (
                <button
                  type="button"
                  className="ghost-btn tiny"
                  onClick={() => setAwardIds([])}
                >
                  清空 ({effectiveAwardIds.length})
                </button>
              )}
            </div>

            {children.length === 0 ? (
              <div className="empty">还没有领养宠物的成员，可去「班级成员」添加</div>
            ) : (
              <div className="award-pick">
                <div className="chip-row" style={{ padding: 0 }}>
                  {filteredAwardChildren.map((c) => {
                    const on = effectiveAwardIds.includes(c.id)
                    return (
                      <button
                        type="button"
                        key={c.id}
                        className={`ghost-btn tiny chip ${on ? 'on' : ''}`}
                        onClick={() => toggleAwardChild(c.id)}
                      >
                        {on ? '✔ ' : ''}
                        {c.avatar} {c.name}
                      </button>
                    )
                  })}
                  {filteredAwardChildren.length === 0 && (
                    <span className="muted small">没有匹配「{studentQuery}」的成员</span>
                  )}
                </div>
              </div>
            )}

            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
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
              {QUICK_STAR_AMOUNTS.map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`ghost-btn tiny ${awardStars === n ? 'on' : ''}`}
                  onClick={() => setAwardStars(n)}
                >
                  {awardMode === 'add' ? `+${n}` : `-${n}`}
                </button>
              ))}
              <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 4 }}>
                <input
                  aria-label="每人星星数"
                  className="inline-input"
                  style={{ width: 58, padding: '6px 6px' }}
                  type="number"
                  min={1}
                  max={100}
                  value={awardStars}
                  onChange={(e) => setAwardStars(Number(e.target.value))}
                />
                <span className="muted small">星</span>
              </div>
            </div>

            {awardMode === 'add' && (
              <div className="chip-row" style={{ paddingTop: 6, paddingBottom: 2 }}>
                {QUICK_AWARD_NOTES.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={`ghost-btn tiny ${awardNote === preset ? 'on' : ''}`}
                    onClick={() => setAwardNote(awardNote === preset ? '' : preset)}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            )}

            <div className="row">
              <input
                aria-label="发星或扣回原因"
                className="inline-input"
                style={{ flex: 1, width: 'auto', textAlign: 'left' }}
                placeholder={awardMode === 'add' ? '原因（如：主动帮忙）' : '扣回原因（如：发错撤销）'}
                maxLength={20}
                value={awardNote}
                onChange={(e) => setAwardNote(e.target.value)}
              />
              <button
                type="button"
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
                {award.isPending
                  ? '处理中…'
                  : effectiveAwardIds.length === 0
                    ? '先选成员'
                    : awardMode === 'add'
                      ? `发给 ${effectiveAwardIds.length} 人`
                      : `扣回 ${effectiveAwardIds.length} 人`}
              </button>
            </div>
          </div>

          <div className="panel">
            <h2>最近发星记录</h2>
            {recentAwards.length === 0 ? (
              <div className="empty">还没有老师发星记录</div>
            ) : (
              recentAwards.map((log) => {
                const isUndoingThis = undoAward.isPending && undoAward.variables === log.id
                return (
                  <div className="row" key={log.id}>
                    <span className="row-label">
                      {log.childAvatar} {log.childName}
                      <span className="muted small" style={{ marginLeft: 6 }}>
                        {log.reason}
                      </span>
                      <span className="award-time">{formatShortTime(log.at)}</span>
                    </span>
                    <span
                      className="muted small"
                      style={{
                        flexShrink: 0,
                        fontWeight: 800,
                        color: log.delta > 0 ? '#b47318' : '#c84b30',
                        textDecoration: log.undone ? 'line-through' : undefined,
                      }}
                    >
                      {log.delta > 0 ? `+${log.delta}` : log.delta} ⭐
                    </span>
                    {log.delta > 0 && !log.isUndo && (
                      <button
                        type="button"
                        className="ghost-btn tiny"
                        disabled={log.undone || undoAward.isPending}
                        style={log.undone ? { opacity: 0.55 } : undefined}
                        onClick={() => !log.undone && undoAward.mutate(log.id)}
                      >
                        {log.undone ? '已撤回' : isUndoingThis ? '撤回中…' : '撤回'}
                      </button>
                    )}
                  </div>
                )
              })
            )}
          </div>

          <div className="panel">
            <h2>今天还没打卡（{unchecked.length}）</h2>
            {unchecked.length === 0 ? (
              <div className="empty">全班今天都打卡啦，真棒！</div>
            ) : (
              unchecked.map((c) => (
                <div className="row" key={c.id}>
                  <span className="row-label">
                    {c.avatar} {c.name}
                  </span>
                  <button type="button" className="ghost-btn tiny" onClick={() => openReport(c.id)}>
                    看周报
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="panel">
            <h2>
              {classroomName} · 近 7 天星星（{overview.data?.classWeekStars ?? 0} ⭐）
            </h2>
            {overview.isLoading && <div className="empty">正在统计班级数据…</div>}
            {overview.isError && <div className="empty">班级数据加载失败，刷新试试</div>}
            {!overview.isLoading && filteredRankChildren.length === 0 && (
              <div className="empty">
                {normalizedStudentQ ? `没有找到「${studentQuery}」` : '还没有领养宠物的成员'}
              </div>
            )}
            {filteredRankChildren.map((c, index) => (
              <div className="row" key={c.id}>
                <span className="row-label">
                  {index + 1}. {c.avatar} {c.name}
                  <span className="muted small" style={{ marginLeft: 6 }}>
                    {STAGE_META[c.stage]?.label}
                  </span>
                </span>
                <span className="muted small" style={{ flexShrink: 0 }}>
                  7天 {c.weekStars}⭐ · 今日 {c.checkedHabits.length}/{habitsList.length}
                </span>
                <button type="button" className="ghost-btn tiny" onClick={() => openReport(c.id)}>
                  周报
                </button>
              </div>
            ))}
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
                aria-label="成员头像"
                className="inline-input"
                style={{ width: 60, padding: '6px 4px' }}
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
                aria-label="成员姓名"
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
                aria-label="登录账号"
                className="inline-input"
                style={{ width: 184, textAlign: 'left' }}
                placeholder="如 lele（留空自动生成）"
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
                aria-label="初始密码"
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

            {lastCreated && (
              <div className="created-card selectable">
                <div>
                  ✅ 已创建 <b>{lastCreated.name}</b> · 账号{' '}
                  <code className="account-code selectable">{lastCreated.code}</code> · 初始密码{' '}
                  <code className="account-code selectable">{lastCreated.password}</code>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button
                    type="button"
                    className="ghost-btn tiny"
                    onClick={() =>
                      copyText(
                        `【小星星宠物 · ${classroomName}】\n小朋友：${lastCreated.name}\n登录账号：${lastCreated.code}\n初始密码：${lastCreated.password}`,
                        '已复制登录信息，可直接粘贴发给家长',
                      )
                    }
                  >
                    📋 复制账号密码发给家长
                  </button>
                  <button
                    type="button"
                    className="ghost-btn tiny"
                    onClick={() => setLastCreated(null)}
                  >
                    收起
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="panel">
            <h2>
              {classroomName}成员列表（{families.length}）
            </h2>

            {families.length > 0 && (
              <>
                <input
                  type="search"
                  aria-label="搜索成员姓名或账号"
                  className="search-input"
                  placeholder="🔍 搜索成员姓名或登录账号…"
                  value={memberQuery}
                  onChange={(e) => setMemberQuery(e.target.value)}
                />
                {unadoptedCount > 0 && (
                  <div className="chip-row">
                    <button
                      type="button"
                      className={`ghost-btn tiny ${memberFilter === 'all' ? 'on' : ''}`}
                      onClick={() => setMemberFilter('all')}
                    >
                      全部 ({families.length})
                    </button>
                    <button
                      type="button"
                      className={`ghost-btn tiny ${memberFilter === 'unadopted' ? 'on' : ''}`}
                      onClick={() => setMemberFilter('unadopted')}
                    >
                      🥚 待领养 ({unadoptedCount})
                    </button>
                  </div>
                )}
              </>
            )}

            {families.length === 0 ? (
              <div className="empty">还没有班级成员，先在上方添加一位吧</div>
            ) : filteredFamilies.length === 0 ? (
              <div className="empty">没有匹配的班级成员</div>
            ) : (
              filteredFamilies.map((f) => {
                const kid = children.find((c) => c.familyId === f.id)
                return (
                  <div className="row member-row" key={f.id}>
                    <span className="row-label">
                      {f.childAvatar ?? '🥚'} <b>{f.childName ?? f.name}</b>{' '}
                      <code className="account-code selectable">{f.code}</code>
                      <span className="muted small" style={{ marginLeft: 6 }}>
                        {kid ? `⭐ ${kid.stars}` : '· 待领养'}
                      </span>
                    </span>
                    <div style={{ display: 'flex', gap: 4, marginLeft: 'auto' }}>
                      <button
                        type="button"
                        className="ghost-btn tiny"
                        onClick={() => copyText(f.code, `已复制账号：${f.code}`)}
                      >
                        复制
                      </button>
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
            <p className="note">修改后点该行「保存」立即对全班生效；支持组合 Emoji 图标。</p>
            {habitsList.map((h) => (
              <HabitRow
                key={h.id}
                habit={h}
                canDelete={habitsList.length > 1}
                saving={saveHabit.isPending && saveHabit.variables?.id === h.id}
                deleting={removeHabit.isPending && removeHabit.variables === h.id}
                onSave={(input) => saveHabit.mutate(input)}
                onRequestDelete={(target) => setDeleteHabitTarget(target)}
              />
            ))}

            <div style={{ marginTop: 12, paddingTop: 10 }}>
              <div className="muted small" style={{ marginBottom: 6, fontWeight: 700 }}>
                新增班级行为项（点图标可快速选用）
              </div>
              <div className="chip-row" style={{ paddingTop: 0 }}>
                {HABIT_ICON_PRESETS.map((ico) => (
                  <button
                    key={ico}
                    type="button"
                    className={`ghost-btn tiny ${newHabitIcon === ico ? 'on' : ''}`}
                    onClick={() => setNewHabitIcon(ico)}
                  >
                    {ico}
                  </button>
                ))}
              </div>
              <div className="habit-edit" style={{ borderBottom: 0, paddingBottom: 2 }}>
                <div className="he-line">
                  <input
                    aria-label="新行为图标"
                    className="inline-input icon-input"
                    value={newHabitIcon}
                    maxLength={16}
                    onChange={(e) => setNewHabitIcon(e.target.value)}
                  />
                  <input
                    aria-label="新行为名称"
                    className="inline-input label-input"
                    placeholder="如：绘本阅读"
                    maxLength={12}
                    value={newHabitLabel}
                    onChange={(e) => setNewHabitLabel(e.target.value)}
                  />
                </div>
                <div className="he-line">
                  <input
                    aria-label="新行为星星数"
                    className="inline-input num-input"
                    type="number"
                    min={1}
                    max={10}
                    value={newHabitStars}
                    onChange={(e) => setNewHabitStars(Number(e.target.value))}
                  />
                  <span className="muted small">星</span>
                  <input
                    aria-label="新行为每天次数"
                    className="inline-input num-input"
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
          </div>

          <div className="panel">
            <h2>班级名称、照顾次数与语音</h2>
            <div className="row">
              <span className="row-label">🏫 班级名称</span>
              <input
                aria-label="班级名称"
                className="inline-input"
                style={{ width: 164, textAlign: 'left' }}
                placeholder="如：大一阳光班"
                maxLength={20}
                value={classroomNameInput}
                onChange={(e) => setClassroomNameInput(e.target.value)}
              />
            </div>
            <div className="row">
              <span className="row-label">🍖 喂食</span>
              <input
                aria-label="每日喂食上限"
                className="inline-input"
                style={{ width: 76 }}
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
                aria-label="每日洗澡上限"
                className="inline-input"
                style={{ width: 76 }}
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
                aria-label="每日玩耍上限"
                className="inline-input"
                style={{ width: 76 }}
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
              <button type="button" className="ghost-btn small" onClick={() => setVoice((v) => !v)}>
                {voice ? '开' : '关'}
              </button>
            </div>
            <button
              type="button"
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
        <Modal
          label="编辑班级成员"
          onClose={() => !updateMember.isPending && setEditTarget(null)}
        >
          <div className="level-card" style={{ textAlign: 'left' }}>
            <div className="level-title" style={{ textAlign: 'center', marginTop: 0 }}>
              编辑班级成员
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <span className="row-label">头像与姓名</span>
              <select
                aria-label="修改成员头像"
                className="inline-input"
                style={{ width: 58, padding: '6px 4px' }}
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
                aria-label="修改成员姓名"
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
                aria-label="修改登录账号"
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
                aria-label="重置密码"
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
        </Modal>
      )}

      {deleteTarget && (
        <Modal
          label="确认移除班级成员"
          onClose={() => !deleteMember.isPending && setDeleteTarget(null)}
        >
          <div className="level-card">
            <div className="level-emoji">⚠️</div>
            <div className="level-title">移除班级成员？</div>
            <div className="level-desc">
              将从{classroomName}删除成员 <b>{deleteTarget.childName ?? deleteTarget.name}</b>
              （账号 <code className="account-code">{deleteTarget.code}</code>
              ）的全部数据，此操作不可恢复。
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
        </Modal>
      )}

      {deleteHabitTarget && (
        <Modal
          label="确认删除行为项"
          onClose={() => !removeHabit.isPending && setDeleteHabitTarget(null)}
        >
          <div className="level-card">
            <div className="level-emoji">{deleteHabitTarget.icon}</div>
            <div className="level-title">删除「{deleteHabitTarget.label}」？</div>
            <div className="level-desc">
              删除后全班小朋友的打卡面板将不再显示这一项（之前已经获得的星星不会扣掉）。
            </div>
            <button
              type="button"
              className="primary-btn"
              style={{ width: '100%', marginTop: 16, background: '#d9534f', boxShadow: 'none' }}
              disabled={removeHabit.isPending}
              onClick={() => removeHabit.mutate(deleteHabitTarget.id)}
            >
              {removeHabit.isPending ? '删除中…' : '确认删除'}
            </button>
            <button
              type="button"
              className="ghost-btn"
              style={{ width: '100%', marginTop: 8 }}
              disabled={removeHabit.isPending}
              onClick={() => setDeleteHabitTarget(null)}
            >
              取消
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

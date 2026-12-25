'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { modelById } from '@/data/pets'
import { formForStage } from '@/data/evolutions'
import {
  careGrowthBonus,
  GROWTH_PLAY,
  GROWTH_WASH,
  growthFromFood,
  growthGoal,
  petVitality,
  SWITCH_MIN_STAGE,
  TRICKS,
} from '@/data/growth'
import { PERSONALITY_META, STAGE_META } from '@/data/personalities'
import { itemById, SHOP } from '@/data/items'
import { pickLine } from '@/data/lines'
import { isSoundMuted, sfx, subscribeSoundMuted } from '@/lib/sfx'
import { speak, stopSpeech, toggleLocalMute } from '@/lib/speech'
import type { ActionResult, BootstrapData, ChildState, SessionInfo } from '@/types/api'
import type { PetCue } from '@/pet/types'
import { fetchJson } from '@/lib/client'
import { useActiveChild } from '@/lib/useActiveChild'
import { PasswordForm } from './PasswordForm'
import { Modal } from './Portal'
import { Room } from './Room'

const GltfPet = dynamic(() => import('@/pet/GltfPet').then((m) => m.GltfPet), {
  ssr: false,
  loading: () => (
    <div className="pet-stage">
      <div className="pet-placeholder loading">
        <span className="egg">🥚</span>
        <span className="hint">正在醒来…</span>
      </div>
    </div>
  ),
})

/** 打卡后多少毫秒内可以「误触撤回」（服务端允许 60 秒，前端只给 5 秒醒目入口） */
const UNDO_WINDOW_MS = 5_000

function reasonText(reason?: string) {
  switch (reason) {
    case 'empty':
      return '这个食物没有啦'
    case 'tired':
      return '太累了，先休息一下或吃点东西'
    case 'hungry':
      return '肚子太饿啦，先喂点吃的再玩吧'
    case 'habit-full':
      return '这一项今天做够啦'
    case 'bad-model':
      return '这个模型还不能用'
    case 'daily-limit':
      return '今天的次数用完了'
    case 'no-toy':
      return '没有玩具啦，去商店买一个'
    case 'spent':
      return '星星已经花掉啦，这次撤回不了'
    case 'no-checkin':
      return '已经过了撤回时间啦'
    default:
      return '操作没有成功'
  }
}

type ActionFeedback =
  | { kind: 'feed'; gain: number }
  | { kind: 'wash' }
  | { kind: 'play'; gain: number }
  | { kind: 'checkin'; x: number; y: number; stars: number; habitId: string; label: string }
  | { kind: 'undo' }
  | { kind: 'silent' }

export function GameApp({
  session,
  initialBootstrap,
  initialChild,
}: {
  session: SessionInfo
  initialBootstrap?: BootstrapData
  initialChild?: ChildState | null
}) {
  const router = useRouter()
  const qc = useQueryClient()
  const { boot, activeId, children: kids, selectChild } = useActiveChild(initialBootstrap)
  const [cue, setCue] = useState<PetCue | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [foodOpen, setFoodOpen] = useState(false)
  const [toyOpen, setToyOpen] = useState(false)
  const [guide, setGuide] = useState<'food' | 'toy' | null>(null)
  const [washConfirm, setWashConfirm] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [dismissedStage, setDismissedStage] = useState<number | null>(null)
  const [bursts, setBursts] = useState<{ id: number; x: number; y: number; n: number }[]>([])
  const [undo, setUndo] = useState<{ habitId: string; label: string; nonce: number } | null>(null)
  // 老师在首页查看学生时默认只读，防止投屏/巡检时误花学生星星
  const isTeacher = session.role === 'teacher'
  const [teacherUnlocked, setTeacherUnlocked] = useState(false)
  const muted = useSyncExternalStore(subscribeSoundMuted, isSoundMuted, () => false)

  const childQ = useQuery<{ ok: boolean; child: ChildState }>({
    queryKey: ['child', activeId],
    queryFn: () => fetchJson(`/api/children/${activeId}`),
    enabled: !!activeId,
    initialData:
      initialChild && activeId === initialChild.id ? { ok: true, child: initialChild } : undefined,
    refetchInterval: 90_000,
    refetchOnWindowFocus: true,
  })

  const child = childQ.data?.child ?? null
  const voiceRef = useRef(true)
  voiceRef.current = child?.voice !== false

  const fire = useCallback((name: PetCue['name']) => setCue({ name, nonce: Date.now() }), [])

  const sayLine = useCallback(
    (kind: Parameters<typeof pickLine>[0], suffix = '', voice = voiceRef.current) => {
      const text = pickLine(kind)
      setToast(`${text}${suffix}`)
      speak(text, voice)
    },
    [],
  )

  /** 受阻提示：萌声 + 气泡 + 朗读，给还不识字的小朋友听 */
  const blockedHint = useCallback((text: string) => {
    sfx.nope()
    setToast(text)
    speak(text, voiceRef.current)
  }, [])

  /** 只同步首页摘要缓存，不再每次动作都整包重拉 /api/bootstrap */
  const patchBootstrap = useCallback(
    (c: ChildState) => {
      qc.setQueryData<BootstrapData>(['bootstrap'], (old) =>
        old
          ? {
              ...old,
              children: old.children.map((s) =>
                s.id === c.id
                  ? {
                      ...s,
                      stars: c.stars,
                      growth: c.pet.growth,
                      stage: c.stage,
                      hunger: c.pet.hunger,
                      mood: c.pet.mood,
                      clean: c.pet.clean,
                      energy: c.pet.energy,
                    }
                  : s,
              ),
            }
          : old,
      )
    },
    [qc],
  )

  const act = useMutation({
    mutationFn: ({ body }: { body: Record<string, unknown>; feedback?: ActionFeedback }) =>
      fetchJson<ActionResult>(`/api/children/${activeId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    onMutate: async (vars) => {
      // 弱网跟手感：打卡立即乐观更新星星与完成态，失败自动回滚
      if (vars.feedback?.kind !== 'checkin' || !activeId) return {}
      const { habitId, x, y, stars } = vars.feedback
      const key = ['child', activeId] as const
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<{ ok: boolean; child: ChildState }>(key)
      if (prev?.child) {
        qc.setQueryData(key, {
          ok: true,
          child: {
            ...prev.child,
            stars: prev.child.stars + stars,
            checkinsToday: [...prev.child.checkinsToday, { habitId, stars, at: Date.now() }],
          },
        })
      }
      const id = Date.now() + Math.random()
      setBursts((list) => [...list, { id, x, y, n: stars }])
      window.setTimeout(() => setBursts((list) => list.filter((b) => b.id !== id)), 900)
      sfx.star()
      fire('checkin')
      return { prev, key }
    },
    onSuccess: (res, vars, ctx) => {
      if (res.child) {
        qc.setQueryData(['child', activeId], { ok: true, child: res.child })
        patchBootstrap(res.child)
      } else if (!res.ok && ctx?.prev && ctx?.key) {
        qc.setQueryData(ctx.key, ctx.prev)
      }
      if (!res.ok) {
        blockedHint(reasonText(res.reason))
        return
      }
      const voice = res.child?.voice ?? child?.voice !== false
      const fb = vars.feedback
      if (!fb || fb.kind === 'silent') return
      if (fb.kind === 'checkin') {
        setUndo({ habitId: fb.habitId, label: fb.label, nonce: Date.now() })
        speak(pickLine('checkin'), voice)
        return
      }
      if (fb.kind === 'undo') {
        setUndo(null)
        sfx.tap()
        setToast('已撤回这次打卡，星星收回啦')
        return
      }
      const bonus = res.bonusGrowth ?? 0
      const bonusText = bonus > 0 ? `（状态好 +${bonus}✨）` : ''
      const gain =
        res.gain ??
        (fb.kind === 'feed'
          ? fb.gain
          : fb.kind === 'wash'
            ? GROWTH_WASH
            : fb.kind === 'play'
              ? fb.gain
              : 0)
      if (res.levelUp) {
        // 升级时跳过普通照顾语音与音效，交给升级演出（避免两段语音/琶音撞车）
        setToast(`成长 +${gain + bonus} · 宠物长大啦！`)
        return
      }
      if (fb.kind === 'feed') {
        fire('feed')
        sfx.eat()
        sayLine('feed', ` · 成长 +${gain + bonus}${bonusText}`, voice)
      } else if (fb.kind === 'wash') {
        fire('wash')
        sfx.clean()
        sayLine('wash', ` · 成长 +${gain + bonus}${bonusText}`, voice)
      } else if (fb.kind === 'play') {
        fire('play')
        sfx.play()
        sayLine('play', ` · 成长 +${gain + bonus}${bonusText}`, voice)
      }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev && ctx?.key) qc.setQueryData(ctx.key, ctx.prev)
      sfx.nope()
      setToast('网络错误，请重试')
    },
  })

  useEffect(() => {
    setDismissedStage(null)
    setFoodOpen(false)
    setToyOpen(false)
    setGuide(null)
    setWashConfirm(false)
    setUndo(null)
    setTeacherUnlocked(false)
  }, [activeId])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 3200)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (!undo) return
    const timer = window.setTimeout(() => setUndo(null), UNDO_WINDOW_MS)
    return () => window.clearTimeout(timer)
  }, [undo])

  // 离开首页时停掉还没播完的语音，避免切页后旧台词继续外放
  useEffect(() => () => stopSpeech(), [])

  const daily = child?.dailyActions ?? { feed: 0, wash: 0, play: 0 }
  const limits = child?.limits ?? { feed: 5, wash: 1, play: 3 }
  const starsToday = child?.checkinsToday.reduce((n, c) => n + c.stars, 0) ?? 0
  const classroomName = child?.classroomName ?? boot.data?.classroom.name ?? '我的班级'

  const childStage = child?.stage
  const childSeen = child?.pet.seenStage
  const childVoice = child?.voice
  useEffect(() => {
    if (childStage == null || childSeen == null || childStage <= childSeen) return
    // 稍等一下再放升级演出，让喂食动画/气泡先落地，3D 进化动作 + 号角 + 语音同时出场
    const timer = window.setTimeout(() => {
      fire('levelup')
      sfx.levelup()
      speak(pickLine('levelup'), childVoice)
    }, 350)
    return () => window.clearTimeout(timer)
  }, [childStage, childSeen, childVoice, fire])

  const stage = child?.stage ?? 0
  const model = child ? modelById(formForStage(child.modelId, stage)) : null
  const prevModel = child ? modelById(formForStage(child.modelId, Math.max(0, stage - 1))) : null
  const evolved = !!child && !!prevModel && prevModel.id !== model?.id
  const goal = growthGoal(stage)
  const growth = child?.pet.growth ?? 0
  const showLevelUp =
    !!child && child.stage > Math.max(child.pet.seenStage, dismissedStage ?? 0)
  const unlockedDecor = useMemo(() => SHOP.filter((i) => i.minStage === stage), [stage])

  const guardTeacher = () => {
    if (!isTeacher || teacherUnlocked) return false
    sfx.nope()
    setToast('👁️ 教师巡检只读保护中，先点上方「解锁代操作」')
    return true
  }

  const run = (body: Record<string, unknown>, feedback: ActionFeedback = { kind: 'silent' }) => {
    if (!activeId || act.isPending) return
    act.mutate({ body, feedback })
  }

  const tapPet = useCallback(() => {
    // 摸摸只是本地互动：动画/音效/说话，不写服务器
    fire('TapBody')
    sfx.tap()
    sayLine('tap')
  }, [fire, sayLine])

  const feed = (itemId: string) => {
    const gain = growthFromFood(itemById(itemId)?.effect?.hunger ?? 0)
    setFoodOpen(false)
    run({ type: 'feed', itemId }, { kind: 'feed', gain })
  }

  const openFood = () => {
    if (guardTeacher()) return
    if (feedBlocked) {
      blockedHint('今天喂食次数用完啦，明天再喂吧')
      return
    }
    if (feedNoFood) {
      blockedHint('背包里没有吃的啦，去商店买一点吧')
      setGuide('food')
      return
    }
    setToyOpen(false)
    setFoodOpen(true)
  }

  const doWash = () => {
    setWashConfirm(false)
    run({ type: 'wash' }, { kind: 'wash' })
  }

  const wash = () => {
    if (guardTeacher()) return
    if (washBlocked) {
      blockedHint('今天已经洗过香喷喷的澡啦，明天再洗吧')
      return
    }
    if ((child?.pet.clean ?? 0) >= 98) {
      // 防止随手一点浪费当天（默认仅 1 次）的洗澡机会
      setWashConfirm(true)
      return
    }
    doWash()
  }

  const openToys = () => {
    if (guardTeacher()) return
    if (playBlocked) {
      blockedHint('今天玩够啦，明天再一起玩吧')
      return
    }
    if (playNoToys) {
      blockedHint('没有玩具啦，去商店买一个吧')
      setGuide('toy')
      return
    }
    if (playHungry) {
      blockedHint('肚子太饿啦，先喂点吃的再玩吧')
      return
    }
    if (playTired) {
      blockedHint('太累了，先休息一下或吃点东西吧')
      return
    }
    setFoodOpen(false)
    setToyOpen(true)
  }

  const playWithToy = (itemId: string) => {
    const item = itemById(itemId)
    setToyOpen(false)
    run({ type: 'play', itemId }, { kind: 'play', gain: item?.growth ?? GROWTH_PLAY })
  }

  const trick = (t: (typeof TRICKS)[number]) => {
    // 把戏只是本地动画/音效，不写服务器
    fire(t.id)
    if (t.id === 'spin') sfx.spin()
    else sfx.highfive()
    sayLine(t.id === 'spin' ? 'spin' : 'highfive')
  }

  const checkin = (
    habit: { id: string; label: string; stars: number },
    e: React.MouseEvent<HTMLButtonElement>,
  ) => {
    if (!child || act.isPending) return
    if (guardTeacher()) return
    const rect = e.currentTarget.getBoundingClientRect()
    run(
      { type: 'checkin', habitId: habit.id },
      {
        kind: 'checkin',
        x: rect.left + rect.width / 2,
        y: rect.top,
        stars: habit.stars,
        habitId: habit.id,
        label: habit.label,
      },
    )
  }

  const undoCheckin = () => {
    if (!undo || act.isPending) return
    if (guardTeacher()) return
    run({ type: 'undoCheckin', habitId: undo.habitId }, { kind: 'undo' })
  }

  const closeLevelUp = () => {
    if (!child) return
    setDismissedStage(child.stage)
    act.mutate({ body: { type: 'seenStage', stage: child.stage }, feedback: { kind: 'silent' } })
  }

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' })
    router.replace('/login')
    router.refresh()
  }

  const foods = useMemo(() => {
    if (!child) return []
    return Object.entries(child.inventory)
      .map(([id, n]) => ({ item: itemById(id), n }))
      .filter((x) => x.item?.kind === 'food' && x.n > 0)
  }, [child])

  const toys = useMemo(() => {
    if (!child) return []
    return Object.entries(child.inventory)
      .map(([id, n]) => ({ item: itemById(id), n }))
      .filter((x) => x.item?.kind === 'toy' && x.n > 0)
  }, [child])

  const checkinsByHabit = useMemo(() => {
    const map = new Map<string, number>()
    if (!child) return map
    for (const c of child.checkinsToday) {
      map.set(c.habitId, (map.get(c.habitId) ?? 0) + 1)
    }
    return map
  }, [child])

  const feedBlocked = daily.feed >= limits.feed
  const feedFull = (child?.pet.hunger ?? 0) >= 96
  const feedNoFood = foods.length === 0
  // 吃饱也可以加餐：只加成长值，饱食度封顶，不浪费每天的次数
  const feedStuck = feedBlocked || feedNoFood
  const feedLabel = feedBlocked ? '次数用完' : feedNoFood ? '没食物' : feedFull ? '加餐' : '喂它'

  const washBlocked = daily.wash >= limits.wash
  const washLabel = washBlocked ? '次数用完' : '洗澡'

  const playBlocked = daily.play >= limits.play
  const playNoToys = toys.length === 0
  const playTired = (child?.pet.energy ?? 100) < 15
  const playHungry = (child?.pet.hunger ?? 100) < 15
  const playStuck = playBlocked || playNoToys || playTired || playHungry
  const playLabel = playBlocked
    ? '次数用完'
    : playNoToys
      ? '无玩具'
      : playHungry
        ? '太饿了'
        : playTired
          ? '太累了'
          : '玩耍'

  const vitality = child ? petVitality(child.pet) : 'normal'
  const hasCareBonus = child ? careGrowthBonus(child.pet) > 0 : false
  const persona = child ? PERSONALITY_META[child.pet.personality] : null

  const stageMoodBadge = useMemo(() => {
    if (!child) return null
    const p = child.pet
    if (p.hunger < 30) return { cls: 'warn', text: '💭 🍖 肚子饿啦' }
    if (p.clean < 30) return { cls: 'warn', text: '🫧 身上脏啦，想洗澡' }
    if (p.energy < 20) return { cls: 'warn', text: '💤 有点困，歇会儿吧' }
    if (p.mood < 35) return { cls: 'warn', text: '💧 想和你一起玩' }
    if (hasCareBonus) return { cls: 'good', text: '✨ 状态超棒 · 成长+1' }
    return null
  }, [child, hasCareBonus])

  const hint = useMemo(() => {
    if (!child) return '正在加载…'
    const p = child.pet
    if (p.hunger < 30) return '肚子咕咕叫，快喂点好吃的吧…'
    if (p.clean < 30) return '身上痒痒的，洗个香喷喷的澡吧…'
    if (p.energy < 20) return '困得睁不开眼了，休息一会或吃点东西就好啦…'
    if (p.mood < 35) return '有点孤单，陪它玩一会儿吧…'
    if (hasCareBonus) return '又开心又干净，现在照顾成长值额外 +1！'
    if (p.mood > 80) return '今天好开心！'
    return '在等你回来～'
  }, [child, hasCareBonus])

  if (boot.isLoading) {
    return (
      <div className="page home">
        <header className="topbar">
          <div className="skeleton skeleton-chip" />
          <div className="skeleton skeleton-chip sm" />
        </header>
        <div className="skeleton skeleton-bubble" />
        <div className="stage-wrap">
          <Room placed={[]} />
          <div className="pet-placeholder loading">
            <span className="egg">🥚</span>
            <span className="hint">正在打开小星星宠物…</span>
          </div>
        </div>
        <div className="actions" aria-hidden>
          <div className="skeleton skeleton-action" />
          <div className="skeleton skeleton-action" />
          <div className="skeleton skeleton-action" />
        </div>
        <div className="tricks" aria-hidden>
          <div className="skeleton skeleton-trick" />
          <div className="skeleton skeleton-trick" />
          <div className="skeleton skeleton-growth" />
        </div>
        <div className="skeleton skeleton-panel" />
      </div>
    )
  }

  const accountModal = accountOpen && (
    <Modal variant="sheet" label="账号与密码" onClose={() => setAccountOpen(false)}>
      <div className="sheet">
        <div className="sheet-title">
          账号与密码 · {session.name}（{classroomName}）
        </div>
        <PasswordForm
          onSuccess={(m) => {
            setToast(m)
            setAccountOpen(false)
          }}
        />
        <div
          style={{
            display: 'flex',
            gap: 8,
            marginTop: 12,
            paddingTop: 12,
            borderTop: '1px dashed var(--line-strong)',
          }}
        >
          <button
            type="button"
            className="ghost-btn"
            style={{ flex: 1, color: '#c84b30' }}
            onClick={logout}
          >
            🚪 退出当前账号
          </button>
          <button
            type="button"
            className="ghost-btn"
            style={{ flex: 1 }}
            onClick={() => setAccountOpen(false)}
          >
            返回
          </button>
        </div>
      </div>
    </Modal>
  )

  if (boot.data && boot.data.children.length === 0) {
    return (
      <div className="page home">
        <header className="topbar">
          <div className="page-title">小星星宠物</div>
          <span className="class-badge">{classroomName}</span>
        </header>
        <div className="bubble">欢迎来到{classroomName}，{session.name}</div>
        <div className="panel" style={{ textAlign: 'center', padding: '28px 18px' }}>
          <div style={{ fontSize: 64 }}>🥚</div>
          <h2 style={{ marginTop: 8 }}>还没有领养小宠物</h2>
          <p className="note" style={{ fontSize: 13 }}>
            {session.role === 'parent'
              ? '先挑选一只喜欢的幼年体宠物，开始打卡拿星星吧'
              : '班级还没有成员，请先去「教师管理」添加班级成员'}
          </p>
          {session.role === 'parent' ? (
            <Link
              href="/adopt"
              className="primary-btn"
              style={{ display: 'block', marginTop: 18, textAlign: 'center', textDecoration: 'none' }}
            >
              🐣 领养一只
            </Link>
          ) : (
            <Link
              href="/teacher"
              className="primary-btn"
              style={{ display: 'block', marginTop: 18, textAlign: 'center', textDecoration: 'none' }}
            >
              🧑‍🏫 进入教师管理
            </Link>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button className="ghost-btn" style={{ flex: 1 }} onClick={() => setAccountOpen(true)}>
            🔑 修改密码
          </button>
          <button className="ghost-btn" style={{ flex: 1 }} onClick={logout}>
            退出登录
          </button>
        </div>
        {toast && (
          <div key={toast} className="bubble">
            {toast}
          </div>
        )}
        {accountModal}
      </div>
    )
  }

  if (boot.isError || !child) {
    return (
      <div className="page home">
        <div className="bubble">打不开数据，先重新登录吧</div>
        <button className="primary-btn" style={{ marginTop: 20 }} onClick={logout}>
          重新登录
        </button>
      </div>
    )
  }

  const stats = [
    {
      key: 'hunger',
      ico: '🍖',
      label: '饱食',
      val: Math.round(child.pet.hunger),
      low: child.pet.hunger < 30,
      onClick: openFood,
    },
    {
      key: 'mood',
      ico: '😊',
      label: '心情',
      val: Math.round(child.pet.mood),
      low: child.pet.mood < 35,
      // 今天玩够了就摸摸它安慰一下；其余情况交给 openToys 说明原因（没玩具/太饿/太累）
      onClick: () => (playBlocked ? tapPet() : openToys()),
    },
    {
      key: 'clean',
      ico: '🫧',
      label: '清洁',
      val: Math.round(child.pet.clean),
      low: child.pet.clean < 30,
      onClick: wash,
    },
    {
      key: 'energy',
      ico: '⚡',
      label: '精力',
      val: Math.round(child.pet.energy),
      low: child.pet.energy < 20,
      onClick: () =>
        setToast(
          child.pet.energy < 20
            ? '休息一会儿精力会自动恢复，喂点吃的也能补精力'
            : '精力满满，可以去玩耍啦',
        ),
    },
  ]

  return (
    <div className="page home">
      <header className="topbar">
        <div className="name-chip">
          <span className="avatar">{child.avatar}</span>
          <span className="name-meta">
            <span className="name">{child.name}</span>
            <span className="cls">{classroomName}</span>
          </span>
          <span className="stage">{STAGE_META[stage].label}</span>
        </div>
        <div className="topbar-right">
          <button
            type="button"
            className={`icon-chip ${muted ? 'muted-on' : ''}`}
            title={muted ? '开启本机声音' : '本机静音'}
            aria-label={muted ? '开启本机声音' : '本机静音'}
            onClick={() => {
              const nextMuted = toggleLocalMute()
              setToast(nextMuted ? '本机已静音 🔇' : '萌宠声音已开启 🔊')
            }}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <Link
            href="/shop"
            className="star-chip"
            style={{ textDecoration: 'none' }}
            aria-label={`我的星星 ${child.stars} 颗，去商店`}
          >
            <span className="ico">⭐</span>
            <span key={child.stars} className="num pop">
              {child.stars}
            </span>
          </Link>
        </div>
      </header>

      {isTeacher && (
        <div className={`teacher-guard ${teacherUnlocked ? 'unlocked' : ''}`}>
          <span className="tg-text">
            {teacherUnlocked ? '✋ 代操作已解锁（会花学生的星星）' : '👁️ 教师巡检只读保护中'}
          </span>
          {kids.length > 1 && (
            <select
              aria-label="切换查看的学生"
              value={activeId ?? ''}
              onChange={(e) => selectChild(e.target.value)}
            >
              {kids.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.avatar} {k.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="ghost-btn tiny"
            onClick={() => setTeacherUnlocked((v) => !v)}
          >
            {teacherUnlocked ? '恢复只读' : '解锁代操作'}
          </button>
        </div>
      )}

      <div key={toast ?? 'hint'} className="bubble" role="status" aria-live="polite">
        {toast ?? hint}
      </div>

      <div className="stage-wrap">
        <Room placed={child.placed ?? []} />
        {stageMoodBadge && (
          <div className={`stage-mood ${stageMoodBadge.cls}`}>{stageMoodBadge.text}</div>
        )}
        {persona && (
          <div className="stage-persona" title={persona.blurb}>
            {persona.emoji} {persona.label}
          </div>
        )}
        {model?.kind === 'gltf' ? (
          <GltfPet
            src={model.path}
            stage={stage}
            cue={cue}
            vitality={vitality}
            idleClips={model.idleClips}
            actionClips={model.actionClips}
            rotationY={model.rotationY}
            textures={model.textures}
            onTap={tapPet}
          />
        ) : (
          <div className="pet-stage">
            <div className="pet-placeholder">
              <span className="egg">{model?.icon ?? '🥚'}</span>
              <span className="hint">{model?.name ?? '宠物'}</span>
            </div>
          </div>
        )}
      </div>

      <div className="actions">
        <button
          type="button"
          className={`action eat ${feedStuck ? 'is-blocked' : ''}`}
          aria-disabled={feedStuck}
          onClick={openFood}
        >
          <span className="ico">🍖</span>
          <span className="lbl">{feedLabel}</span>
          {!feedStuck && <span className="limit">剩 {limits.feed - daily.feed}</span>}
        </button>
        <button
          type="button"
          className={`action wash ${washBlocked ? 'is-blocked' : ''}`}
          aria-disabled={washBlocked}
          onClick={wash}
        >
          <span className="ico">🛁</span>
          <span className="lbl">{washLabel}</span>
          {!washBlocked && <span className="limit">剩 {limits.wash - daily.wash}</span>}
        </button>
        <button
          type="button"
          className={`action play ${playStuck ? 'is-blocked' : ''}`}
          aria-disabled={playStuck}
          onClick={openToys}
        >
          <span className="ico">⚽</span>
          <span className="lbl">{playLabel}</span>
          {!playStuck && <span className="limit">剩 {limits.play - daily.play}</span>}
        </button>
      </div>

      <div className="stat-pills">
        {stats.map((s) => (
          <button
            type="button"
            key={s.key}
            className={`stat-pill ${s.low ? 'low' : s.val >= 75 ? 'high' : ''}`}
            aria-label={`${s.label} ${s.val}`}
            onClick={s.onClick}
          >
            <span className="sp-top">
              <span className="sp-label">
                <span aria-hidden>{s.ico}</span>
                {s.label}
              </span>
              <b>{s.val}</b>
            </span>
            <span className="sp-bar">
              <span style={{ width: `${Math.max(4, Math.min(100, s.val))}%` }} />
            </span>
          </button>
        ))}
      </div>

      <div className="tricks">
        {TRICKS.map((t) => (
          <button key={t.id} type="button" className="trick" onClick={() => trick(t)}>
            <span className="t-ico">{t.icon}</span>
            <span className="t-label">{t.label}</span>
          </button>
        ))}

        <div className="growth">
          <span className="g-row">
            <span>{goal == null ? '已经长大啦' : `成长值 ${growth} / ${goal}`}</span>
            <span className="g-dots">
              {[0, 1, 2].map((i) => (
                <i key={i} className={i <= stage ? 'on' : ''} />
              ))}
            </span>
          </span>
          <span className="g-bar">
            <span style={{ width: `${goal == null ? 100 : Math.min(100, (growth / goal) * 100)}%` }} />
          </span>
        </div>
      </div>

      {stage >= SWITCH_MIN_STAGE && (
        <Link href="/pets" className="grad-banner">
          <span className="gb-ico">🎓</span>
          <span className="gb-body">
            <b>{model?.name ?? '宠物'}已经长成大朋友啦！</b>
            <span>去宠物之家收藏进回忆馆，再领养一只新伙伴</span>
          </span>
          <span className="gb-cta">去挑新宠 ›</span>
        </Link>
      )}

      <div className="panel">
        <div className="panel-head">
          <h2>今天做到了吗（已得 {starsToday} 星）</h2>
          {undo && (
            <button
              key={undo.nonce}
              type="button"
              className="undo-pill"
              onClick={undoCheckin}
              aria-label={`点错了，撤回「${undo.label}」`}
            >
              ↩ 点错了？撤回
            </button>
          )}
        </div>
        <div className="habit-grid">
          {child.habits.map((h) => {
            const count = checkinsByHabit.get(h.id) ?? 0
            const done = count >= h.maxPerDay
            return (
              <button
                key={h.id}
                type="button"
                className={`habit ${done ? 'done' : ''}`}
                disabled={done}
                onClick={(e) => checkin(h, e)}
              >
                <span className="h-ico">{h.icon}</span>
                <span className="h-label">{h.label}</span>
                <span className="h-meta">
                  {done ? (
                    '✔ 已完成'
                  ) : (
                    <>
                      +{h.stars} ⭐ <em>{count}/{h.maxPerDay}</em>
                    </>
                  )}
                </span>
                {done && <span className="h-done">✔</span>}
              </button>
            )
          })}
        </div>
      </div>

      {bursts.map((b) => (
        <div key={b.id} className="burst" style={{ position: 'fixed', left: b.x, top: b.y }}>
          +{b.n} ⭐
        </div>
      ))}

      <nav className="dock-nav" aria-label="快捷导航">
        <Link href="/shop" className="dock-item">
          <span className="d-ico">🛒</span>
          <span>商店</span>
        </Link>
        <Link href="/pets" className="dock-item">
          <span className="d-ico">🐾</span>
          <span>宠物</span>
        </Link>
        <Link href="/students" className="dock-item">
          <span className="d-ico">🏫</span>
          <span>伙伴</span>
        </Link>
        <Link href="/report" className="dock-item">
          <span className="d-ico">📊</span>
          <span>周报</span>
        </Link>
        {isTeacher && (
          <Link href="/teacher" className="dock-item accent">
            <span className="d-ico">🧑‍🏫</span>
            <span>管理</span>
          </Link>
        )}
        <button type="button" className="dock-item" onClick={() => setAccountOpen(true)}>
          <span className="d-ico">🔑</span>
          <span>账号</span>
        </button>
      </nav>

      {accountModal}

      {foodOpen && (
        <Modal variant="sheet" label="挑一样吃的" onClose={() => setFoodOpen(false)}>
          <div className="sheet">
            <div className="sheet-title">挑一样吃的</div>
            {feedFull && (
              <p className="note" style={{ textAlign: 'center', margin: '0 0 10px' }}>
                已经吃饱啦，再喂只加成长值与少量精力
              </p>
            )}
            <div className="food-grid">
              {foods.map(({ item, n }) => (
                <button
                  key={item!.id}
                  type="button"
                  className="food-card"
                  disabled={act.isPending}
                  onClick={() => feed(item!.id)}
                >
                  <span className="ico">{item!.icon}</span>
                  <span className="lbl">{item!.name}</span>
                  <span className="item-effects">
                    {!feedFull && <span className="fx-tag">饱食+{item!.effect?.hunger ?? 0}</span>}
                    <span className="fx-tag grow">
                      成长+{growthFromFood(item!.effect?.hunger ?? 0)}
                    </span>
                  </span>
                  <span className="count">×{n}</span>
                </button>
              ))}
            </div>
            <Link
              href="/shop#food"
              className="ghost-btn"
              style={{ marginTop: 12, width: '100%', textDecoration: 'none' }}
            >
              🛒 去商店再买点吃的
            </Link>
            <button
              type="button"
              className="ghost-btn"
              style={{ marginTop: 8, width: '100%' }}
              onClick={() => setFoodOpen(false)}
            >
              再想想
            </button>
          </div>
        </Modal>
      )}

      {toyOpen && (
        <Modal variant="sheet" label="挑一个玩具" onClose={() => setToyOpen(false)}>
          <div className="sheet">
            <div className="sheet-title">挑一个玩具</div>
            <div className="food-grid">
              {toys.map(({ item, n }) => (
                <button
                  key={item!.id}
                  type="button"
                  className="food-card"
                  disabled={act.isPending}
                  onClick={() => playWithToy(item!.id)}
                >
                  <span className="ico">{item!.icon}</span>
                  <span className="lbl">{item!.name}</span>
                  <span className="item-effects">
                    <span className="fx-tag mood">心情+{item!.effect?.mood ?? 0}</span>
                    <span className="fx-tag grow">成长+{item!.growth ?? GROWTH_PLAY}</span>
                  </span>
                  <span className="count">×{n}</span>
                </button>
              ))}
            </div>
            <p className="note" style={{ textAlign: 'center', marginTop: 10 }}>
              玩一次消耗 1 个玩具
            </p>
            <button
              type="button"
              className="ghost-btn"
              style={{ marginTop: 8, width: '100%' }}
              onClick={() => setToyOpen(false)}
            >
              再想想
            </button>
          </div>
        </Modal>
      )}

      {guide && (
        <Modal
          variant="sheet"
          label={guide === 'food' ? '去商店买食物' : '去商店买玩具'}
          onClose={() => setGuide(null)}
        >
          <div className="sheet">
            <div className="guide-emoji">{guide === 'food' ? '🍪' : '🧸'}</div>
            <p className="guide-text">
              {guide === 'food'
                ? '背包里没有吃的啦～用打卡得到的星星，去商店买点好吃的吧！'
                : '没有玩具啦～用星星去商店买一个，就能陪它玩啦！'}
              <br />
              <span className="muted">现在有 ⭐ {child.stars} 颗星星</span>
            </p>
            <Link
              href={guide === 'food' ? '/shop#food' : '/shop#toy'}
              className="primary-btn block"
            >
              {guide === 'food' ? '🛒 去商店买食物' : '🛒 去商店买玩具'}
            </Link>
            <button
              type="button"
              className="ghost-btn"
              style={{ marginTop: 10, width: '100%' }}
              onClick={() => setGuide(null)}
            >
              先不去
            </button>
          </div>
        </Modal>
      )}

      {washConfirm && (
        <Modal label="确认洗澡" onClose={() => setWashConfirm(false)}>
          <div className="level-card">
            <div className="level-emoji">🛁</div>
            <div className="level-title">已经香喷喷啦</div>
            <div className="level-desc">
              它现在很干净（清洁 {Math.round(child.pet.clean)}）。今天还能洗{' '}
              {Math.max(0, limits.wash - daily.wash)} 次，等它玩脏了再洗更划算哦～
            </div>
            <button
              type="button"
              className="primary-btn"
              style={{ marginTop: 16, width: '100%' }}
              onClick={() => setWashConfirm(false)}
            >
              先不洗
            </button>
            <button
              type="button"
              className="ghost-btn"
              style={{ marginTop: 8, width: '100%' }}
              onClick={doWash}
            >
              还是要洗
            </button>
          </div>
        </Modal>
      )}

      {showLevelUp && (
        <Modal label="宠物长大啦" dismissible={false} onClose={closeLevelUp}>
          <div className="level-card">
            <div className="level-emoji">🎉</div>
            <div className="level-title">宠物长大啦！</div>
            <div className="level-desc">
              {child.name} 的宠物变成了「{STAGE_META[stage].label}」
            </div>
            {evolved && (
              <div className="level-unlock evo">
                宠物进化：{prevModel?.name} → {model?.name}
              </div>
            )}
            {unlockedDecor.length > 0 && (
              <div className="level-unlock" style={{ background: '#fff4dc', color: '#9c5912' }}>
                商店解锁：{unlockedDecor.map((i) => `${i.icon} ${i.name}`).join('、')}
              </div>
            )}
            {stage >= SWITCH_MIN_STAGE && (
              <div className="level-unlock" style={{ background: '#fff4dc', color: '#9c5912' }}>
                🎓 可以毕业啦：收进回忆馆后就能领养新伙伴
              </div>
            )}
            <button
              type="button"
              className="primary-btn"
              style={{ marginTop: 18, width: '100%' }}
              onClick={closeLevelUp}
            >
              好耶
            </button>
            {unlockedDecor.length > 0 && (
              <Link
                href="/shop#decor"
                className="ghost-btn"
                style={{ marginTop: 8, width: '100%', textDecoration: 'none' }}
                onClick={closeLevelUp}
              >
                🛒 去看看新装饰
              </Link>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}

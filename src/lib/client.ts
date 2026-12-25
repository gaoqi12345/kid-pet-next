import type { BootstrapData } from '@/types/api'

export const ACTIVE_CHILD_KEY = 'kidpet-active-child'
/** 与 localStorage 同步的 Cookie：让服务端 SSR 直接命中老师当前查看的学生，避免首帧闪成第 1 位学生 */
export const ACTIVE_CHILD_COOKIE = 'kidpet_child'
const ACTIVE_CHILD_COOKIE_MAX_AGE = 60 * 60 * 24 * 180

export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json() as Promise<T>
}

function readLocal(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_CHILD_KEY)
  } catch {
    return null
  }
}

function readCookie(): string | null {
  const hit = document.cookie
    .split('; ')
    .find((part) => part.startsWith(`${ACTIVE_CHILD_COOKIE}=`))
  if (!hit) return null
  try {
    return decodeURIComponent(hit.slice(ACTIVE_CHILD_COOKIE.length + 1)) || null
  } catch {
    return null
  }
}

function writeCookie(id: string) {
  document.cookie = `${ACTIVE_CHILD_COOKIE}=${encodeURIComponent(id)}; Path=/; Max-Age=${ACTIVE_CHILD_COOKIE_MAX_AGE}; SameSite=Lax`
}

/**
 * 服务端/客户端通用：在可访问的成员列表里挑出当前查看的小朋友。
 * preferred 不在列表中（换账号、成员被移除）时回退到第一位。
 */
export function resolveActiveChildId(
  children: { id: string }[],
  preferred?: string | null,
): string | null {
  if (preferred && children.some((c) => c.id === preferred)) return preferred
  return children[0]?.id ?? null
}

export function savedChildId(children: { id: string }[]) {
  if (typeof window === 'undefined') return null
  const saved = readLocal() ?? readCookie()
  return saved && children.some((c) => c.id === saved) ? saved : null
}

export function rememberChild(id: string) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(ACTIVE_CHILD_KEY, id)
  } catch {
    // 隐私模式下 localStorage 不可写时仍保留 Cookie
  }
  writeCookie(id)
}

/** 服务端已渲染好的查询结果：客户端挂载时写回 React Query 缓存，避免跨页导航后重复请求 */
export interface SsrSeed {
  key: readonly unknown[]
  data: unknown
}

export type BootstrapWithSsr = BootstrapData & {
  activeChildId?: string | null
  ssrSeed?: SsrSeed[]
}

/** 供 Server Component 使用：把当前查看的小朋友与 SSR 查询结果随 initialBootstrap 一起下发 */
export function withSsrState(
  boot: BootstrapData,
  activeChildId: string | null,
  ssrSeed: SsrSeed[] = [],
): BootstrapWithSsr {
  return { ...boot, activeChildId, ssrSeed }
}

/** 老版本只写了 localStorage：补写 Cookie，下次 SSR 即可直接命中 */
export function syncChildCookie(id: string) {
  if (typeof window === 'undefined') return
  if (readCookie() !== id) writeCookie(id)
}

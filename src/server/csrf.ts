import { NextResponse } from 'next/server'

/**
 * 写接口同源校验（CSRF 纵深防御，配合 SameSite=Lax Cookie）。
 *
 * 规则：
 * 1. 带 Origin 头：必须与请求 Host（或 X-Forwarded-Host）一致，或在 ALLOWED_ORIGINS 白名单内；
 * 2. 无 Origin 头：浏览器给出 Sec-Fetch-Site 时，只允许 same-origin / same-site / none；
 * 3. 两者都没有（curl、服务端脚本、单元测试）：放行，由登录态/权限校验兜底。
 */
function allowedOrigins(): Set<string> {
  const raw = process.env.ALLOWED_ORIGINS ?? process.env.APP_ORIGIN ?? ''
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, '').toLowerCase())
      .filter(Boolean),
  )
}

function requestHosts(req: Request): string[] {
  const hosts: string[] = []
  const fwd = req.headers.get('x-forwarded-host')
  if (fwd) hosts.push(...fwd.split(',').map((h) => h.trim().toLowerCase()))
  const host = req.headers.get('host')
  if (host) hosts.push(host.trim().toLowerCase())
  try {
    hosts.push(new URL(req.url).host.toLowerCase())
  } catch {
    // ignore malformed url
  }
  return hosts.filter(Boolean)
}

export function isSameOriginRequest(req: Request): boolean {
  const origin = req.headers.get('origin')
  if (origin && origin !== 'null') {
    const normalized = origin.trim().replace(/\/+$/, '').toLowerCase()
    if (allowedOrigins().has(normalized)) return true
    let originHost: string
    try {
      originHost = new URL(normalized).host
    } catch {
      return false
    }
    return requestHosts(req).includes(originHost)
  }
  if (origin === 'null') return false

  const site = req.headers.get('sec-fetch-site')
  if (site) return site === 'same-origin' || site === 'same-site' || site === 'none'
  return true
}

/** 不同源时返回 403 响应；同源返回 null，调用方继续处理 */
export function rejectCrossSite(req: Request): NextResponse | null {
  if (isSameOriginRequest(req)) return null
  return NextResponse.json({ ok: false, error: 'csrf' }, { status: 403 })
}

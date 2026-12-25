import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { readSession } from '@/server/auth'
import { getBootstrapData } from '@/server/child'
import { getChildReport } from '@/server/report'
import { ACTIVE_CHILD_COOKIE, resolveActiveChildId, withSsrState } from '@/lib/client'
import { ReportClient } from '@/components/ReportClient'

export default async function ReportPage() {
  const session = await readSession()
  if (!session) redirect('/login')
  const boot = getBootstrapData(session)
  // 老师从后台点「周报」会先写 Cookie 再跳转：SSR 直接出该学生周报，不再先闪第 1 位学生
  const activeId = resolveActiveChildId(boot.children, (await cookies()).get(ACTIVE_CHILD_COOKIE)?.value)
  const initialReport = activeId ? getChildReport(session, activeId) : null
  const initialBootstrap = withSsrState(
    boot,
    activeId,
    initialReport ? [{ key: ['report', initialReport.child.id], data: initialReport }] : [],
  )
  return <ReportClient initialBootstrap={initialBootstrap} initialReport={initialReport} />
}

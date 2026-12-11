import { redirect } from 'next/navigation'
import { readSession } from '@/server/auth'
import { getBootstrapData } from '@/server/child'
import { getChildReport } from '@/server/report'
import { ReportClient } from '@/components/ReportClient'

export default async function ReportPage() {
  const session = await readSession()
  if (!session) redirect('/login')
  const initialBootstrap = getBootstrapData(session)
  const firstId = initialBootstrap.children[0]?.id
  const initialReport = firstId ? getChildReport(session, firstId) : null
  return <ReportClient initialBootstrap={initialBootstrap} initialReport={initialReport} />
}

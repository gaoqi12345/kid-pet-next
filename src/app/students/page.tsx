import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { readSession } from '@/server/auth'
import { getBootstrapData, getClassroomWall } from '@/server/child'
import { ACTIVE_CHILD_COOKIE, resolveActiveChildId, withSsrState } from '@/lib/client'
import { StudentsClient } from '@/components/StudentsClient'

export default async function StudentsPage() {
  const session = await readSession()
  if (!session) redirect('/login')
  const boot = getBootstrapData(session)
  const activeId = resolveActiveChildId(boot.children, (await cookies()).get(ACTIVE_CHILD_COOKIE)?.value)
  const initialWall = getClassroomWall(session)
  const initialBootstrap = withSsrState(boot, activeId, [{ key: ['classmates'], data: initialWall }])
  return <StudentsClient initialBootstrap={initialBootstrap} initialWall={initialWall} />
}

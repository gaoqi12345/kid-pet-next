import { redirect } from 'next/navigation'
import { readSession } from '@/server/auth'
import { getBootstrapData, getClassroomWall } from '@/server/child'
import { StudentsClient } from '@/components/StudentsClient'

export default async function StudentsPage() {
  const session = await readSession()
  if (!session) redirect('/login')
  const initialBootstrap = getBootstrapData(session)
  const initialWall = getClassroomWall(session)
  return <StudentsClient initialBootstrap={initialBootstrap} initialWall={initialWall} />
}

import { redirect } from 'next/navigation'
import { readSession } from '@/server/auth'
import { getBootstrapData } from '@/server/child'
import { StudentsClient } from '@/components/StudentsClient'

export default async function StudentsPage() {
  const session = await readSession()
  if (!session) redirect('/login')
  const initialBootstrap = getBootstrapData(session)
  return <StudentsClient initialBootstrap={initialBootstrap} />
}

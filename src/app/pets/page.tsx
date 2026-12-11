import { redirect } from 'next/navigation'
import { readSession } from '@/server/auth'
import { getBootstrapData, getChildBundle } from '@/server/child'
import { PetsClient } from '@/components/PetsClient'

export default async function PetsPage() {
  const session = await readSession()
  if (!session) redirect('/login')
  const initialBootstrap = getBootstrapData(session)
  const firstId = initialBootstrap.children[0]?.id
  const initialChild = firstId ? getChildBundle(session, firstId) : null
  return <PetsClient initialBootstrap={initialBootstrap} initialChild={initialChild} />
}

import { redirect } from 'next/navigation'
import { readSession } from '@/server/auth'
import { getBootstrapData, getChildBundle } from '@/server/child'
import { ShopClient } from '@/components/ShopClient'

export default async function ShopPage() {
  const session = await readSession()
  if (!session) redirect('/login')
  const initialBootstrap = getBootstrapData(session)
  const firstId = initialBootstrap.children[0]?.id
  const initialChild = firstId ? getChildBundle(session, firstId) : null
  return <ShopClient initialBootstrap={initialBootstrap} initialChild={initialChild} />
}

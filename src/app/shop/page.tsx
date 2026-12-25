import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { readSession } from '@/server/auth'
import { getBootstrapData, getChildBundle } from '@/server/child'
import { ACTIVE_CHILD_COOKIE, resolveActiveChildId, withSsrState } from '@/lib/client'
import { ShopClient } from '@/components/ShopClient'

export default async function ShopPage() {
  const session = await readSession()
  if (!session) redirect('/login')
  const boot = getBootstrapData(session)
  const activeId = resolveActiveChildId(boot.children, (await cookies()).get(ACTIVE_CHILD_COOKIE)?.value)
  const initialChild = activeId ? getChildBundle(session, activeId) : null
  const initialBootstrap = withSsrState(
    boot,
    activeId,
    initialChild ? [{ key: ['child', initialChild.id], data: { ok: true, child: initialChild } }] : [],
  )
  return <ShopClient initialBootstrap={initialBootstrap} initialChild={initialChild} />
}

import { cookies } from 'next/headers'
import { preload } from 'react-dom'
import { redirect } from 'next/navigation'
import { readSession } from '@/server/auth'
import { getBootstrapData, getChildBundle } from '@/server/child'
import { formForStage } from '@/data/evolutions'
import { modelById } from '@/data/pets'
import { ACTIVE_CHILD_COOKIE, resolveActiveChildId, withSsrState } from '@/lib/client'
import { PetsClient } from '@/components/PetsClient'

export default async function PetsPage() {
  const session = await readSession()
  if (!session) redirect('/login')
  const boot = getBootstrapData(session)
  const activeId = resolveActiveChildId(boot.children, (await cookies()).get(ACTIVE_CHILD_COOKIE)?.value)
  const initialChild = activeId ? getChildBundle(session, activeId) : null

  // 直达/刷新宠物之家时预览区默认展示当前宠物形态：提前 preload，避免模型下载排在 Three.js chunk 之后串行
  if (initialChild) {
    const model = modelById(formForStage(initialChild.modelId, initialChild.stage))
    if (model.kind === 'gltf') {
      preload(model.path, { as: 'fetch', crossOrigin: 'anonymous' })
      if (model.textures) {
        for (const url of new Set(Object.values(model.textures))) {
          preload(url, { as: 'image', crossOrigin: 'anonymous' })
        }
      }
    }
  }

  const initialBootstrap = withSsrState(
    boot,
    activeId,
    initialChild ? [{ key: ['child', initialChild.id], data: { ok: true, child: initialChild } }] : [],
  )
  return <PetsClient initialBootstrap={initialBootstrap} initialChild={initialChild} />
}

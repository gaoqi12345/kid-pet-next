import { cookies } from 'next/headers'
import { preload } from 'react-dom'
import { redirect } from 'next/navigation'
import { readSession } from '@/server/auth'
import { getBootstrapData, getChildBundle } from '@/server/child'
import { formForStage } from '@/data/evolutions'
import { modelById } from '@/data/pets'
import { ACTIVE_CHILD_COOKIE, resolveActiveChildId, withSsrState } from '@/lib/client'
import { GameApp } from '@/components/GameApp'

export default async function Page() {
  const session = await readSession()
  if (!session) redirect('/login')
  const boot = getBootstrapData(session)
  // 老师在后台/宠物墙切换学生后写入 Cookie，SSR 直接渲染该学生，避免首帧闪成第 1 位学生再二次请求
  const activeId = resolveActiveChildId(boot.children, (await cookies()).get(ACTIVE_CHILD_COOKIE)?.value)
  const initialChild = activeId ? getChildBundle(session, activeId) : null

  // 服务端提前输出首屏宠物模型与贴图 preload，与 Three.js chunk 并行下载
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

  return (
    <GameApp
      session={boot.session}
      initialBootstrap={initialBootstrap}
      initialChild={initialChild}
    />
  )
}

import { preload } from 'react-dom'
import { redirect } from 'next/navigation'
import { readSession } from '@/server/auth'
import { getBootstrapData, getChildBundle } from '@/server/child'
import { formForStage } from '@/data/evolutions'
import { modelById } from '@/data/pets'
import { GameApp } from '@/components/GameApp'

export default async function Page() {
  const session = await readSession()
  if (!session) redirect('/login')
  const initialBootstrap = getBootstrapData(session)
  const firstId = initialBootstrap.children[0]?.id
  const initialChild = firstId ? getChildBundle(session, firstId) : null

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

  return (
    <GameApp
      session={initialBootstrap.session}
      initialBootstrap={initialBootstrap}
      initialChild={initialChild}
    />
  )
}

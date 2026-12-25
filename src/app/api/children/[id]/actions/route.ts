import { NextResponse } from 'next/server'
import { z } from 'zod'
import { readSession } from '@/server/auth'
import { canAccessChildId, getChildBundle } from '@/server/child'
import { rejectCrossSite } from '@/server/csrf'
import {
  buy,
  checkIn,
  feed,
  markSeen,
  play,
  restoreArchive,
  setModel,
  toggleDecor,
  undoCheckin,
  wash,
} from '@/server/game'

export const runtime = 'nodejs'

const schema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('feed'), itemId: z.string().min(1) }),
  z.object({ type: z.literal('checkin'), habitId: z.string().min(1) }),
  z.object({ type: z.literal('undoCheckin'), habitId: z.string().min(1) }),
  z.object({ type: z.literal('wash') }),
  z.object({ type: z.literal('play'), itemId: z.string().min(1) }),
  z.object({ type: z.literal('buy'), itemId: z.string().min(1) }),
  z.object({ type: z.literal('toggleDecor'), itemId: z.string().min(1) }),
  z.object({ type: z.literal('setModel'), modelId: z.string().min(1) }),
  z.object({ type: z.literal('restoreArchive'), archiveId: z.string().min(1) }),
  z.object({ type: z.literal('seenStage'), stage: z.number().int().min(0).max(4) }),
])

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const csrf = rejectCrossSite(req)
  if (csrf) return csrf
  const session = await readSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  const { id } = await params

  if (!canAccessChildId(session, id)) {
    return NextResponse.json({ ok: false, error: 'not-found' }, { status: 404 })
  }

  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'bad-request' }, { status: 400 })

  const body = parsed.data
  let result
  switch (body.type) {
    case 'feed':
      result = feed(id, body.itemId)
      break
    case 'checkin':
      result = checkIn(id, body.habitId)
      break
    case 'undoCheckin':
      result = undoCheckin(id, body.habitId)
      break
    case 'wash':
      result = wash(id)
      break
    case 'play':
      result = play(id, body.itemId)
      break
    case 'buy':
      result = buy(id, body.itemId)
      break
    case 'toggleDecor':
      result = toggleDecor(id, body.itemId)
      break
    case 'setModel':
      result = setModel(id, body.modelId)
      break
    case 'restoreArchive':
      result = restoreArchive(id, body.archiveId)
      break
    case 'seenStage':
      result = markSeen(id, body.stage)
      break
  }

  const child = getChildBundle(session, id)
  return NextResponse.json({ ...result, child })
}

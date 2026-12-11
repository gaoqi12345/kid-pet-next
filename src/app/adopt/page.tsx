import Link from 'next/link'
import { redirect } from 'next/navigation'
import { eq } from 'drizzle-orm'
import { readSession } from '@/server/auth'
import { db } from '@/server/db'
import { classrooms, children } from '@/server/db/schema'
import { AdoptClient } from '@/components/AdoptClient'

export default async function AdoptPage() {
  const session = await readSession()
  if (!session) redirect('/login')
  if (session.role !== 'parent') {
    return (
      <div className="page home">
        <div className="bubble">老师请在教师管理中添加班级成员</div>
        <div className="panel">
          <p className="note">在教师管理中添加成员账号后，家长登录后即可选宠领养。</p>
          <Link className="primary-btn" href="/teacher" style={{ display: 'block', textAlign: 'center', textDecoration: 'none' }}>
            进入教师管理
          </Link>
        </div>
      </div>
    )
  }

  const existing = session.familyId
    ? db.select({ id: children.id }).from(children).where(eq(children.familyId, session.familyId)).get()
    : null
  if (existing) redirect('/')

  const cls = db
    .select({ name: classrooms.name })
    .from(classrooms)
    .where(eq(classrooms.id, session.classroomId))
    .get()

  return (
    <AdoptClient
      defaultName={session.name.replace(/家$/, '')}
      classroomName={cls?.name ?? '我的班级'}
    />
  )
}
